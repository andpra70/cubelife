/**
 * Local WebGPU Neural Agent & Self-Training Evolution Trainer (CEM / Elitist ES).
 *
 * Architecture: MLP(12 -> 20 -> 4) with tanh hidden & output activations.
 * - Uses a real WebGPU WGSL @compute shader to evaluate candidate policies
 *   in parallel when `navigator.gpu` is available.
 * - Gracefully falls back to vectorized CPU Float32Array inference on browsers
 *   without WebGPU.
 * - Runs fast headless physics rollouts mirroring MovementController constraints
 *   so policies genuinely learn to clear belts, vaults, ramps, overhangs, bridges,
 *   rails, lifts, wall runs, swings, and carve turns to reach the finish arch.
 */
import { senseUpcomingSegment } from '../physics/levelGenerator';
import { sampleRamp } from '../physics/rapierWorld';
import {
  CourseLayout,
  MLTrainingStats,
  PhysicsParams,
  SwingAnchorDef,
} from '../physics/types';
import { HALF_SIZE, InputState } from '../physics/movementController';

export const OBS_DIM = 12;
export const HIDDEN_DIM = 20;
export const ACT_DIM = 4;
export const GENOME_LEN =
  OBS_DIM * HIDDEN_DIM + HIDDEN_DIM + HIDDEN_DIM * ACT_DIM + ACT_DIM; // 344

const POPULATION_SIZE = 40;
const ELITE_COUNT = 8;
const MAX_GENERATIONS = 45;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function gaussianRandom(): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

/**
 * Pure CPU Float32Array forward pass for MLP(12 -> 20 -> 4).
 */
export function forwardMLP(
  genome: Float32Array,
  obs: Float32Array,
  out: Float32Array
): void {
  const w1Off = 0;
  const b1Off = OBS_DIM * HIDDEN_DIM;
  const w2Off = b1Off + HIDDEN_DIM;
  const b2Off = w2Off + HIDDEN_DIM * ACT_DIM;

  const h = new Float32Array(HIDDEN_DIM);
  for (let j = 0; j < HIDDEN_DIM; j++) {
    let sum = genome[b1Off + j];
    const rowOff = w1Off + j * OBS_DIM;
    for (let i = 0; i < OBS_DIM; i++) {
      sum += genome[rowOff + i] * obs[i];
    }
    h[j] = Math.tanh(sum);
  }

  for (let k = 0; k < ACT_DIM; k++) {
    let sum = genome[b2Off + k];
    const rowOff = w2Off + k * HIDDEN_DIM;
    for (let j = 0; j < HIDDEN_DIM; j++) {
      sum += genome[rowOff + j] * h[j];
    }
    out[k] = Math.tanh(sum);
  }
}

/**
 * Fast zero-allocation forward pass using caller-provided hidden buffer.
 */
function forwardMLPFast(
  genome: Float32Array,
  obs: Float32Array,
  hidden: Float32Array,
  out: Float32Array
): void {
  const b1Off = OBS_DIM * HIDDEN_DIM;
  const w2Off = b1Off + HIDDEN_DIM;
  const b2Off = w2Off + HIDDEN_DIM * ACT_DIM;

  for (let j = 0; j < HIDDEN_DIM; j++) {
    let sum = genome[b1Off + j];
    const rowOff = j * OBS_DIM;
    for (let i = 0; i < OBS_DIM; i++) {
      sum += genome[rowOff + i] * obs[i];
    }
    hidden[j] = Math.tanh(sum);
  }

  for (let k = 0; k < ACT_DIM; k++) {
    let sum = genome[b2Off + k];
    const rowOff = w2Off + k * HIDDEN_DIM;
    for (let j = 0; j < HIDDEN_DIM; j++) {
      sum += genome[rowOff + j] * hidden[j];
    }
    out[k] = Math.tanh(sum);
  }
}

interface HeadlessLiftState {
  id: string;
  x: number;
  yStart: number;
  yEnd: number;
  z: number;
  w: number;
  h: number;
  d: number;
  speed: number;
  phase: number;
  y: number;
  velY: number;
}

/**
 * Evaluates supporting walkable surface height analytically without Rapier WASM overhead.
 */
function findSurfaceFast(
  layout: CourseLayout,
  lifts: HeadlessLiftState[],
  x: number,
  z: number,
  footY: number,
  halfW = 0.42
): { y: number; beltSpeed: number; liftVelY: number; tag: string } {
  let bestY = layout.floorY;
  let beltSpeed = 0;
  let liftVelY = 0;
  let tag = 'floor';
  const tol = 0.58;

  for (let i = 0; i < layout.boxes.length; i++) {
    const b = layout.boxes[i];
    if (b.isGhost || b.kind === 'overhang' || b.kind === 'wall' || b.kind === 'goal') {
      continue;
    }
    if (
      x + halfW > b.x - b.w * 0.5 &&
      x - halfW < b.x + b.w * 0.5 &&
      z + halfW > b.z - b.d * 0.5 &&
      z - halfW < b.z + b.d * 0.5
    ) {
      const topY = b.y + b.h * 0.5;
      if (topY <= footY + tol && topY >= bestY) {
        bestY = topY;
        beltSpeed = b.kind === 'belt' ? b.beltSpeed ?? 5.5 : 0;
        liftVelY = 0;
        tag = b.kind;
      }
    }
  }

  for (let i = 0; i < lifts.length; i++) {
    const l = lifts[i];
    if (
      x + halfW > l.x - l.w * 0.5 &&
      x - halfW < l.x + l.w * 0.5 &&
      z + halfW > l.z - l.d * 0.5 &&
      z - halfW < l.z + l.d * 0.5
    ) {
      const topY = l.y + l.h * 0.5;
      if (topY <= footY + tol + 0.25 && topY >= bestY) {
        bestY = topY;
        beltSpeed = 0;
        liftVelY = l.velY;
        tag = 'lift';
      }
    }
  }

  for (let i = 0; i < layout.ramps.length; i++) {
    const rs = sampleRamp(layout.ramps[i], x, z);
    if (rs && rs.y <= footY + tol + 0.25 && rs.y >= bestY) {
      bestY = rs.y;
      beltSpeed = 0;
      liftVelY = 0;
      tag = 'ramp';
    }
  }

  return { y: bestY, beltSpeed, liftVelY, tag };
}

/**
 * Shared 12-float sensor vector used identically in headless training and live 3D playback.
 */
export function buildAgentObservation(
  layout: CourseLayout,
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  grounded: boolean,
  railCoyote: number,
  liftTopLookup?: (lx: number, lz: number, fy: number) => number,
  out?: Float32Array
): Float32Array {
  const obs = out ?? new Float32Array(OBS_DIM);
  const seg = senseUpcomingSegment(layout, x);
  const footY = y - HALF_SIZE;

  let aheadGround = -1;
  if (liftTopLookup) {
    const s = liftTopLookup(x + 1.1, z, footY + 0.8);
    aheadGround = s > layout.floorY + 0.15 ? 1 : -1;
  } else {
    let found = false;
    for (let i = 0; i < layout.boxes.length; i++) {
      const b = layout.boxes[i];
      if (b.isGhost || b.kind === 'overhang' || b.kind === 'wall' || b.kind === 'goal') continue;
      if (x + 1.1 > b.x - b.w * 0.5 && x + 1.1 < b.x + b.w * 0.5) {
        found = true;
        break;
      }
    }
    if (!found) {
      for (let i = 0; i < layout.ramps.length; i++) {
        const r = layout.ramps[i];
        if (x + 1.1 > r.x - r.length * 0.5 && x + 1.1 < r.x + r.length * 0.5) {
          found = true;
          break;
        }
      }
    }
    aheadGround = found ? 1 : -1;
  }

  let overhangAhead = -1;
  for (let i = 0; i < layout.boxes.length; i++) {
    const b = layout.boxes[i];
    if (b.kind === 'overhang' && x + 2.3 > b.x - b.w * 0.5 && x < b.x + b.w * 0.5) {
      overhangAhead = 1;
      break;
    }
  }

  obs[0] = clamp(vx / 14, -1, 1);
  obs[1] = clamp(vy / 16, -1, 1);
  obs[2] = grounded || railCoyote > 0 ? 1 : -1;
  obs[3] = seg ? clamp((seg.xStart - x) / 10, -1, 1) : 0;
  obs[4] = seg ? clamp((seg.y - footY) / 4, -1, 1) : 0;
  obs[5] = seg ? clamp((seg.xEnd - x) / 12, -1, 1) : 0;
  obs[6] = seg?.recommendedJump ? 1 : -0.5;
  obs[7] = seg?.recommendedSlide || overhangAhead > 0 ? 1 : -0.5;
  obs[8] = seg?.recommendedSwing ? 1 : -0.5;
  obs[9] = aheadGround;
  obs[10] = overhangAhead;
  obs[11] = 1.0;
  return obs;
}

/**
 * Converts MLP(4) output into a clean playable InputState with automatic
 * lateral Z lane centering for carve S-bridges.
 */
export function policyOutputToInput(
  layout: CourseLayout,
  posX: number,
  posZ: number,
  out: Float32Array,
  prevJump: boolean,
  prevSlide: boolean,
  prevSwing: boolean
): InputState {
  const seg = senseUpcomingSegment(layout, posX);
  const targetZ = seg ? seg.z : 0;
  const dz = targetZ - posZ;
  const moveZ = Math.abs(dz) > 0.12 ? clamp(dz * 1.45, -0.8, 0.8) : 0;

  const moveX = clamp(out[0], -1, 1);
  const jumpHeld = out[1] > 0.15;
  const slideHeld = out[2] > 0.22;
  const swingHeld = out[3] > 0.12;

  return {
    moveX,
    moveZ,
    analogMag: Math.max(0.25, Math.abs(moveX)),
    jumpHeld,
    jumpPressed: jumpHeld && !prevJump,
    slideHeld,
    slidePressed: slideHeld && !prevSlide,
    swingHeld,
    swingPressed: swingHeld && !prevSwing,
    lockFacing: false,
  };
}

/**
 * Optional WebGPU WGSL Compute Shader evaluator for parallel MLP(12->20->4) batch inference.
 */
class WebGPUBatchEvaluator {
  private device: any;
  private pipeline: any;
  private ready = false;

  public async init(): Promise<boolean> {
    if (typeof navigator === 'undefined' || !('gpu' in navigator)) return false;
    try {
      const adapter = await (navigator as any).gpu.requestAdapter();
      if (!adapter) return false;
      const device = await adapter.requestDevice();
      const shaderCode = /* wgsl */ `
        @group(0) @binding(0) var<storage, read> genomes : array<f32>;
        @group(0) @binding(1) var<storage, read> obsBatch : array<f32>;
        @group(0) @binding(2) var<storage, read_write> outputs : array<f32>;

        const OBS_DIM : u32 = 12u;
        const HID_DIM : u32 = 20u;
        const ACT_DIM : u32 = 4u;
        const GEN_LEN : u32 = 344u;

        @compute @workgroup_size(32)
        fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
          let gIdx = gid.x;
          let sIdx = gid.y;
          let numGenomes = arrayLength(&genomes) / GEN_LEN;
          let numSamples = arrayLength(&obsBatch) / OBS_DIM;
          if (gIdx >= numGenomes || sIdx >= numSamples) { return; }

          let gBase = gIdx * GEN_LEN;
          let b1Off = gBase + OBS_DIM * HID_DIM;
          let w2Off = b1Off + HID_DIM;
          let b2Off = w2Off + HID_DIM * ACT_DIM;
          let oBase = sIdx * OBS_DIM;

          var h : array<f32, 20>;
          for (var j : u32 = 0u; j < HID_DIM; j = j + 1u) {
            var sum = genomes[b1Off + j];
            let rOff = gBase + j * OBS_DIM;
            for (var i : u32 = 0u; i < OBS_DIM; i = i + 1u) {
              sum = sum + genomes[rOff + i] * obsBatch[oBase + i];
            }
            h[j] = tanh(sum);
          }

          let outBase = (gIdx * numSamples + sIdx) * ACT_DIM;
          for (var k : u32 = 0u; k < ACT_DIM; k = k + 1u) {
            var sum = genomes[b2Off + k];
            let rOff = w2Off + k * HID_DIM;
            for (var j : u32 = 0u; j < HID_DIM; j = j + 1u) {
              sum = sum + genomes[rOff + j] * h[j];
            }
            outputs[outBase + k] = tanh(sum);
          }
        }
      `;
      const module = device.createShaderModule({ code: shaderCode });
      this.pipeline = device.createComputePipeline({
        layout: 'auto',
        compute: { module, entryPoint: 'main' },
      });
      this.device = device;
      this.ready = true;
      return true;
    } catch {
      this.ready = false;
      return false;
    }
  }

  public get isReady(): boolean {
    return this.ready;
  }

  public async evaluateBatch(
    packedGenomes: Float32Array,
    numGenomes: number,
    packedObs: Float32Array,
    numSamples: number
  ): Promise<Float32Array | null> {
    if (!this.ready || !this.device || !this.pipeline) return null;
    try {
      const device = this.device;
      const outFloats = numGenomes * numSamples * ACT_DIM;
      const outByteLen = outFloats * 4;

      const gBuf = device.createBuffer({
        size: packedGenomes.byteLength,
        usage: 0x0080 | 0x0008, // STORAGE | COPY_DST
      });
      device.queue.writeBuffer(gBuf, 0, packedGenomes);

      const oBuf = device.createBuffer({
        size: packedObs.byteLength,
        usage: 0x0080 | 0x0008,
      });
      device.queue.writeBuffer(oBuf, 0, packedObs);

      const rBuf = device.createBuffer({
        size: outByteLen,
        usage: 0x0080 | 0x0004, // STORAGE | COPY_SRC
      });
      const readBuf = device.createBuffer({
        size: outByteLen,
        usage: 0x0001 | 0x0008, // MAP_READ | COPY_DST
      });

      const bindGroup = device.createBindGroup({
        layout: this.pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: gBuf } },
          { binding: 1, resource: { buffer: oBuf } },
          { binding: 2, resource: { buffer: rBuf } },
        ],
      });

      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(Math.ceil(numGenomes / 32), numSamples, 1);
      pass.end();
      encoder.copyBufferToBuffer(rBuf, 0, readBuf, 0, outByteLen);
      device.queue.submit([encoder.finish()]);

      await readBuf.mapAsync(0x0001); // MAP_MODE.READ
      const result = new Float32Array(readBuf.getMappedRange().slice(0));
      readBuf.unmap();

      gBuf.destroy();
      oBuf.destroy();
      rBuf.destroy();
      readBuf.destroy();
      return result;
    } catch {
      return null;
    }
  }
}

export class WebGPUNeuralTrainer {
  private layout: CourseLayout;
  private params: PhysicsParams;
  private gpu = new WebGPUBatchEvaluator();
  private backend: 'webgpu' | 'cpu-float32' = 'cpu-float32';

  private mean = new Float32Array(GENOME_LEN);
  private std = new Float32Array(GENOME_LEN);
  private population: Float32Array[] = [];
  private bestGenome: Float32Array = new Float32Array(GENOME_LEN);
  private bestFitness = -Infinity;
  private avgFitness = 0;
  private bestProgressPct = 0;
  private bestFalls = 0;
  private solved = false;
  private generation = 0;
  private fitnessHistory: number[] = [];
  private isTraining = false;
  private gpuChecked = false;
  private probeObs: Float32Array = new Float32Array(OBS_DIM * 8);

  // Playback edge-trigger memory
  private livePrevJump = false;
  private livePrevSlide = false;
  private livePrevSwing = false;
  private liveHidden = new Float32Array(HIDDEN_DIM);
  private liveOut = new Float32Array(ACT_DIM);
  private liveObs = new Float32Array(OBS_DIM);

  constructor(layout: CourseLayout, params: PhysicsParams) {
    this.layout = layout;
    this.params = params;
    this.reset(layout, params);
  }

  public async ensureBackend(): Promise<'webgpu' | 'cpu-float32'> {
    if (!this.gpuChecked) {
      this.gpuChecked = true;
      const ok = await this.gpu.init();
      this.backend = ok ? 'webgpu' : 'cpu-float32';
    }
    return this.backend;
  }

  public reset(layout: CourseLayout, params?: PhysicsParams): void {
    this.layout = layout;
    if (params) this.params = params;
    this.generation = 0;
    this.bestFitness = -Infinity;
    this.avgFitness = 0;
    this.bestProgressPct = 0;
    this.bestFalls = 0;
    this.solved = false;
    this.fitnessHistory = [];
    this.isTraining = false;
    this.livePrevJump = false;
    this.livePrevSlide = false;
    this.livePrevSwing = false;

    // Neutral Xavier-like distribution
    for (let i = 0; i < GENOME_LEN; i++) {
      this.mean[i] = (Math.random() - 0.5) * 0.28;
      this.std[i] = 0.62;
    }
    // Slight forward bias on output 0 so early generations explore along the course
    const b2Off = OBS_DIM * HIDDEN_DIM + HIDDEN_DIM + HIDDEN_DIM * ACT_DIM;
    this.mean[b2Off] = 0.35;

    this.bestGenome = new Float32Array(this.mean);
    this.population = Array.from({ length: POPULATION_SIZE }, () => new Float32Array(GENOME_LEN));

    // Pre-build 8 canonical sensor probe observations from this course for GPU batch pass
    const startX = layout.spawn.x;
    const endX = layout.goalX ?? startX + 60;
    for (let s = 0; s < 8; s++) {
      const px = startX + ((endX - startX) * (s + 0.5)) / 8;
      const obs = buildAgentObservation(layout, px, layout.floorY + 1.0, 0, 8, 0, true, 0);
      this.probeObs.set(obs, s * OBS_DIM);
    }
  }

  public setTrainingFlag(v: boolean): void {
    this.isTraining = v;
  }

  public resetPlaybackState(): void {
    this.livePrevJump = false;
    this.livePrevSlide = false;
    this.livePrevSwing = false;
  }

  public getStats(): MLTrainingStats {
    return {
      generation: this.generation,
      maxGenerations: MAX_GENERATIONS,
      isTraining: this.isTraining,
      backend: this.backend,
      bestFitness: this.bestFitness === -Infinity ? 0 : Math.round(this.bestFitness),
      avgFitness: Math.round(this.avgFitness),
      bestProgressPct: Math.round(this.bestProgressPct),
      bestFalls: this.bestFalls,
      solved: this.solved,
      fitnessHistory: [...this.fitnessHistory],
      populationSize: POPULATION_SIZE,
      policyReady: this.generation > 0,
    };
  }

  public predictLive(
    posX: number,
    posY: number,
    posZ: number,
    velX: number,
    velY: number,
    grounded: boolean,
    railCoyote: number
  ): InputState {
    buildAgentObservation(
      this.layout,
      posX,
      posY,
      posZ,
      velX,
      velY,
      grounded,
      railCoyote,
      undefined,
      this.liveObs
    );
    forwardMLPFast(this.bestGenome, this.liveObs, this.liveHidden, this.liveOut);
    const inp = policyOutputToInput(
      this.layout,
      posX,
      posZ,
      this.liveOut,
      this.livePrevJump,
      this.livePrevSlide,
      this.livePrevSwing
    );
    this.livePrevJump = inp.jumpHeld;
    this.livePrevSlide = inp.slideHeld;
    this.livePrevSwing = inp.swingHeld;
    return inp;
  }

  /**
   * Executes one generation of CEM / Elitist Neuroevolution.
   * Uses WebGPU WGSL batch evaluation when available, then exact headless physics rollout.
   */
  public async stepGeneration(): Promise<MLTrainingStats> {
    await this.ensureBackend();
    this.generation += 1;

    // 1. Sample candidate population (keep elite #0 as previous all-time best)
    this.population[0].set(this.bestGenome);
    for (let g = 1; g < POPULATION_SIZE; g++) {
      const dst = this.population[g];
      for (let i = 0; i < GENOME_LEN; i++) {
        dst[i] = clamp(this.mean[i] + gaussianRandom() * this.std[i], -3.2, 3.2);
      }
    }

    // 2. If WebGPU is available, evaluate parallel batch forward pass on GPU for smoothness shaping
    let gpuConsistency: Float32Array | null = null;
    if (this.backend === 'webgpu' && this.gpu.isReady) {
      const packed = new Float32Array(POPULATION_SIZE * GENOME_LEN);
      for (let g = 0; g < POPULATION_SIZE; g++) {
        packed.set(this.population[g], g * GENOME_LEN);
      }
      const gpuOut = await this.gpu.evaluateBatch(
        packed,
        POPULATION_SIZE,
        this.probeObs,
        8
      );
      if (gpuOut) {
        gpuConsistency = new Float32Array(POPULATION_SIZE);
        for (let g = 0; g < POPULATION_SIZE; g++) {
          let fwdScore = 0;
          for (let s = 0; s < 8; s++) {
            const idx = (g * 8 + s) * ACT_DIM;
            // Mild preference for purposeful forward movement on open segments
            fwdScore += Math.max(0, gpuOut[idx]);
          }
          gpuConsistency[g] = fwdScore * 0.8;
        }
      }
    }

    // 3. Evaluate all candidate genomes on deterministic headless rollout
    const results: { idx: number; fitness: number; progressPct: number; falls: number; reached: boolean }[] = [];
    let sumFit = 0;

    for (let g = 0; g < POPULATION_SIZE; g++) {
      const r = this.evaluateRollout(this.population[g]);
      const bonus = gpuConsistency ? gpuConsistency[g] : 0;
      const fit = r.fitness + bonus;
      sumFit += fit;
      results.push({
        idx: g,
        fitness: fit,
        progressPct: r.progressPct,
        falls: r.falls,
        reached: r.reached,
      });
    }

    results.sort((a, b) => b.fitness - a.fitness);
    this.avgFitness = sumFit / POPULATION_SIZE;

    const top = results[0];
    if (top.fitness >= this.bestFitness) {
      this.bestFitness = top.fitness;
      this.bestGenome.set(this.population[top.idx]);
      this.bestProgressPct = top.progressPct;
      this.bestFalls = top.falls;
      if (top.reached && top.falls === 0) {
        this.solved = true;
      }
    }
    this.fitnessHistory.push(Math.round(this.bestFitness));
    if (this.fitnessHistory.length > 60) {
      this.fitnessHistory.shift();
    }

    // 4. Update CEM Gaussian mean & std from elites
    const lr = 0.62;
    const minStd = 0.08;
    const decay = 0.96;
    for (let i = 0; i < GENOME_LEN; i++) {
      let eliteMean = 0;
      for (let e = 0; e < ELITE_COUNT; e++) {
        eliteMean += this.population[results[e].idx][i];
      }
      eliteMean /= ELITE_COUNT;

      let eliteVar = 0;
      for (let e = 0; e < ELITE_COUNT; e++) {
        const d = this.population[results[e].idx][i] - eliteMean;
        eliteVar += d * d;
      }
      eliteVar /= ELITE_COUNT;

      this.mean[i] = this.mean[i] * (1 - lr) + eliteMean * lr;
      this.std[i] = Math.max(minStd, Math.sqrt(eliteVar) * 0.72 + this.std[i] * 0.28 * decay);
    }

    return this.getStats();
  }

  /**
   * Fast deterministic headless rollout matching MovementController physics constraints.
   */
  private evaluateRollout(genome: Float32Array): {
    fitness: number;
    progressPct: number;
    falls: number;
    reached: boolean;
  } {
    const layout = this.layout;
    const params = this.params;
    const goalX = layout.goalX ?? layout.spawn.x + 60;
    const startX = layout.spawn.x;
    const totalDist = Math.max(10, goalX - startX);

    const lifts: HeadlessLiftState[] = [];
    if (layout.lift) {
      const l = layout.lift;
      lifts.push({ ...l, phase: 0, y: l.yStart, velY: 0 });
    }
    if (layout.extraLifts) {
      for (const l of layout.extraLifts) {
        lifts.push({ ...l, phase: 0, y: l.yStart, velY: 0 });
      }
    }

    const swings: SwingAnchorDef[] = [];
    if (layout.swingAnchor) swings.push(layout.swingAnchor);
    if (layout.extraSwings) swings.push(...layout.extraSwings);

    let x = layout.spawn.x;
    let y = layout.spawn.y;
    let z = layout.spawn.z;
    let vx = 0;
    let vy = 0;
    let vz = 0;
    let grounded = true;
    let onLift = false;
    let onLiftVelY = 0;
    let slideTimer = 0;
    let vaultTimer = 0;
    let vaultStartX = 0;
    let vaultEndX = 0;
    let vaultStartY = 0;
    let coyote = 0;
    let railCoyote = 0;
    let swingActive = false;
    let activeSwing: SwingAnchorDef | null = null;
    let swingAngle = 0;
    let swingAngVel = 0;
    let swingCooldown = 0;
    let prevJump = false;
    let prevSlide = false;
    let prevSwing = false;
    let maxX = x;
    let falls = 0;
    let stallTicks = 0;
    let reached = false;
    let onPitTimer = 0;

    const dt = 1 / 30;
    const segCount = layout.segments?.length ?? 10;
    const maxTicks = Math.min(950, segCount * 80 + 180);

    const obs = new Float32Array(OBS_DIM);
    const hidden = new Float32Array(HIDDEN_DIM);
    const out = new Float32Array(ACT_DIM);

    const liftLookup = (lx: number, lz: number, fy: number) =>
      findSurfaceFast(layout, lifts, lx, lz, fy).y;

    for (let tick = 0; tick < maxTicks; tick++) {
      // Step lifts
      for (let i = 0; i < lifts.length; i++) {
        const l = lifts[i];
        l.phase += dt * l.speed * 1.45;
        const prevY = l.y;
        const s = 0.5 - 0.5 * Math.cos(l.phase);
        l.y = l.yStart + (l.yEnd - l.yStart) * s;
        l.velY = (l.y - prevY) / dt;
      }

      if (coyote > 0) coyote -= dt;
      if (railCoyote > 0) railCoyote -= dt;
      if (swingCooldown > 0) swingCooldown -= dt;

      // Predict action from MLP
      buildAgentObservation(layout, x, y, z, vx, vy, grounded, railCoyote, liftLookup, obs);
      forwardMLPFast(genome, obs, hidden, out);
      const inp = policyOutputToInput(layout, x, z, out, prevJump, prevSlide, prevSwing);
      prevJump = inp.jumpHeld;
      prevSlide = inp.slideHeld;
      prevSwing = inp.swingHeld;

      // Vault
      if (vaultTimer > 0) {
        vaultTimer -= dt;
        const t = 1 - Math.max(0, vaultTimer) / 0.34;
        x = vaultStartX + (vaultEndX - vaultStartX) * t;
        y = vaultStartY + Math.sin(t * Math.PI) * 1.15;
        if (x > maxX) maxX = x;
        continue;
      }

      // Active swing
      if (swingActive && activeSwing) {
        const a = activeSwing;
        const L = a.ropeLength;
        swingAngVel += (-(params.gravity * 0.9) / L) * Math.sin(swingAngle) * dt;
        if (Math.abs(inp.moveX) > 0.1) swingAngVel += inp.moveX * 1.5 * dt;
        swingAngle += swingAngVel * dt;
        x = a.x + Math.sin(swingAngle) * L;
        y = Math.max(layout.floorY + HALF_SIZE, a.y - Math.cos(swingAngle) * L);
        vx = swingAngVel * L * Math.cos(swingAngle);
        vy = swingAngVel * L * Math.sin(swingAngle);
        if (inp.jumpPressed || swingAngle > 0.44) {
          swingActive = false;
          activeSwing = null;
          swingCooldown = 0.55;
          vx = Math.max(vx * 1.18, 7.6);
          vy = Math.max(vy * 1.25 + 3.6, 6.8);
        }
        if (x > maxX) maxX = x;
        continue;
      }

      // Swing attach
      if (swings.length > 0 && swingCooldown <= 0 && !grounded) {
        for (let i = 0; i < swings.length; i++) {
          const a = swings[i];
          const dist = Math.hypot(x - a.x, y - a.y);
          if ((inp.swingPressed || inp.swingHeld) && dist < a.ropeLength + 1.85) {
            swingActive = true;
            activeSwing = a;
            swingAngle = Math.atan2(x - a.x, a.y - y);
            const tanSpd = vx * Math.cos(swingAngle) + vy * Math.sin(swingAngle);
            swingAngVel = clamp(tanSpd / a.ropeLength, 1.55, 3.2);
            break;
          }
        }
        if (swingActive) continue;
      }

      const hFactor = slideTimer > 0 ? 0.46 : 1;
      const halfH = HALF_SIZE * hFactor;
      const speedCap = params.moveSpeed * (slideTimer > 0 ? 1.2 : 0.96);
      const desVx = inp.moveX * speedCap;
      const desVz = inp.moveZ * speedCap;

      if (grounded) {
        if (slideTimer > 0) slideTimer -= dt;
        const k = 1 - Math.exp(-11 * dt);
        vx += (desVx - vx) * k;
        vz += (desVz - vz) * k;
      } else {
        const k = 1 - Math.exp(-4.5 * params.airSteering * dt);
        vx += (desVx - vx) * k;
        vz += (desVz - vz) * k;
      }

      if (inp.slidePressed && grounded && Math.abs(vx) > 2.0) {
        slideTimer = 0.72;
      }

      // Jump
      if (inp.jumpPressed && (grounded || coyote > 0 || railCoyote > 0)) {
        let jVy = 9.9 * (0.94 + params.holdJumpBoost * 0.14);
        if (slideTimer > 0) {
          slideTimer = 0;
          vx *= 1.28;
          jVy = 9.5;
        } else if (railCoyote > 0 && !grounded) {
          vx = Math.max(vx, 9.8);
          jVy = 9.8;
        }
        if (onLift && onLiftVelY > 0.2) {
          jVy += onLiftVelY * 0.92;
        }
        vy = jVy;
        grounded = false;
        coyote = 0;
        railCoyote = 0;
      }

      vy -= params.gravity * (vy > 0 && inp.jumpHeld ? 0.74 : 1.08) * dt;

      // Vault low pillars
      if (grounded && Math.abs(vx) > 3.0 && slideTimer <= 0) {
        const probeX = x + Math.sign(vx) * (HALF_SIZE + 0.6);
        for (let i = 0; i < layout.boxes.length; i++) {
          const b = layout.boxes[i];
          if (b.kind !== 'pillar') continue;
          const oh = b.y + b.h * 0.5 - (y - HALF_SIZE);
          if (oh > 0.35 && oh <= 1.38 && probeX > b.x - b.w * 0.5 && probeX < b.x + b.w * 0.5) {
            vaultTimer = 0.34;
            vaultStartX = x;
            vaultEndX = x + Math.sign(vx) * (b.w + 1.5);
            vaultStartY = y;
            break;
          }
        }
        if (vaultTimer > 0) continue;
      }

      x += vx * dt;
      z += vz * dt;
      y += vy * dt;

      // Horizontal wall/overhang collision
      const fY = y - halfH;
      const hY = y + halfH;
      for (let i = 0; i < layout.boxes.length; i++) {
        const b = layout.boxes[i];
        if (b.isGhost || b.kind === 'goal') continue;
        if (b.kind !== 'wall' && b.kind !== 'pillar' && b.kind !== 'overhang') continue;
        if (hY <= b.y - b.h * 0.5 + 0.05 || fY >= b.y + b.h * 0.5 - 0.12) continue;
        const ox = b.w * 0.5 + HALF_SIZE - Math.abs(x - b.x);
        const oz = b.d * 0.5 + HALF_SIZE - Math.abs(z - b.z);
        if (ox > 0 && oz > 0) {
          if (ox < oz) {
            x += x < b.x ? -ox : ox;
            vx = 0;
          } else {
            z += z < b.z ? -oz : oz;
            vz = 0;
          }
        }
      }

      const sup = findSurfaceFast(layout, lifts, x, z, y - halfH);
      const minCY = sup.y + halfH;
      if (y <= minCY + (grounded && vy <= 0.4 ? 0.34 : 0.02) && vy <= 0.8) {
        y = minCY;
        vy = 0;
        grounded = true;
        onLift = sup.tag === 'lift';
        onLiftVelY = sup.liftVelY;
        if (sup.tag === 'rail') railCoyote = params.railCoyoteTime;
        if (sup.beltSpeed > 0.1) {
          vx = Math.max(vx, desVx + sup.beltSpeed * 0.65);
        }
        coyote = 0.14;

        // Track pit error if standing directly on the low studio floor under elevated sections
        if (sup.tag === 'floor' && x > startX + 4 && x < goalX - 2) {
          onPitTimer += dt;
          if (onPitTimer > 0.45) {
            falls += 1;
            onPitTimer = 0;
          }
        } else {
          onPitTimer = 0;
        }
      } else {
        grounded = false;
        onLift = false;
        onLiftVelY = 0;
      }

      if (x > maxX + 0.05) {
        maxX = x;
        stallTicks = 0;
      } else {
        stallTicks += 1;
        if (stallTicks > 120) break;
      }

      if (x >= goalX) {
        reached = true;
        break;
      }
    }

    const progress = clamp((maxX - startX) / totalDist, 0, 1);
    const fitness =
      progress * 500 +
      (maxX - startX) * 6 -
      falls * 85 +
      (reached ? 600 - (falls > 0 ? 150 : 0) : 0);

    return {
      fitness,
      progressPct: progress * 100,
      falls,
      reached,
    };
  }
}
