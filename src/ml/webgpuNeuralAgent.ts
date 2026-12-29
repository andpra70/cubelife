/**
 * Zero-Floor, Full-Mechanic WebGPU Neural Agent & RL Evolution Trainer.
 *
 * Architecture: MLP(26 -> 28 -> 5) egocentric + forward-world vision (901 params).
 * - ZERO absolute X coordinates: sees real local world geometry ahead (terrain
 *   heights, gaps, left/right lanes, slopes, pillars, overhangs, ramps, walls,
 *   ropes) so decisions generalize to ANY freshly generated procedural course.
 * - Hard ZERO-FLOOR rule: touching floorY anywhere after spawn deck triggers
 *   an immediate maximum negative penalty (-1200) and instant episode restart.
 * - Hard STALL / POSITION-LOCK rule: stalling or 2 rope swings gives MAXIMUM (-1200) and instant restart.
 * - Simulates EVERY movement mechanic identically to MovementController:
 *   belt boost, vaulting, ramp launch, landing slide, slide jump, dive & roll,
 *   lift momentum, wall run & wall kick, rail grind + coyote transfer,
 *   pendulum swing release, and carve Z-steering.
 * - Optional WebGPU WGSL @compute shader batch evaluation with zero-allocation
 *   CPU Float32Array fallback.
 * - Persists trained weights, mastery, and cleared levels in localStorage.
 */
import { generateArticulatedCourse, senseUpcomingSegment } from '../physics/levelGenerator';
import { sampleRamp, sampleSlopeCurve } from '../physics/rapierWorld';
import {
  CourseLayout,
  KinematicCheckpoint,
  MLTrainingStats,
  PhysicsParams,
  RayVizLine,
  SegmentType,
  SwingAnchorDef,
} from '../physics/types';
import { HALF_SIZE, InputState } from '../physics/movementController';

export const OBS_DIM = 26;
export const HIDDEN_DIM = 28;
export const ACT_DIM = 5;
export const GENOME_LEN =
  OBS_DIM * HIDDEN_DIM + HIDDEN_DIM + HIDDEN_DIM * ACT_DIM + ACT_DIM; // 901

const POPULATION_SIZE = 44;
const ELITE_COUNT = 9;
const MAX_GENERATIONS = 60;
const COURSES_PER_GEN = 3;
const STORAGE_KEY = 'kinetic_lab_ml_brain_v4';

export const TRACKED_ELEMENTS: SegmentType[] = [
  'belt',
  'slope_ribbon',
  'vault',
  'quick_turn',
  'ramp',
  'overhang',
  'air_steer',
  'bridge',
  'jump_chain',
  'rail',
  'lift',
  'wall_run',
  'swing',
  'acrobatics',
  'carve',
];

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

interface FastSurfaceHit {
  y: number;
  beltSpeed: number;
  liftVelY: number;
  tag: string;
  nx: number;
  ny: number;
}

const _surfScratch: FastSurfaceHit = {
  y: 0,
  beltSpeed: 0,
  liftVelY: 0,
  tag: 'floor',
  nx: 0,
  ny: 1,
};

function findSurfaceFast(
  layout: CourseLayout,
  lifts: HeadlessLiftState[],
  x: number,
  z: number,
  footY: number,
  halfW = 0.42
): FastSurfaceHit {
  let bestY = layout.floorY;
  let beltSpeed = 0;
  let liftVelY = 0;
  let tag = 'floor';
  let nx = 0;
  let ny = 1;
  const tol = 0.58;

  const boxes = layout.boxes;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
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
        nx = 0;
        ny = 1;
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
        nx = 0;
        ny = 1;
      }
    }
  }

  const ramps = layout.ramps;
  for (let i = 0; i < ramps.length; i++) {
    const rs = sampleRamp(ramps[i], x, z);
    if (rs && rs.y <= footY + tol + 0.25 && rs.y >= bestY) {
      bestY = rs.y;
      beltSpeed = 0;
      liftVelY = 0;
      tag = 'ramp';
      nx = rs.normal.x;
      ny = rs.normal.y;
    }
  }

  if (layout.slopeCurve) {
    const ss = sampleSlopeCurve(layout.slopeCurve, x, z);
    if (ss && ss.y <= footY + tol + 0.35 && ss.y >= bestY) {
      bestY = ss.y;
      beltSpeed = 0;
      liftVelY = 0;
      tag = 'slope_curve';
      nx = ss.normal.x;
      ny = ss.normal.y;
    }
  }
  if (layout.slopeCurves) {
    for (let i = 0; i < layout.slopeCurves.length; i++) {
      const ss = sampleSlopeCurve(layout.slopeCurves[i], x, z);
      if (ss && ss.y <= footY + tol + 0.38 && ss.y >= bestY) {
        bestY = ss.y;
        beltSpeed = 0;
        liftVelY = 0;
        tag = 'slope_curve';
        nx = ss.normal.x;
        ny = ss.normal.y;
      }
    }
  }

  _surfScratch.y = bestY;
  _surfScratch.beltSpeed = beltSpeed;
  _surfScratch.liftVelY = liftVelY;
  _surfScratch.tag = tag;
  _surfScratch.nx = nx;
  _surfScratch.ny = ny;
  return _surfScratch;
}

function hasElevatedGroundAt(
  layout: CourseLayout,
  lifts: HeadlessLiftState[],
  px: number,
  pz: number
): boolean {
  const boxes = layout.boxes;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.isGhost || b.kind === 'overhang' || b.kind === 'wall' || b.kind === 'goal') continue;
    if (
      px > b.x - b.w * 0.5 &&
      px < b.x + b.w * 0.5 &&
      Math.abs(pz - b.z) < b.d * 0.5 + HALF_SIZE
    ) {
      return true;
    }
  }
  const ramps = layout.ramps;
  for (let i = 0; i < ramps.length; i++) {
    const r = ramps[i];
    if (
      px > r.x - r.length * 0.5 &&
      px < r.x + r.length * 0.5 &&
      Math.abs(pz - r.z) < r.width * 0.5 + HALF_SIZE
    ) {
      return true;
    }
  }
  if (layout.slopeCurve) {
    const c = layout.slopeCurve;
    if (px >= c.xMin && px <= c.xMax && Math.abs(pz - (c.zCenter ?? 0)) <= c.zHalf + HALF_SIZE) {
      return true;
    }
  }
  if (layout.slopeCurves) {
    for (let i = 0; i < layout.slopeCurves.length; i++) {
      const c = layout.slopeCurves[i];
      if (px >= c.xMin && px <= c.xMax && Math.abs(pz - (c.zCenter ?? 0)) <= c.zHalf + HALF_SIZE) {
        return true;
      }
    }
  }
  for (let i = 0; i < lifts.length; i++) {
    const l = lifts[i];
    if (
      px > l.x - l.w * 0.5 &&
      px < l.x + l.w * 0.5 &&
      Math.abs(pz - l.z) < l.d * 0.5 + HALF_SIZE
    ) {
      return true;
    }
  }
  return false;
}

function findWallNormalZ(
  layout: CourseLayout,
  x: number,
  y: number,
  z: number,
  grounded: boolean,
  zPad = 0.58
): number {
  if (grounded && zPad <= 0.6) return 0;
  const boxes = layout.boxes;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.kind !== 'wall') continue;
    if (y + HALF_SIZE <= b.y - b.h * 0.5 || y - HALF_SIZE >= b.y + b.h * 0.5) continue;
    const inZ =
      z + HALF_SIZE > b.z - b.d * 0.5 - zPad &&
      z - HALF_SIZE < b.z + b.d * 0.5 + zPad;
    const inX =
      x + HALF_SIZE > b.x - b.w * 0.5 - 0.35 &&
      x - HALF_SIZE < b.x + b.w * 0.5 + 0.35;
    if (inX && inZ) {
      return Math.abs(x - b.x) > b.w * 0.5 ? 0 : Math.sign(z - b.z) || 1;
    }
  }
  return 0;
}

function findWallFaceZ(
  layout: CourseLayout,
  x: number,
  y: number,
  z: number,
  zPad: number
): number | null {
  const boxes = layout.boxes;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.kind !== 'wall') continue;
    if (y + HALF_SIZE <= b.y - b.h * 0.5 || y - HALF_SIZE >= b.y + b.h * 0.5) continue;
    const inZ =
      z + HALF_SIZE > b.z - b.d * 0.5 - zPad &&
      z - HALF_SIZE < b.z + b.d * 0.5 + zPad;
    const inX =
      x + HALF_SIZE > b.x - b.w * 0.5 - 0.35 &&
      x - HALF_SIZE < b.x + b.w * 0.5 + 0.35;
    if (inX && inZ && Math.abs(x - b.x) <= b.w * 0.5) {
      const signZ = Math.sign(z - b.z) || 1;
      return b.z + signZ * (b.d * 0.5 + HALF_SIZE + 0.04);
    }
  }
  return null;
}

function isSwingInRange(layout: CourseLayout, x: number, y: number): boolean {
  if (layout.swingAnchor) {
    const a = layout.swingAnchor;
    if (Math.hypot(x - a.x, y - a.y) < a.ropeLength + 1.9) return true;
  }
  if (layout.extraSwings) {
    for (let i = 0; i < layout.extraSwings.length; i++) {
      const a = layout.extraSwings[i];
      if (Math.hypot(x - a.x, y - a.y) < a.ropeLength + 1.9) return true;
    }
  }
  return false;
}

/**
 * Shared 16-float egocentric sensor vector used identically in training and live playback.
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
  wallNormalZ: number,
  liftVelY: number,
  lifts: HeadlessLiftState[] = [],
  out?: Float32Array
): Float32Array {
  const obs = out ?? new Float32Array(OBS_DIM);
  const seg = senseUpcomingSegment(layout, x);
  const footY = y - HALF_SIZE;
  const swingNear = isSwingInRange(layout, x, y) ? 1 : -1;

  // --- Forward terrain elevation & gap vision probes (+1.4m, +3.2m, +5.5m) ---
  const s0 = findSurfaceFast(layout, lifts, x, z, footY + 1.2);
  const baseY = s0.tag !== 'floor' ? s0.y : footY;

  const s1 = findSurfaceFast(layout, lifts, x + 1.4, z, baseY + 2.2);
  const s2 = findSurfaceFast(layout, lifts, x + 3.2, z, baseY + 2.6);
  const s3 = findSurfaceFast(layout, lifts, x + 5.5, z, baseY + 3.0);

  const elev1 = s1.tag !== 'floor' ? clamp((s1.y - footY) / 3.5, -1, 1) : -1.4;
  const elev2 = s2.tag !== 'floor' ? clamp((s2.y - footY) / 3.5, -1, 1) : -1.4;
  const elev3 = s3.tag !== 'floor' ? clamp((s3.y - footY) / 3.5, -1, 1) : -1.4;
  const slopeAhead =
    s1.tag !== 'floor' ? clamp((s1.y - baseY) / 1.4, -1, 1) : -0.6;

  // --- Lateral left / right side-lane vision probes (+2.8m ahead, z ± 1.55m) ---
  const sideLeft = hasElevatedGroundAt(layout, lifts, x + 2.8, z - 1.55) ? 1 : -1;
  const sideRight = hasElevatedGroundAt(layout, lifts, x + 2.8, z + 1.55) ? 1 : -1;

  // --- Forward gap distance scan (0.7m .. 6.0m) ---
  let gapDist = 6.0;
  for (let d = 0.7; d <= 6.0; d += 0.65) {
    if (!hasElevatedGroundAt(layout, lifts, x + d, z)) {
      gapDist = d;
      break;
    }
  }
  const gapSensor = gapDist < 5.9 ? clamp(1 - gapDist / 6.0, 0, 1) : -0.5;

  // --- Forward obstacle proximity rays (pillars/vault, overhang, ramp, walls) ---
  let pillarProx = 0;
  let overhangProx = 0;
  let wallProx = 0;
  let rampProx = 0;
  const boxes = layout.boxes;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.isGhost || b.kind === 'goal') continue;
    const dx = b.x - b.w * 0.5 - x;
    const insideX = x >= b.x - b.w * 0.5 - 0.5 && x <= b.x + b.w * 0.5;
    if (b.kind === 'pillar' && Math.abs(z - b.z) < b.d * 0.5 + 0.6) {
      if (dx >= -0.4 && dx < 5.2) {
        const p = clamp(1 - Math.max(0, dx) / 5.2, 0, 1);
        if (p > pillarProx) pillarProx = p;
      }
    } else if (b.kind === 'overhang' && Math.abs(z - b.z) < b.d * 0.5 + 0.8) {
      if ((dx >= -0.5 && dx < 5.5) || insideX) {
        if (Math.abs(b.y - b.h * 0.5 - footY) < 2.4) {
          const p = insideX ? 1 : clamp(1 - Math.max(0, dx) / 5.5, 0, 1);
          if (p > overhangProx) overhangProx = p;
        }
      }
    } else if (b.kind === 'wall') {
      if ((dx >= -0.4 && dx < 6.0) || insideX) {
        const p = insideX ? 1 : clamp(1 - Math.max(0, dx) / 6.0, 0, 1);
        if (p > wallProx) wallProx = p;
      }
    }
  }
  const ramps = layout.ramps;
  for (let i = 0; i < ramps.length; i++) {
    const r = ramps[i];
    const dx = r.x - r.length * 0.5 - x;
    const insideX = x >= r.x - r.length * 0.5 && x <= r.x + r.length * 0.5;
    if ((dx >= -0.3 && dx < 5.5) || insideX) {
      const p = insideX ? 1 : clamp(1 - Math.max(0, dx) / 5.5, 0, 1);
      if (p > rampProx) rampProx = p;
    }
  }

  // Proprioception (8)
  obs[0] = clamp(vx / 14, -1, 1);
  obs[1] = clamp(vy / 16, -1, 1);
  obs[2] = grounded || railCoyote > 0 ? 1 : -1;
  obs[3] = wallNormalZ !== 0 ? 1 : -1;
  obs[4] = clamp(liftVelY / 6, -1, 1);
  obs[5] = swingNear;
  obs[6] = clamp(z / 3, -1, 1);
  obs[7] = 1.0;

  // Forward terrain & slope vision (4)
  obs[8] = elev1;
  obs[9] = elev2;
  obs[10] = elev3;
  obs[11] = slopeAhead;

  // Left/right side-lane vision (2)
  obs[12] = sideLeft;
  obs[13] = sideRight;

  // Forward optical obstacle / gap rays (5)
  obs[14] = pillarProx;
  obs[15] = overhangProx;
  obs[16] = rampProx;
  obs[17] = wallProx;
  obs[18] = gapSensor;

  // Upcoming element / path context (7)
  obs[19] = seg ? clamp((seg.xStart - x) / 8, -1, 1) : 0;
  obs[20] = seg ? clamp((seg.z - z) / 2.5, -1, 1) : 0;
  obs[21] = seg ? clamp((seg.y - footY) / 3.5, -1, 1) : 0;
  obs[22] = seg?.recommendedJump ? 1 : -0.5;
  obs[23] = seg?.recommendedSlide || overhangProx > 0.35 ? 1 : -0.5;
  obs[24] = seg?.recommendedSwing ? 1 : -0.5;
  obs[25] = seg?.type === 'rail' || seg?.type === 'bridge' ? 1 : -0.5;
  return obs;
}

/**
 * Converts MLP(5) output into playable InputState combining lane centering
 * on carve bridges / rails / wall-runs with learned lateral wall-hug output.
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
  const autoZ = Math.abs(dz) > 0.1 ? clamp(dz * 1.65, -0.85, 0.85) : 0;
  const learnedZ = clamp(out[4], -0.45, 0.45) * (seg?.type === 'wall_run' ? 0.65 : 0.12);
  const moveZ = clamp(autoZ + learnedZ, -0.9, 0.9);

  const moveX = clamp(out[0], -1, 1);
  const jumpHeld = out[1] > 0.12;
  const slideHeld = out[2] > 0.18;
  const swingHeld = out[3] > 0.08;

  return {
    moveX,
    moveZ,
    analogMag: Math.max(0.28, Math.abs(moveX)),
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
 * Optional WebGPU WGSL Compute Shader evaluator for parallel MLP(16->24->5) batch inference.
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

        const OBS_DIM : u32 = 26u;
        const HID_DIM : u32 = 28u;
        const ACT_DIM : u32 = 5u;
        const GEN_LEN : u32 = 901u;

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

          var h : array<f32, 28>;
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
      const outByteLen = numGenomes * numSamples * ACT_DIM * 4;

      const gBuf = device.createBuffer({
        size: packedGenomes.byteLength,
        usage: 0x0080 | 0x0008,
      });
      device.queue.writeBuffer(gBuf, 0, packedGenomes);

      const oBuf = device.createBuffer({
        size: packedObs.byteLength,
        usage: 0x0080 | 0x0008,
      });
      device.queue.writeBuffer(oBuf, 0, packedObs);

      const rBuf = device.createBuffer({
        size: outByteLen,
        usage: 0x0080 | 0x0004,
      });
      const readBuf = device.createBuffer({
        size: outByteLen,
        usage: 0x0001 | 0x0008,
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

      await readBuf.mapAsync(0x0001);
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

interface RolloutResult {
  fitness: number;
  reward: number;
  penalty: number;
  chainScore: number;
  progressPct: number;
  falls: number;
  stalls: number;
  reached: boolean;
  clearedTypes: SegmentType[];
  failedTypes: SegmentType[];
}

function emptyMastery(): Record<string, number> {
  const rec: Record<string, number> = {};
  for (const t of TRACKED_ELEMENTS) rec[t] = 0;
  return rec;
}

export class WebGPUNeuralTrainer {
  private activeLayout: CourseLayout;
  private params: PhysicsParams;
  private gpu = new WebGPUBatchEvaluator();
  private backend: 'webgpu' | 'cpu-float32' = 'cpu-float32';

  private validationSuite: CourseLayout[];
  private mean = new Float32Array(GENOME_LEN);
  private std = new Float32Array(GENOME_LEN);
  private population: Float32Array[] = [];
  private bestGenome: Float32Array = new Float32Array(GENOME_LEN);

  private bestFitness = -Infinity;
  private avgFitness = 0;
  private bestReward = 0;
  private bestPenalty = 0;
  private bestChainScore = 0;
  private lastAvgReward = 0;
  private lastAvgPenalty = 0;
  private attempts = 0;
  private attemptsPerSec = 0;
  private totalStalls = 0;
  private lastGenStalls = 0;
  private bestProgressPct = 0;
  private bestFalls = 0;
  private generalizationPct = 0;
  private levelsCleared = 0;
  private checkpointRecoveries = 0;
  private lastCriticalElement = '';
  private courseCompletions = 0;
  private targetCompletions = 3;
  private liveFloorFalls = 0;
  private elementMastery: Record<string, number> = emptyMastery();
  private solved = false;
  private generation = 0;
  private fitnessHistory: number[] = [];
  private rewardHistory: number[] = [];
  private penaltyHistory: number[] = [];
  private isTraining = false;
  private gpuChecked = false;
  private trainStartMs = 0;
  private trainStartAttempts = 0;

  private probeObs: Float32Array = new Float32Array(OBS_DIM * 8);
  private packedGenomes: Float32Array = new Float32Array(POPULATION_SIZE * GENOME_LEN);

  private roObs = new Float32Array(OBS_DIM);
  private roHidden = new Float32Array(HIDDEN_DIM);
  private roOut = new Float32Array(ACT_DIM);

  private livePrevJump = false;
  private livePrevSlide = false;
  private livePrevSwing = false;
  private liveHidden = new Float32Array(HIDDEN_DIM);
  private liveOut = new Float32Array(ACT_DIM);
  private liveObs = new Float32Array(OBS_DIM);

  constructor(layout: CourseLayout, params: PhysicsParams) {
    this.activeLayout = layout;
    this.params = params;
    this.validationSuite = [
      generateArticulatedCourse(9101, 'medium'),
      generateArticulatedCourse(9207, 'medium'),
      generateArticulatedCourse(9319, 'long'),
    ];
    this.population = Array.from({ length: POPULATION_SIZE }, () => new Float32Array(GENOME_LEN));
    const loaded = this.loadFromStorage();
    if (!loaded) {
      this.resetBrain(layout, params);
    } else {
      this.rebuildProbeObs();
    }
  }

  public setActiveCourse(layout: CourseLayout, params?: PhysicsParams): void {
    this.activeLayout = layout;
    if (params) this.params = params;
    this.courseCompletions = 0;
    this.resetPlaybackState();
    this.rebuildProbeObs();
  }

  public setTargetCompletions(target: number): void {
    this.targetCompletions = Math.max(1, Math.min(25, Math.round(target)));
  }

  /**
   * Records a penalized live floor fall (-1200) and optionally runs a fast
   * local reinforcement burst before the cube restarts from spawn.
   */
  public recordFloorFall(failX: number, cp?: KinematicCheckpoint | null): MLTrainingStats {
    this.attempts += 1;
    this.liveFloorFalls += 1;
    this.totalStalls += 1;
    this.bestPenalty = Math.max(this.bestPenalty, 1200);
    this.penaltyHistory.push(1200);
    if (this.penaltyHistory.length > 60) {
      this.penaltyHistory.shift();
    }
    this.lastCriticalElement = cp?.segmentType || 'caduta';
    if (cp) {
      this.trainFromCheckpoint(cp, failX, 6);
    } else {
      this.saveToStorage();
    }
    return this.getStats();
  }

  public recordLevelCleared(): void {
    this.levelsCleared += 1;
    this.saveToStorage();
  }

  public async ensureBackend(): Promise<'webgpu' | 'cpu-float32'> {
    if (!this.gpuChecked) {
      this.gpuChecked = true;
      const ok = await this.gpu.init();
      this.backend = ok ? 'webgpu' : 'cpu-float32';
    }
    return this.backend;
  }

  public resetBrain(layout?: CourseLayout, params?: PhysicsParams): void {
    if (layout) this.activeLayout = layout;
    if (params) this.params = params;

    this.generation = 0;
    this.bestFitness = -Infinity;
    this.avgFitness = 0;
    this.bestReward = 0;
    this.bestPenalty = 0;
    this.bestChainScore = 0;
    this.lastAvgReward = 0;
    this.lastAvgPenalty = 0;
    this.attempts = 0;
    this.attemptsPerSec = 0;
    this.totalStalls = 0;
    this.lastGenStalls = 0;
    this.bestProgressPct = 0;
    this.bestFalls = 0;
    this.generalizationPct = 0;
    this.levelsCleared = 0;
    this.checkpointRecoveries = 0;
    this.lastCriticalElement = '';
    this.courseCompletions = 0;
    this.liveFloorFalls = 0;
    this.elementMastery = emptyMastery();
    this.solved = false;
    this.fitnessHistory = [];
    this.rewardHistory = [];
    this.penaltyHistory = [];
    this.isTraining = false;
    this.resetPlaybackState();

    for (let i = 0; i < GENOME_LEN; i++) {
      this.mean[i] = (Math.random() - 0.5) * 0.28;
      this.std[i] = 0.68;
    }
    const b2Off = OBS_DIM * HIDDEN_DIM + HIDDEN_DIM + HIDDEN_DIM * ACT_DIM;
    this.mean[b2Off] = 0.42; // forward exploration bias
    this.bestGenome.set(this.mean);
    this.rebuildProbeObs();

    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }

  private rebuildProbeObs(): void {
    const layout = this.activeLayout;
    const startX = layout.spawn.x;
    const endX = layout.goalX ?? startX + 60;
    for (let s = 0; s < 8; s++) {
      const px = startX + ((endX - startX) * (s + 0.5)) / 8;
      const obs = buildAgentObservation(layout, px, layout.floorY + 1.0, 0, 8, 0, true, 0, 0, 0);
      this.probeObs.set(obs, s * OBS_DIM);
    }
  }

  public beginTrainingSession(): void {
    this.isTraining = true;
    this.trainStartMs = performance.now();
    this.trainStartAttempts = this.attempts;
    for (let i = 0; i < GENOME_LEN; i++) {
      this.std[i] = Math.max(this.std[i], this.solved ? 0.14 : 0.36);
    }
  }

  public endTrainingSession(): void {
    this.isTraining = false;
    this.saveToStorage();
  }

  public setTrainingFlag(v: boolean): void {
    if (v) this.beginTrainingSession();
    else this.endTrainingSession();
  }

  public resetPlaybackState(): void {
    this.livePrevJump = false;
    this.livePrevSlide = false;
    this.livePrevSwing = false;
  }

  public getStats(): MLTrainingStats {
    return {
      generation: this.generation,
      maxGenerations: Math.max(MAX_GENERATIONS, this.generation),
      isTraining: this.isTraining,
      backend: this.backend,
      bestFitness: this.bestFitness === -Infinity ? 0 : Math.round(this.bestFitness),
      avgFitness: Math.round(this.avgFitness),
      bestReward: Math.round(this.bestReward),
      bestPenalty: Math.round(this.bestPenalty),
      lastAvgReward: Math.round(this.lastAvgReward),
      lastAvgPenalty: Math.round(this.lastAvgPenalty),
      attempts: this.attempts,
      attemptsPerSec: Math.round(this.attemptsPerSec),
      totalStalls: this.totalStalls,
      lastGenStalls: this.lastGenStalls,
      bestProgressPct: Math.round(this.bestProgressPct),
      bestFalls: this.bestFalls,
      generalizationPct: Math.round(this.generalizationPct),
      coursesPerGen: COURSES_PER_GEN,
      elementMastery: { ...this.elementMastery },
      levelsCleared: this.levelsCleared,
      bestChainScore: Math.round(this.bestChainScore),
      checkpointRecoveries: this.checkpointRecoveries,
      lastCriticalElement: this.lastCriticalElement,
      courseCompletions: this.courseCompletions,
      targetCompletions: this.targetCompletions,
      liveFloorFalls: this.liveFloorFalls,
      solved: this.solved,
      fitnessHistory: [...this.fitnessHistory],
      rewardHistory: [...this.rewardHistory],
      penaltyHistory: [...this.penaltyHistory],
      populationSize: POPULATION_SIZE,
      policyReady: this.attempts > 0 || this.generation > 0,
    };
  }

  public predictLive(
    posX: number,
    posY: number,
    posZ: number,
    velX: number,
    velY: number,
    grounded: boolean,
    railCoyote: number,
    wallNormalZ: number,
    liftVelY: number
  ): InputState {
    buildAgentObservation(
      this.activeLayout,
      posX,
      posY,
      posZ,
      velX,
      velY,
      grounded,
      railCoyote,
      wallNormalZ,
      liftVelY,
      [],
      this.liveObs
    );
    forwardMLPFast(this.bestGenome, this.liveObs, this.liveHidden, this.liveOut);
    const inp = policyOutputToInput(
      this.activeLayout,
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
   * Computes crisp live 3D vision rays projecting forward from the cube
   * showing terrain probes, drop/gap warnings, side-lane probes, and obstacles.
   */
  public getLiveVisionRays(posX: number, posY: number, posZ: number): RayVizLine[] {
    const layout = this.activeLayout;
    const rays: RayVizLine[] = [];
    const origin = { x: posX + HALF_SIZE * 0.65, y: posY + 0.08, z: posZ };
    const footY = posY - HALF_SIZE;

    // 3 forward elevation / gap probes
    for (const d of [1.4, 3.2, 5.5]) {
      const s = findSurfaceFast(layout, [], posX + d, posZ, footY + 2.6);
      const hitSolid = s.tag !== 'floor';
      rays.push({
        from: origin,
        to: { x: posX + d, y: hitSolid ? s.y + 0.04 : layout.floorY + 0.05, z: posZ },
        color: hitSolid ? 0x1e8e5a : 0xd95d24,
        hit: hitSolid,
      });
    }

    // Left / right side-lane probes (+2.8m)
    for (const dz of [-1.55, 1.55]) {
      const solid = hasElevatedGroundAt(layout, [], posX + 2.8, posZ + dz);
      rays.push({
        from: origin,
        to: { x: posX + 2.8, y: footY + 0.05, z: posZ + dz },
        color: solid ? 0x2b759f : 0x9aa3b2,
        hit: solid,
      });
    }

    // Forward obstacle / overhang / wall ray
    let hitX = posX + 4.8;
    let hitY = posY + 0.16;
    let hitObs = false;
    for (const b of layout.boxes) {
      if (b.isGhost || b.kind === 'goal' || b.kind === 'platform' || b.kind === 'bridge' || b.kind === 'belt' || b.kind === 'rail' || b.kind === 'curb') continue;
      const frontX = b.x - b.w * 0.5;
      if (frontX > posX && frontX < hitX && Math.abs(posZ - b.z) < b.d * 0.5 + 0.9) {
        hitX = frontX;
        hitY = b.kind === 'overhang' ? b.y - b.h * 0.5 : b.y;
        hitObs = true;
      }
    }
    rays.push({
      from: origin,
      to: { x: hitX, y: hitY, z: posZ },
      color: hitObs ? 0xe07b20 : 0x7c8696,
      hit: hitObs,
    });

    return rays;
  }

  public async stepGeneration(): Promise<MLTrainingStats> {
    await this.ensureBackend();
    this.generation += 1;

    this.population[0].set(this.bestGenome);
    for (let g = 1; g < POPULATION_SIZE; g++) {
      const dst = this.population[g];
      for (let i = 0; i < GENOME_LEN; i++) {
        dst[i] = clamp(this.mean[i] + gaussianRandom() * this.std[i], -3.6, 3.6);
      }
    }

    const baseSeed = Math.floor(Math.random() * 80000) + 1000;
    const curriculum: CourseLayout[] = [
      this.activeLayout,
      generateArticulatedCourse(baseSeed, 'medium'),
      generateArticulatedCourse(baseSeed + 53, 'medium'),
    ];

    let gpuBonus: Float32Array | null = null;
    if (this.backend === 'webgpu' && this.gpu.isReady) {
      for (let g = 0; g < POPULATION_SIZE; g++) {
        this.packedGenomes.set(this.population[g], g * GENOME_LEN);
      }
      const gpuOut = await this.gpu.evaluateBatch(
        this.packedGenomes,
        POPULATION_SIZE,
        this.probeObs,
        8
      );
      if (gpuOut) {
        gpuBonus = new Float32Array(POPULATION_SIZE);
        for (let g = 0; g < POPULATION_SIZE; g++) {
          let drive = 0;
          for (let s = 0; s < 8; s++) {
            drive += Math.max(0, gpuOut[(g * 8 + s) * ACT_DIM]);
          }
          gpuBonus[g] = drive * 1.4;
        }
      }
    }

    const scores = new Array<{
      idx: number;
      fitness: number;
      reward: number;
      penalty: number;
      chainScore: number;
      progressPct: number;
      falls: number;
      stalls: number;
      reachedCount: number;
    }>(POPULATION_SIZE);

    let sumFit = 0;
    let sumRew = 0;
    let sumPen = 0;
    let genStalls = 0;

    for (let g = 0; g < POPULATION_SIZE; g++) {
      const genome = this.population[g];
      let gFit = gpuBonus ? gpuBonus[g] : 0;
      let gRew = 0;
      let gPen = 0;
      let gChain = 0;
      let gProg = 0;
      let gFalls = 0;
      let gStalls = 0;
      let gReached = 0;

      for (let c = 0; c < curriculum.length; c++) {
        const res = this.evaluateRollout(genome, curriculum[c]);
        this.attempts += 1;
        gFit += res.fitness;
        gRew += res.reward;
        gPen += res.penalty;
        gChain += res.chainScore;
        gProg += res.progressPct;
        gFalls += res.falls;
        gStalls += res.stalls;
        if (res.reached && res.falls === 0) gReached += 1;
      }

      const invC = 1 / curriculum.length;
      const avgF = gFit * invC;
      const avgR = gRew * invC;
      const avgP = gPen * invC;

      sumFit += avgF;
      sumRew += avgR;
      sumPen += avgP;
      genStalls += gStalls;
      this.totalStalls += gStalls;

      scores[g] = {
        idx: g,
        fitness: avgF,
        reward: avgR,
        penalty: avgP,
        chainScore: gChain * invC,
        progressPct: gProg * invC,
        falls: gFalls,
        stalls: gStalls,
        reachedCount: gReached,
      };
    }

    scores.sort((a, b) => b.fitness - a.fitness);
    this.avgFitness = sumFit / POPULATION_SIZE;
    this.lastAvgReward = sumRew / POPULATION_SIZE;
    this.lastAvgPenalty = sumPen / POPULATION_SIZE;
    this.lastGenStalls = genStalls;

    const top = scores[0];
    if (top.fitness >= this.bestFitness || this.generation === 1) {
      this.bestFitness = top.fitness;
      this.bestReward = top.reward;
      this.bestPenalty = top.penalty;
      this.bestChainScore = top.chainScore;
      this.bestProgressPct = top.progressPct;
      this.bestFalls = top.falls;
      this.bestGenome.set(this.population[top.idx]);
    }

    // Verify whether the current best policy cleanly completes the ACTIVE course (zero floor falls, zero stalls)
    const activeCheck = this.evaluateRollout(this.bestGenome, this.activeLayout);
    if (activeCheck.reached && activeCheck.falls === 0 && activeCheck.stalls === 0) {
      this.courseCompletions += 1;
    }

    const valStats = this.evaluateValidationSuite(this.bestGenome);
    this.generalizationPct = valStats.generalizationPct;
    this.elementMastery = valStats.mastery;
    if (
      valStats.allSolvedFlawless ||
      (top.reachedCount === curriculum.length && top.falls === 0 && top.stalls === 0)
    ) {
      this.solved = true;
    }

    const elapsedSec = Math.max(0.05, (performance.now() - this.trainStartMs) / 1000);
    this.attemptsPerSec = (this.attempts - this.trainStartAttempts) / elapsedSec;

    this.fitnessHistory.push(Math.round(this.bestFitness));
    this.rewardHistory.push(Math.round(this.bestReward));
    this.penaltyHistory.push(Math.round(this.bestPenalty));
    if (this.fitnessHistory.length > 60) {
      this.fitnessHistory.shift();
      this.rewardHistory.shift();
      this.penaltyHistory.shift();
    }

    const lr = 0.6;
    const minStd = this.solved ? 0.06 : 0.1;
    const decay = 0.965;
    for (let i = 0; i < GENOME_LEN; i++) {
      let eliteMean = 0;
      for (let e = 0; e < ELITE_COUNT; e++) {
        eliteMean += this.population[scores[e].idx][i];
      }
      eliteMean /= ELITE_COUNT;

      let eliteVar = 0;
      for (let e = 0; e < ELITE_COUNT; e++) {
        const d = this.population[scores[e].idx][i] - eliteMean;
        eliteVar += d * d;
      }
      eliteVar /= ELITE_COUNT;

      this.mean[i] = this.mean[i] * (1 - lr) + eliteMean * lr;
      this.std[i] = Math.max(minStd, Math.sqrt(eliteVar) * 0.72 + this.std[i] * 0.28 * decay);
    }

    if (this.generation % 5 === 0) {
      this.saveToStorage();
    }

    return this.getStats();
  }

  /**
   * Targeted Go-Explore Micro-RL Loop:
   * When the cube stalls or touches floorY at `failX`, we do NOT restart from spawn!
   * Instead we launch a blazing-fast focused CEM burst starting directly from
   * the kinematic run-up checkpoint `cp` (~3.5-5.5m earlier, full velocity intact)
   * over a short ~135-tick horizon until the policy cleanly clears `failX + 6m`,
   * then fold the learned improvement permanently back into the global neural brain.
   */
  public trainFromCheckpoint(
    cp: KinematicCheckpoint,
    failX: number,
    microGens = 8
  ): { stats: MLTrainingStats; cleared: boolean } {
    const layout = this.activeLayout;
    const goalTargetX = Math.min(layout.goalX ?? failX + 8, failX + 6.5);
    const localPop = 28;
    const localElites = 6;
    const localMean = new Float32Array(this.bestGenome);
    const localStd = new Float32Array(GENOME_LEN);
    localStd.fill(0.28);

    const localBest = new Float32Array(this.bestGenome);
    let localBestFit = -Infinity;
    let cleared = false;

    const candidates: Float32Array[] = Array.from(
      { length: localPop },
      () => new Float32Array(GENOME_LEN)
    );
    const ranked: { idx: number; fitness: number; maxX: number; falls: number; stalls: number }[] =
      new Array(localPop);

    for (let g = 0; g < microGens; g++) {
      candidates[0].set(localBest);
      for (let k = 1; k < localPop; k++) {
        const dst = candidates[k];
        for (let i = 0; i < GENOME_LEN; i++) {
          dst[i] = clamp(localMean[i] + gaussianRandom() * localStd[i], -3.6, 3.6);
        }
      }

      for (let k = 0; k < localPop; k++) {
        const res = this.evaluateRollout(candidates[k], layout, cp, 135, goalTargetX);
        this.attempts += 1;
        if (res.stalls > 0) this.totalStalls += res.stalls;
        // Strongly reward clearing past the critical point with zero floor touches
        const reachBonus = res.reached ? 500 : 0;
        ranked[k] = {
          idx: k,
          fitness: res.fitness + reachBonus,
          maxX: res.progressPct,
          falls: res.falls,
          stalls: res.stalls,
        };
      }

      ranked.sort((a, b) => b.fitness - a.fitness);
      const top = ranked[0];
      if (top.fitness > localBestFit) {
        localBestFit = top.fitness;
        localBest.set(candidates[top.idx]);
        if (top.falls === 0 && top.stalls === 0 && top.fitness > 300) {
          cleared = true;
        }
      }

      // Fast CEM update
      for (let i = 0; i < GENOME_LEN; i++) {
        let em = 0;
        for (let e = 0; e < localElites; e++) em += candidates[ranked[e].idx][i];
        em /= localElites;
        localMean[i] = localMean[i] * 0.35 + em * 0.65;
        localStd[i] = Math.max(0.08, localStd[i] * 0.84);
      }

      if (cleared && g >= 2) break;
    }

    // Gently consolidate the local breakthrough into the persistent global brain
    // (small blend preserves prior mastered chaining while locking in the fix!)
    const blend = cleared ? 0.68 : 0.32;
    for (let i = 0; i < GENOME_LEN; i++) {
      this.bestGenome[i] = this.bestGenome[i] * (1 - blend) + localBest[i] * blend;
      this.mean[i] = this.mean[i] * (1 - blend * 0.6) + localBest[i] * (blend * 0.6);
    }

    this.checkpointRecoveries += 1;
    this.lastCriticalElement = cp.segmentType || 'ostacolo';
    this.saveToStorage();
    return { stats: this.getStats(), cleared };
  }

  private evaluateValidationSuite(genome: Float32Array): {
    generalizationPct: number;
    allSolvedFlawless: boolean;
    mastery: Record<string, number>;
  } {
    const counts: Record<string, { ok: number; total: number }> = {};
    for (const t of TRACKED_ELEMENTS) counts[t] = { ok: 0, total: 0 };

    let totalProg = 0;
    let flawlessCount = 0;

    for (let c = 0; c < this.validationSuite.length; c++) {
      const res = this.evaluateRollout(genome, this.validationSuite[c]);
      totalProg += res.progressPct;
      if (res.reached && res.falls === 0 && res.stalls === 0) {
        flawlessCount += 1;
      }
      for (let i = 0; i < res.clearedTypes.length; i++) {
        const t = res.clearedTypes[i];
        if (counts[t]) {
          counts[t].ok += 1;
          counts[t].total += 1;
        }
      }
      for (let i = 0; i < res.failedTypes.length; i++) {
        const t = res.failedTypes[i];
        if (counts[t]) counts[t].total += 1;
      }
    }

    const mastery: Record<string, number> = {};
    for (const t of TRACKED_ELEMENTS) {
      const c = counts[t];
      mastery[t] = c.total > 0 ? Math.round((c.ok / c.total) * 100) : 0;
    }

    return {
      generalizationPct: totalProg / this.validationSuite.length,
      allSolvedFlawless: flawlessCount === this.validationSuite.length,
      mastery,
    };
  }

  /**
   * Full-fidelity zero-allocation deterministic rollout matching MovementController.
   * ZERO-FLOOR tolerance: touching floorY after start deck gives MAXIMUM FAIL (-1200)!
   * STALL / POSITION-LOCK tolerance: stalling >= 20 ticks or 2 rope swings gives MAXIMUM FAIL (-1200)!
   */
  private evaluateRollout(
    genome: Float32Array,
    layout: CourseLayout,
    startCp?: KinematicCheckpoint,
    horizonTicks?: number,
    goalOverrideX?: number
  ): RolloutResult {
    const params = this.params;
    const goalX = goalOverrideX ?? (layout.goalX ?? layout.spawn.x + 60);
    const startX = startCp ? startCp.x : layout.spawn.x;
    const totalDist = Math.max(startCp ? 4 : 10, goalX - startX);

    const lifts: HeadlessLiftState[] = [];
    if (layout.lift) {
      const l = layout.lift;
      const initPhase = startCp ? startCp.liftPhase : 0;
      const s = 0.5 - 0.5 * Math.cos(initPhase);
      const y0 = l.yStart + (l.yEnd - l.yStart) * s;
      const velY0 = (l.yEnd - l.yStart) * 0.5 * Math.sin(initPhase) * l.speed * 1.45;
      lifts.push({ ...l, phase: initPhase, y: y0, velY: velY0 });
    }
    if (layout.extraLifts) {
      for (let i = 0; i < layout.extraLifts.length; i++) {
        const l = layout.extraLifts[i];
        const initPhase =
          startCp && startCp.extraLiftPhases && startCp.extraLiftPhases[i] !== undefined
            ? startCp.extraLiftPhases[i]
            : 0;
        const s = 0.5 - 0.5 * Math.cos(initPhase);
        const y0 = l.yStart + (l.yEnd - l.yStart) * s;
        const velY0 = (l.yEnd - l.yStart) * 0.5 * Math.sin(initPhase) * l.speed * 1.45;
        lifts.push({ ...l, phase: initPhase, y: y0, velY: velY0 });
      }
    }

    const swings: SwingAnchorDef[] = [];
    if (layout.swingAnchor) swings.push(layout.swingAnchor);
    if (layout.extraSwings) swings.push(...layout.extraSwings);

    const segs = layout.segments ?? [];
    let segIdx = 0;
    if (startCp) {
      while (segIdx < segs.length && segs[segIdx].xEnd < startX - 0.5) {
        segIdx += 1;
      }
    }
    let segHadError = false;
    const clearedTypes: SegmentType[] = [];
    const failedTypes: SegmentType[] = [];

    let x = startCp ? startCp.x : layout.spawn.x;
    let y = startCp ? startCp.y : layout.spawn.y;
    let z = startCp ? startCp.z : layout.spawn.z;
    let vx = startCp ? startCp.vx : 0;
    let vy = startCp ? startCp.vy : 0;
    let vz = startCp ? startCp.vz : 0;
    let grounded = startCp ? startCp.grounded : true;
    let onLift = startCp ? startCp.onLift : false;
    let onLiftVelY = startCp ? startCp.onLiftVelY : 0;
    let slideTimer = startCp ? startCp.slideTimer : 0;
    let diveActive = false;
    let rollTimer = 0;
    let vaultTimer = 0;
    let vaultStartX = 0;
    let vaultEndX = 0;
    let vaultStartY = 0;
    let wallRunTimer = startCp ? startCp.wallRunTimer : 0;
    let wallNormalZ = 0;
    let lastRampNx = 0;
    let lastRampNy = 0;
    let coyote = startCp ? startCp.coyoteTimer : 0;
    let railCoyote = startCp ? startCp.railCoyoteTimer : 0;
    let swingActive = false;
    let activeSwing: SwingAnchorDef | null = null;
    let swingAngle = 0;
    let swingAngVel = 0;
    let swingCooldown = 0;
    let swingReversals = 0;
    let swingAccumAngle = 0;
    let prevJump = false;
    let prevSlide = false;
    let prevSwing = false;
    let prevMoveX = 0;

    let maxX = x;
    let falls = 0;
    let stalls = 0;
    let stallTicks = 0;
    let slowTicks = 0;
    let rolls = 0;
    let hardFalls = 0;
    let bumps = 0;
    let cleanStreak = 0;
    let reached = false;
    let reward = 0;
    let penalty = 0;
    let chainScore = 0;
    let ticksUsed = 0;

    // Move bonuses awarded once per segment
    let rewardedWall = false;
    let rewardedSwing = false;
    let rewardedLift = false;
    let rewardedRamp = false;
    let rewardedSlide = false;
    let rewardedLowPass = false;
    let penalizedOverhangHit = false;
    let rewardedVault = false;
    let rewardedRail = false;

    const dt = 1 / 30;
    const maxTicks = horizonTicks ?? Math.min(960, segs.length * 64 + 140);
    const obs = this.roObs;
    const hidden = this.roHidden;
    const out = this.roOut;
    const boxes = layout.boxes;

    for (let tick = 0; tick < maxTicks; tick++) {
      ticksUsed = tick + 1;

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

      const overOpenChasm = !hasElevatedGroundAt(layout, lifts, x, z);
      wallNormalZ = findWallNormalZ(
        layout,
        x,
        y,
        z,
        grounded,
        overOpenChasm ? 1.05 : 0.52
      );

      buildAgentObservation(
        layout,
        x,
        y,
        z,
        vx,
        vy,
        grounded,
        railCoyote,
        wallNormalZ,
        onLift ? onLiftVelY : 0,
        lifts,
        obs
      );
      forwardMLPFast(genome, obs, hidden, out);

      const seg = senseUpcomingSegment(layout, x);
      const targetZ = seg ? seg.z : 0;
      const dz = targetZ - z;
      const autoZ = Math.abs(dz) > 0.1 ? clamp(dz * 1.65, -0.85, 0.85) : 0;
      const learnedZ = clamp(out[4], -0.45, 0.45) * (seg?.type === 'wall_run' ? 0.65 : 0.12);
      const moveZ = clamp(autoZ + learnedZ, -0.9, 0.9);
      const moveX = out[0] > 1 ? 1 : out[0] < -1 ? -1 : out[0];
      const jumpHeld = out[1] > 0.12;
      const jumpPressed = jumpHeld && !prevJump;
      const slideHeld = out[2] > 0.18;
      const slidePressed = slideHeld && !prevSlide;
      const swingHeld = out[3] > 0.08;
      const swingPressed = swingHeld && !prevSwing;
      prevJump = jumpHeld;
      prevSlide = slideHeld;
      prevSwing = swingHeld;

      const jerkX = Math.abs(moveX - prevMoveX);
      prevMoveX = moveX;
      const minIdealVx = params.moveSpeed * 0.52;
      const slowFloorVx = params.moveSpeed * 0.42;
      const maxIdealVx = params.moveSpeed * 1.12;
      const overspeedVx = params.moveSpeed * 1.18;

      if (jerkX > 0.55) {
        penalty += (jerkX - 0.55) * 1.1;
      }
      if (moveX < -0.15) {
        penalty += 0.95;
        cleanStreak = Math.max(0, cleanStreak - 1);
      }

      // Reward smooth, harmonious forward flow strictly inside optimal speed band
      if (
        grounded &&
        vx >= minIdealVx &&
        vx <= maxIdealVx &&
        !segHadError &&
        rollTimer <= 0 &&
        jerkX < 0.3
      ) {
        reward += 0.55 + Math.min(0.7, cleanStreak * 0.08);
        slowTicks = 0;
      } else if (grounded && tick > 10 && !onLift && !swingActive && vaultTimer <= 0) {
        if (vx < slowFloorVx) {
          penalty += 3.2; // advancing too slowly
          cleanStreak = Math.max(0, cleanStreak - 1);
          slowTicks += 1;
        } else if (vx < minIdealVx) {
          penalty += 1.2;
          slowTicks = Math.max(0, slowTicks - 1);
        } else {
          slowTicks = 0;
        }
      } else {
        slowTicks = 0;
      }

      // Vault arc
      if (vaultTimer > 0) {
        vaultTimer -= dt;
        const t = 1 - Math.max(0, vaultTimer) / 0.34;
        x = vaultStartX + (vaultEndX - vaultStartX) * t;
        y = vaultStartY + Math.sin(t * Math.PI) * 1.15;
        if (x > maxX) maxX = x;
        stallTicks = 0;
        continue;
      }

      // Active pendulum swing
      if (swingActive && activeSwing) {
        const a = activeSwing;
        const L = a.ropeLength;
        const prevAngVel = swingAngVel;
        swingAngVel += (-(params.gravity * 0.9) / L) * Math.sin(swingAngle) * dt;
        if (moveX > 0.1 || moveX < -0.1) swingAngVel += moveX * 1.5 * dt;
        const dAngle = swingAngVel * dt;
        swingAngle += dAngle;
        swingAccumAngle += Math.abs(dAngle);
        if (
          prevAngVel !== 0 &&
          swingAngVel !== 0 &&
          Math.sign(prevAngVel) !== Math.sign(swingAngVel)
        ) {
          swingReversals += 1;
        }
        const swingCycles = Math.max(
          Math.floor(swingReversals / 2),
          Math.floor(swingAccumAngle / (Math.PI * 2))
        );
        x = a.x + Math.sin(swingAngle) * L;
        y = Math.max(layout.floorY + HALF_SIZE, a.y - Math.cos(swingAngle) * L);
        vx = swingAngVel * L * Math.cos(swingAngle);
        vy = swingAngVel * L * Math.sin(swingAngle);
        if (jumpPressed) {
          swingActive = false;
          activeSwing = null;
          swingCooldown = 0.55;
          swingReversals = 0;
          swingAccumAngle = 0;
          vx = Math.max(vx * 1.18, 7.6);
          vy = Math.max(vy * 1.25 + 3.6, 6.8);
          if (!rewardedSwing && vx > 2.5) {
            rewardedSwing = true;
            reward += 35;
            chainScore += 1;
          }
        } else if (swingCycles >= 2) {
          // Staying attached for 2 full swings without releasing = MAXIMUM PENALTY stall
          stalls = 1;
          penalty += 1200;
          cleanStreak = 0;
          segHadError = true;
          failedTypes.push('swing');
          break;
        }
        if (x > maxX) maxX = x;
        stallTicks = 0;
        continue;
      }

      // Swing attach
      if (swings.length > 0 && swingCooldown <= 0 && !grounded) {
        for (let i = 0; i < swings.length; i++) {
          const a = swings[i];
          const dist = Math.hypot(x - a.x, y - a.y);
          if ((swingPressed || swingHeld) && dist < a.ropeLength + 1.85) {
            swingActive = true;
            activeSwing = a;
            swingAngle = Math.atan2(x - a.x, a.y - y);
            const tanSpd = vx * Math.cos(swingAngle) + vy * Math.sin(swingAngle);
            swingAngVel = clamp(tanSpd / a.ropeLength, 1.55, 3.2);
            swingReversals = 0;
            swingAccumAngle = 0;
            break;
          }
        }
        if (swingActive) {
          stallTicks = 0;
          continue;
        }
      }

      const hFactor = slideTimer > 0 ? 0.46 : rollTimer > 0 ? 0.72 : 1;
      const halfH = HALF_SIZE * hFactor;
      const speedCap = params.moveSpeed * (slideTimer > 0 ? 1.2 : rollTimer > 0 ? 1.06 : 0.96);
      const desVx = moveX * speedCap;
      const desVz = moveZ * speedCap;

      if (grounded) {
        if (slideTimer > 0) slideTimer -= dt;
        else if (rollTimer > 0) {
          rollTimer -= dt;
          penalty += 1.4; // ongoing penalty during ungraceful roll
        }
        const k = 1 - Math.exp(-11 * dt);
        vx += (desVx - vx) * k;
        vz += (desVz - vz) * k;
      } else {
        const k = 1 - Math.exp(-4.5 * params.airSteering * dt);
        vx += (desVx - vx) * k;
        vz += (desVz - vz) * k;
      }

      // Slide / Squash for low passages (discourage gratuitous air dives that cause rolls)
      const nearOverhang = obs[15] > 0.35 || obs[23] > 0.5 || seg?.type === 'overhang';
      if (slidePressed) {
        if (grounded && Math.abs(vx) > 1.6) {
          slideTimer = 0.72;
          if (!rewardedSlide && nearOverhang) {
            rewardedSlide = true;
            cleanStreak += 1;
            reward += 36 + Math.min(60, cleanStreak * 10);
            chainScore += 1;
          }
        } else if (!grounded && !diveActive) {
          diveActive = true;
          vx += 3.2;
          vy = Math.max(vy, 1.4);
          if (!nearOverhang) {
            penalty += 18; // avoid unnecessary air dive leading to roll
          }
        }
      }

      // Jump / Wall kick / Lift momentum / Rail coyote transfer / Slide jump
      if (jumpPressed) {
        if (!grounded && wallNormalZ !== 0) {
          vz = wallNormalZ * 4.8;
          vy = 9.4;
          vx = Math.max(vx, 8.8);
          wallRunTimer = 0;
          if (!rewardedWall) {
            rewardedWall = true;
            reward += 30;
            chainScore += 1;
          }
        } else if (grounded || coyote > 0 || railCoyote > 0) {
          const wasRailCoyote = !grounded && railCoyote > 0;
          let jVy = 9.9 * (0.94 + params.holdJumpBoost * 0.14);
          if (slideTimer > 0) {
            slideTimer = 0;
            vx *= 1.28;
            jVy = 9.5;
            chainScore += 1;
          } else if (wasRailCoyote) {
            vx = Math.max(vx, 9.8);
            jVy = 9.8;
            if (!rewardedRail) {
              rewardedRail = true;
              reward += 28;
              chainScore += 1;
            }
          }
          if (onLift && onLiftVelY > 0.2) {
            jVy += onLiftVelY * 0.92;
            if (!rewardedLift) {
              rewardedLift = true;
              reward += 28;
              chainScore += 1;
            }
          }
          vy = jVy;
          grounded = false;
          coyote = 0;
          railCoyote = 0;
        }
      }

      // Wall-run / wall-walk: mandatory horizontal glide whenever a wall exists with no floor block or belt underneath!
      const isWallRunning =
        !grounded &&
        wallNormalZ !== 0 &&
        (overOpenChasm || Math.hypot(vx, vz) > 3.6) &&
        wallRunTimer < 2.8;

      if (isWallRunning) {
        wallRunTimer += dt;
        if (overOpenChasm) {
          const faceZ = findWallFaceZ(layout, x, y, z, 1.05);
          if (faceZ !== null) {
            z += (faceZ - z) * (1 - Math.exp(-16 * dt));
          }
          vy = Math.max(vy, 0.0);
          vx = Math.max(vx, 6.8);
        } else {
          vy -= params.gravity * 0.14 * dt;
          vy = Math.max(vy, -0.35);
        }
        if (!rewardedWall) {
          rewardedWall = true;
          cleanStreak += 1;
          reward += 55 + Math.min(60, cleanStreak * 10);
          chainScore += 1;
        }
      } else {
        if (grounded) wallRunTimer = 0;
        vy -= params.gravity * (vy > 0 && jumpHeld ? 0.74 : 1.08) * dt;
      }

      // Vault detection
      if (grounded && Math.abs(vx) > 3.0 && slideTimer <= 0) {
        const probeX = x + Math.sign(vx) * (HALF_SIZE + 0.6);
        for (let i = 0; i < boxes.length; i++) {
          const b = boxes[i];
          if (b.kind !== 'pillar') continue;
          const oh = b.y + b.h * 0.5 - (y - HALF_SIZE);
          if (oh > 0.35 && oh <= 1.38 && probeX > b.x - b.w * 0.5 && probeX < b.x + b.w * 0.5) {
            vaultTimer = 0.34;
            vaultStartX = x;
            vaultEndX = x + Math.sign(vx) * (b.w + 1.5);
            vaultStartY = y;
            if (!rewardedVault) {
              rewardedVault = true;
              reward += 24;
              chainScore += 1;
            }
            break;
          }
        }
        if (vaultTimer > 0) {
          stallTicks = 0;
          continue;
        }
      }

      x += vx * dt;
      z += vz * dt;
      y += vy * dt;

      // Keep squashed low while directly underneath an overhang ceiling & reward clean low pass
      let underOverhang = false;
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        if (b.kind !== 'overhang') continue;
        if (
          x >= b.x - b.w * 0.5 &&
          x <= b.x + b.w * 0.5 &&
          Math.abs(z - b.z) < b.d * 0.5 + HALF_SIZE
        ) {
          const boxBottom = b.y - b.h * 0.5;
          if (y - halfH < boxBottom && boxBottom - (y - halfH) < 1.8) {
            underOverhang = true;
            if (slideTimer > 0 || slideHeld) {
              slideTimer = Math.max(slideTimer, 0.14);
              if (!rewardedLowPass) {
                rewardedLowPass = true;
                cleanStreak += 1;
                reward += 48 + Math.min(60, cleanStreak * 10);
                chainScore += 1;
              }
            } else {
              penalty += 18;
              cleanStreak = 0;
              segHadError = true;
            }
            break;
          }
        }
      }

      // Solid horizontal wall/pillar/overhang collision
      const activeHalfH = underOverhang && (slideTimer > 0 || slideHeld) ? HALF_SIZE * 0.46 : halfH;
      const fY = y - activeHalfH;
      const hY = y + activeHalfH;
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        if (b.isGhost || b.kind === 'goal') continue;
        if (b.kind !== 'wall' && b.kind !== 'pillar' && b.kind !== 'overhang') continue;
        if (hY <= b.y - b.h * 0.5 + 0.05 || fY >= b.y + b.h * 0.5 - 0.12) continue;
        const ox = b.w * 0.5 + HALF_SIZE - Math.abs(x - b.x);
        const oz = b.d * 0.5 + HALF_SIZE - Math.abs(z - b.z);
        if (ox > 0 && oz > 0) {
          if (ox < oz) {
            x += x < b.x ? -ox : ox;
            vx = 0;
            bumps += 1;
            cleanStreak = 0;
            segHadError = true;
            if (b.kind === 'overhang') {
              penalty += 4.5;
              if (!penalizedOverhangHit) {
                penalizedOverhangHit = true;
                penalty += 95; // must squash/slide under low passages!
              }
            } else {
              penalty += 4.2;
            }
          } else {
            z += z < b.z ? -oz : oz;
            vz = 0;
            bumps += 1;
            penalty += 2.0;
            cleanStreak = Math.max(0, cleanStreak - 1);
          }
        }
      }

      const sup = findSurfaceFast(layout, lifts, x, z, y - activeHalfH);
      const minCY = sup.y + activeHalfH;
      const prevWasGrounded = grounded;
      const landingVy = vy;

      // Ramp crest tangent launch
      if (prevWasGrounded && lastRampNy > 0 && sup.tag !== 'ramp' && vx > 2.4) {
        const spd = Math.hypot(vx, vy);
        const dot = vx * lastRampNx + vy * lastRampNy;
        const tx = vx - dot * lastRampNx;
        const ty = vy - dot * lastRampNy;
        const tLen = Math.hypot(tx, ty) || 1;
        vx = (tx / tLen) * spd * 1.1;
        vy = Math.max((ty / tLen) * spd * 1.1, 6.4);
        grounded = false;
        lastRampNx = 0;
        lastRampNy = 0;
        if (!rewardedRamp) {
          rewardedRamp = true;
          cleanStreak += 1;
          reward += 28 + Math.min(45, cleanStreak * 8);
          chainScore += 1;
        }
      } else if (y <= minCY + (prevWasGrounded && vy <= 0.4 ? 0.34 : 0.02) && vy <= 0.8) {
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
        lastRampNx = sup.tag === 'ramp' ? sup.nx : 0;
        lastRampNy = sup.tag === 'ramp' ? sup.ny : 0;

        if (!prevWasGrounded) {
          const impactSpeed = -landingVy;
          if (slideHeld && nearOverhang) {
            // Smooth landing-slide directly into low passage
            diveActive = false;
            slideTimer = 0.85;
            if (!rewardedSlide) {
              rewardedSlide = true;
              cleanStreak += 1;
              reward += 36 + Math.min(50, cleanStreak * 10);
              chainScore += 1;
            }
          } else if (diveActive) {
            diveActive = false;
            rollTimer = 0.45;
            rolls += 1;
            penalty += 65; // penalty for rolling!
            cleanStreak = 0;
            segHadError = true;
          } else if (slideHeld) {
            slideTimer = 0.8;
          } else if (impactSpeed > 11.2) {
            // Hard drop / ungraceful landing penalty
            hardFalls += 1;
            penalty += 22 + (impactSpeed - 11.2) * 5.5;
            cleanStreak = 0;
            segHadError = true;
          }
        }

        // ZERO-FLOOR RULE: MAXIMUM PENALTY (-1200) on touching studio floorY anywhere after spawn deck!
        if (sup.tag === 'floor' && x > layout.spawn.x + 1.2 && x < goalX) {
          falls = 1;
          penalty += 1200;
          cleanStreak = 0;
          segHadError = true;
          if (segIdx < segs.length && TRACKED_ELEMENTS.includes(segs[segIdx].type)) {
            failedTypes.push(segs[segIdx].type);
          }
          break;
        }
      } else {
        grounded = false;
        onLift = false;
        onLiftVelY = 0;
      }

      // Segment chaining clear tracker
      while (segIdx < segs.length && x > segs[segIdx].xEnd) {
        const sType = segs[segIdx].type;
        if (TRACKED_ELEMENTS.includes(sType)) {
          if (segHadError) {
            failedTypes.push(sType);
            cleanStreak = 0;
          } else {
            clearedTypes.push(sType);
            cleanStreak += 1;
            reward += 55 + Math.min(90, cleanStreak * 14); // progressive harmonious streak bonus!
            chainScore += 1;
          }
        }
        segHadError = false;
        rewardedWall = false;
        rewardedSwing = false;
        rewardedLift = false;
        rewardedRamp = false;
        rewardedSlide = false;
        rewardedLowPass = false;
        penalizedOverhangHit = false;
        rewardedVault = false;
        rewardedRail = false;
        segIdx += 1;
      }

      // Overspeed penalty when advancing excessively fast (excluding intentional belt boosts & airborne launches)
      const hSpd = Math.hypot(vx, vz);
      if (grounded && sup.beltSpeed <= 0.1 && slideTimer <= 0 && vx > overspeedVx) {
        penalty += 2.6 + (vx - overspeedVx) * 1.9;
        cleanStreak = 0;
      } else if (!grounded && !swingActive && hSpd > params.moveSpeed * 1.38) {
        penalty += 2.2 + (hSpd - params.moveSpeed * 1.38) * 1.6;
        cleanStreak = Math.max(0, cleanStreak - 1);
      }

      // HARD POSITION-LOCK / STALL / TOO-SLOW CHECK -> MAXIMUM PENALTY (-1200) & restart!
      if (x > maxX + 0.05 && vx > 0.45) {
        maxX = x;
        stallTicks = 0;
      } else {
        stallTicks += 1;
      }
      if (stallTicks >= 20 || slowTicks >= 26) {
        stalls = 1;
        penalty += 1200;
        cleanStreak = 0;
        if (segIdx < segs.length && TRACKED_ELEMENTS.includes(segs[segIdx].type)) {
          failedTypes.push(segs[segIdx].type);
        }
        break;
      }

      if (x >= goalX) {
        reached = true;
        reward += 520 + Math.max(0, 260 - ticksUsed * 0.42);
        if (falls === 0 && stalls === 0 && rolls === 0 && hardFalls === 0 && bumps === 0) {
          reward += 420; // perfect harmonious zero-blemish run bonus!
        } else if (falls === 0 && stalls === 0) {
          reward += 180; // zero-floor completion bonus
        }
        break;
      }
    }

    const progress = clamp((maxX - startX) / totalDist, 0, 1);
    reward += progress * 400 + (maxX - startX) * 6.5;
    penalty += ticksUsed * 0.22;

    return {
      fitness: reward - penalty,
      reward,
      penalty,
      chainScore,
      progressPct: progress * 100,
      falls,
      stalls,
      reached,
      clearedTypes,
      failedTypes,
    };
  }

  private saveToStorage(): void {
    try {
      const payload = {
        bestGenome: Array.from(this.bestGenome),
        mean: Array.from(this.mean),
        std: Array.from(this.std),
        generation: this.generation,
        attempts: this.attempts,
        totalStalls: this.totalStalls,
        bestFitness: this.bestFitness,
        bestReward: this.bestReward,
        bestPenalty: this.bestPenalty,
        bestChainScore: this.bestChainScore,
        bestProgressPct: this.bestProgressPct,
        bestFalls: this.bestFalls,
        generalizationPct: this.generalizationPct,
        levelsCleared: this.levelsCleared,
        checkpointRecoveries: this.checkpointRecoveries,
        lastCriticalElement: this.lastCriticalElement,
        elementMastery: this.elementMastery,
        solved: this.solved,
        fitnessHistory: this.fitnessHistory,
        rewardHistory: this.rewardHistory,
        penaltyHistory: this.penaltyHistory,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }

  private loadFromStorage(): boolean {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      const p = JSON.parse(raw);
      if (!Array.isArray(p.bestGenome) || p.bestGenome.length !== GENOME_LEN) return false;
      this.bestGenome.set(p.bestGenome);
      if (Array.isArray(p.mean) && p.mean.length === GENOME_LEN) this.mean.set(p.mean);
      if (Array.isArray(p.std) && p.std.length === GENOME_LEN) this.std.set(p.std);
      this.generation = Number(p.generation) || 0;
      this.attempts = Number(p.attempts) || 0;
      this.totalStalls = Number(p.totalStalls) || 0;
      this.bestFitness = typeof p.bestFitness === 'number' ? p.bestFitness : -Infinity;
      this.bestReward = Number(p.bestReward) || 0;
      this.bestPenalty = Number(p.bestPenalty) || 0;
      this.bestChainScore = Number(p.bestChainScore) || 0;
      this.bestProgressPct = Number(p.bestProgressPct) || 0;
      this.bestFalls = Number(p.bestFalls) || 0;
      this.generalizationPct = Number(p.generalizationPct) || 0;
      this.levelsCleared = Number(p.levelsCleared) || 0;
      this.checkpointRecoveries = Number(p.checkpointRecoveries) || 0;
      this.lastCriticalElement = String(p.lastCriticalElement || '');
      this.elementMastery = { ...emptyMastery(), ...(p.elementMastery || {}) };
      this.solved = Boolean(p.solved);
      this.fitnessHistory = Array.isArray(p.fitnessHistory) ? p.fitnessHistory : [];
      this.rewardHistory = Array.isArray(p.rewardHistory) ? p.rewardHistory : [];
      this.penaltyHistory = Array.isArray(p.penaltyHistory) ? p.penaltyHistory : [];
      return true;
    } catch {
      return false;
    }
  }
}
