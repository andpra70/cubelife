import { RapierPhysicsWorld } from './rapierWorld';
import { senseUpcomingSegment } from './levelGenerator';
import {
  CharacterTelemetry,
  CourseLayout,
  DustBurst,
  MechanicId,
  MoveState,
  PhysicsParams,
  RayVizLine,
  SwingAnchorDef,
  TrajectoryBranch,
  Vec3,
} from './types';

export interface InputState {
  moveX: number;
  moveZ: number;
  analogMag: number;
  jumpHeld: boolean;
  jumpPressed: boolean;
  slideHeld: boolean;
  slidePressed: boolean;
  swingHeld: boolean;
  swingPressed: boolean;
  lockFacing: boolean;
}

export const HALF_SIZE = 0.51;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  return current + normalizeAngle(target - current) * (1 - Math.exp(-lambda * dt));
}

const STATE_LABELS: Record<MoveState, string> = {
  idle: 'Fermo',
  turn_in_place: 'Turn in place',
  walk: 'Camminata analogica',
  run: 'Corsa',
  quick_turn: 'Quick turn',
  jump: 'Salto',
  pivot_jump: 'Pivot jump',
  slide: 'Scivolata',
  slide_jump: 'Slide jump',
  dive: 'Dive aereo',
  roll: 'Capriola',
  vault: 'Vaulting',
  wall_kick: 'Wall kick',
  wall_run: 'Wall run',
  swing: 'Swing',
  rail_grind: 'Rail grind',
  carve: 'Carve turn',
};

/**
 * Optimized, zero-sinking kinetic character controller.
 *
 * Every frame strictly enforces:
 *   1. Hard horizontal AABB collision against walls & non-vaulted pillars.
 *   2. Exact supporting surface clamp (`pos.y >= support.y + halfH`) so the
 *      character NEVER sinks beneath floors, platforms, ramps, rails, lifts, or hills.
 *   3. Exact overhang ceiling clamp (`pos.y <= ceilingY - halfH`).
 *   4. Clean momentum preservation across jumps, slides, dives, rolls, vaults,
 *      ramp launches, wall kicks, wall runs, rail coyote transfers, and swings.
 */
export class MovementController {
  public pos: Vec3 = { x: 0, y: HALF_SIZE, z: 0 };
  public vel: Vec3 = { x: 0, y: 0, z: 0 };
  public yaw = Math.PI / 2;
  public facingYaw = Math.PI / 2;
  public pitch = 0;
  public roll = 0;
  public squashY = 1;
  public squashXZ = 1;
  public weightShiftX = 0;
  public weightShiftZ = 0;

  public state: MoveState = 'idle';
  public grounded = true;
  public onLift = false;
  public onLiftVelY = 0;
  private activeSwingAnchor: SwingAnchorDef | null = null;
  private touchedFloorPit = false;
  public jumpChain = 0;
  public holdCharge = 0;
  public coyoteTimer = 0;
  public railCoyoteTimer = 0;
  public railActive = false;
  public swingActive = false;
  public wallNormal: Vec3 | null = null;
  public facingLocked = false;
  public analogMag = 1;

  public demoTime = 0;
  public demoPhase = 'Pronto';
  public lastEvent = '';

  private wasGrounded = true;
  private landChainWindow = 0;
  private quickTurnWindow = 0;
  private quickTurnTimer = 0;
  private slideTimer = 0;
  private diveActive = false;
  private rollTimer = 0;
  private rollAngle = 0;
  private vaultTimer = 0;
  private vaultStart: Vec3 = { x: 0, y: 0, z: 0 };
  private vaultEnd: Vec3 = { x: 0, y: 0, z: 0 };
  private wallRunTimer = 0;
  private wallKickLock = 0;
  private jumpHeldPrev = false;
  private jumpReleasedCut = false;
  private swingAngle = -0.8;
  private swingAngularVel = 0;
  private swingCooldown = 0;
  private swingReversals = 0;
  private swingAccumAngle = 0;
  private swingCycles = 0;
  private swingStalled = false;
  private prevYaw = Math.PI / 2;
  private dustAccum = 0;
  private pendingBursts: DustBurst[] = [];
  private rayLines: RayVizLine[] = [];
  private branches: TrajectoryBranch[] = [];
  private lastRampNormal: Vec3 | null = null;
  private carveProgress = 0;
  private slideHeightFactor = 1;
  private turnAnticipate = 0;
  private demoFlags = new Set<string>();
  private frameEvent: string | null = null;

  private layout: CourseLayout;
  private mechanicId: MechanicId;

  constructor(layout: CourseLayout) {
    this.layout = layout;
    this.mechanicId = layout.id;
    this.reset(layout);
  }

  public reset(layout?: CourseLayout): void {
    if (layout) {
      this.layout = layout;
      this.mechanicId = layout.id;
    }
    this.pos = { ...this.layout.spawn };
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = this.layout.spawnYaw;
    this.facingYaw = this.layout.spawnYaw;
    this.prevYaw = this.layout.spawnYaw;
    this.pitch = 0;
    this.roll = 0;
    this.squashY = 1;
    this.squashXZ = 1;
    this.weightShiftX = 0;
    this.weightShiftZ = 0;
    this.state = 'idle';
    this.grounded = true;
    this.onLift = false;
    this.onLiftVelY = 0;
    this.activeSwingAnchor = null;
    this.touchedFloorPit = false;
    this.jumpChain = 0;
    this.holdCharge = 0;
    this.coyoteTimer = 0;
    this.railCoyoteTimer = 0;
    this.railActive = false;
    this.swingActive = false;
    this.wallNormal = null;
    this.facingLocked = this.mechanicId === 'independent_facing';
    this.analogMag = 1;
    this.demoTime = 0;
    this.demoPhase = 'Inizio';
    this.lastEvent = '';
    this.demoFlags.clear();
    this.wasGrounded = true;
    this.landChainWindow = 0;
    this.quickTurnWindow = 0;
    this.quickTurnTimer = 0;
    this.slideTimer = 0;
    this.diveActive = false;
    this.rollTimer = 0;
    this.rollAngle = 0;
    this.vaultTimer = 0;
    this.wallRunTimer = 0;
    this.wallKickLock = 0;
    this.jumpHeldPrev = false;
    this.jumpReleasedCut = false;
    this.swingCooldown = 0;
    this.swingReversals = 0;
    this.swingAccumAngle = 0;
    this.swingCycles = 0;
    this.swingStalled = false;
    this.carveProgress = 0;
    this.slideHeightFactor = 1;
    this.lastRampNormal = null;
    this.turnAnticipate = 0;
    this.rayLines.length = 0;
    this.branches.length = 0;
    this.frameEvent = null;
  }

  public captureCheckpoint(physics: RapierPhysicsWorld): import('./types').KinematicCheckpoint {
    const phases = physics.getLiftPhases();
    const seg = senseUpcomingSegment(this.layout, this.pos.x);
    return {
      x: this.pos.x,
      y: this.pos.y,
      z: this.pos.z,
      vx: this.vel.x,
      vy: this.vel.y,
      vz: this.vel.z,
      yaw: this.yaw,
      facingYaw: this.facingYaw,
      pitch: this.pitch,
      roll: this.roll,
      grounded: this.grounded,
      onLift: this.onLift,
      onLiftVelY: this.onLiftVelY,
      railActive: this.railActive,
      railCoyoteTimer: this.railCoyoteTimer,
      coyoteTimer: this.coyoteTimer,
      slideTimer: this.slideTimer,
      wallRunTimer: this.wallRunTimer,
      liftPhase: phases.main,
      extraLiftPhases: phases.extras,
      segmentType: seg ? seg.type : 'floor',
    };
  }

  public restoreCheckpoint(
    cp: import('./types').KinematicCheckpoint,
    physics: RapierPhysicsWorld
  ): void {
    this.pos.x = cp.x;
    this.pos.y = cp.y;
    this.pos.z = cp.z;
    this.vel.x = cp.vx;
    this.vel.y = cp.vy;
    this.vel.z = cp.vz;
    this.yaw = cp.yaw;
    this.facingYaw = cp.facingYaw;
    this.prevYaw = cp.yaw;
    this.pitch = cp.pitch;
    this.roll = cp.roll;
    this.grounded = cp.grounded;
    this.onLift = cp.onLift;
    this.onLiftVelY = cp.onLiftVelY;
    this.railActive = cp.railActive;
    this.railCoyoteTimer = cp.railCoyoteTimer;
    this.coyoteTimer = cp.coyoteTimer;
    this.slideTimer = cp.slideTimer;
    this.slideHeightFactor = cp.slideTimer > 0 ? 0.46 : 1;
    this.wallRunTimer = cp.wallRunTimer;
    this.diveActive = false;
    this.rollTimer = 0;
    this.vaultTimer = 0;
    this.swingActive = false;
    this.activeSwingAnchor = null;
    this.swingCooldown = 0;
    this.swingReversals = 0;
    this.swingAccumAngle = 0;
    this.swingCycles = 0;
    this.swingStalled = false;
    this.touchedFloorPit = false;
    this.wallNormal = null;
    this.lastRampNormal = null;
    this.frameEvent = null;
    physics.setLiftPhases(cp.liftPhase, cp.extraLiftPhases);
  }

  public consumeDustBursts(): DustBurst[] {
    if (this.pendingBursts.length === 0) return [];
    const copy = this.pendingBursts;
    this.pendingBursts = [];
    return copy;
  }

  private emitDust(
    x: number,
    y: number,
    z: number,
    count: number,
    scale = 0.24,
    vx = 0,
    vy = 0.65,
    vz = 0
  ): void {
    this.pendingBursts.push({ x, y, z, count, scale, vx, vy, vz });
  }

  private triggerEvent(label: string, soundEvent?: string): void {
    this.lastEvent = label;
    if (soundEvent) this.frameEvent = soundEvent;
  }

  private getAllSwingAnchors(): SwingAnchorDef[] {
    const list: SwingAnchorDef[] = [];
    if (this.layout.swingAnchor) list.push(this.layout.swingAnchor);
    if (this.layout.extraSwings) {
      for (const s of this.layout.extraSwings) list.push(s);
    }
    return list;
  }

  private getNearestSwingAnchor(): SwingAnchorDef | null {
    if (this.activeSwingAnchor) return this.activeSwingAnchor;
    const all = this.getAllSwingAnchors();
    if (all.length === 0) return null;
    let best: SwingAnchorDef = all[0];
    let bestDist = Infinity;
    for (const a of all) {
      const dx = a.x - this.pos.x;
      // Favor upcoming swings slightly ahead
      const score = Math.abs(dx) + (dx < -2.2 ? 12 : 0);
      if (score < bestDist) {
        bestDist = score;
        best = a;
      }
    }
    return best;
  }

  public step(
    dt: number,
    physics: RapierPhysicsWorld,
    params: PhysicsParams,
    manualInput: InputState,
    autoDemo: boolean,
    collectVectors = true,
    externalInput?: InputState | null
  ): CharacterTelemetry {
    const safeDt = Math.min(dt, 0.033);
    this.frameEvent = null;
    this.rayLines.length = 0;
    this.branches.length = 0;

    // Step kinematic lift(s)
    physics.stepLift(safeDt);

    const input = externalInput
      ? externalInput
      : autoDemo
        ? this.computeDemoInput(safeDt, physics)
        : manualInput;
    this.analogMag = input.analogMag;
    this.facingLocked =
      input.lockFacing || (this.mechanicId === 'independent_facing' && autoDemo);

    if (this.mechanicId === 'turn_in_place' && autoDemo) {
      this.stepTurnInPlaceDemo(safeDt);
    } else if (this.mechanicId === 'carve_turn') {
      this.stepCarveTrack(safeDt, input, params, autoDemo);
    } else {
      this.stepGeneralPhysics(safeDt, physics, params, input, autoDemo, collectVectors);
    }

    // Build Motion Matching dotted trajectory arcs when relevant
    if (
      this.mechanicId === 'motion_matching' ||
      this.mechanicId === 'chaining_moves' ||
      this.mechanicId === 'generated_course'
    ) {
      this.updateMotionMatchingBranches(input);
    }

    // Smooth squash & stretch recovery
    const targetSqY = this.slideHeightFactor;
    const targetSqXZ =
      targetSqY < 0.7 ? 1.24 : 1 / Math.sqrt(Math.max(0.6, targetSqY));
    this.squashY = damp(this.squashY, targetSqY, 18, safeDt);
    this.squashXZ = damp(this.squashXZ, targetSqXZ, 18, safeDt);

    // Subtle dust trails
    this.dustAccum += safeDt;
    const hSpeed = Math.hypot(this.vel.x, this.vel.z);
    if (this.dustAccum > 0.065) {
      if (this.state === 'slide' && this.grounded && hSpeed > 2.5) {
        this.emitDust(
          this.pos.x - this.vel.x * 0.04,
          this.pos.y - HALF_SIZE * this.slideHeightFactor + 0.06,
          this.pos.z - this.vel.z * 0.04,
          1,
          0.26,
          -this.vel.x * 0.14,
          0.4,
          0
        );
        this.dustAccum = 0;
      } else if (this.state === 'quick_turn' && this.grounded) {
        this.emitDust(this.pos.x, this.pos.y - HALF_SIZE + 0.08, this.pos.z, 2, 0.28, -this.vel.x * 0.2, 0.6, 0);
        this.dustAccum = 0;
      } else if (this.state === 'wall_run') {
        this.emitDust(this.pos.x, this.pos.y - 0.1, this.pos.z - 0.35, 1, 0.18, -this.vel.x * 0.2, 0.3, 0.35);
        this.dustAccum = 0;
      } else if (this.state === 'rail_grind') {
        this.emitDust(this.pos.x - this.vel.x * 0.02, this.pos.y - HALF_SIZE + 0.02, this.pos.z, 1, 0.14, -this.vel.x * 0.25, 0.55, (Math.random() - 0.5) * 0.9);
        this.dustAccum = 0;
      } else if (this.grounded && hSpeed > 7.5 && Math.random() < 0.25) {
        this.emitDust(this.pos.x - this.vel.x * 0.03, this.pos.y - HALF_SIZE + 0.06, this.pos.z - this.vel.z * 0.03, 1, 0.16, 0, 0.25, 0);
        this.dustAccum = 0;
      }
    }

    this.prevYaw = this.yaw;

    // Velocity vector line
    const speed = Math.hypot(this.vel.x, this.vel.y, this.vel.z);
    if (collectVectors && speed > 0.4) {
      this.rayLines.push({
        from: { x: this.pos.x, y: this.pos.y, z: this.pos.z },
        to: {
          x: this.pos.x + this.vel.x * 0.22,
          y: this.pos.y + this.vel.y * 0.22,
          z: this.pos.z + this.vel.z * 0.22,
        },
        color: 0xd95d24,
        hit: true,
      });
    }

    return {
      position: { ...this.pos },
      velocity: { ...this.vel },
      speed,
      state: this.state,
      stateLabel: STATE_LABELS[this.state],
      grounded: this.grounded,
      yaw: this.yaw,
      facingYaw: this.facingYaw,
      pitch: this.pitch,
      roll: this.roll,
      squashY: this.squashY,
      squashXZ: this.squashXZ,
      weightShiftX: this.weightShiftX,
      weightShiftZ: this.weightShiftZ,
      jumpChain: this.jumpChain,
      holdCharge: this.holdCharge,
      coyoteTimer: Math.max(this.coyoteTimer, this.railCoyoteTimer),
      wallNormal: this.wallNormal ? { ...this.wallNormal } : null,
      swingActive: this.swingActive,
      swingCycles: this.swingCycles,
      swingStalled: this.swingStalled,
      swingAnchor: (() => {
        const a = this.getNearestSwingAnchor();
        return a ? { x: a.x, y: a.y, z: a.z } : null;
      })(),
      railActive: this.railActive,
      facingLocked: this.facingLocked,
      analogMag: this.analogMag,
      rayLines: this.rayLines,
      branches: this.branches,
      targetPos: this.layout.targetOrb ? { ...this.layout.targetOrb } : null,
      activeLiftPos: physics.liftPos ? { ...physics.liftPos } : null,
      activeLiftVelY: this.onLift ? this.onLiftVelY : physics.liftVelocityY,
      extraLiftPositions: physics.extraLiftStates.map((s) => ({
        id: s.def.id,
        pos: { ...s.pos },
        velY: s.velY,
      })),
      reachedGoal: Boolean(this.layout.goalX && this.pos.x >= this.layout.goalX),
      touchedFloor: this.touchedFloorPit,
      demoPhase: this.demoPhase,
      physicsBackend: 'rapier3d',
      frameEvent: this.frameEvent,
    };
  }

  private stepTurnInPlaceDemo(dt: number): void {
    this.demoTime += dt;
    const period = 2.6;
    const cycle = this.demoTime % (period * 4);
    const stepIndex = Math.floor(cycle / period);
    const localT = (cycle % period) / period;

    const targetYaw = (stepIndex + 1) * (Math.PI / 2);
    const prevTarget = stepIndex * (Math.PI / 2);

    this.pos.x = 0;
    this.pos.z = 0;
    this.pos.y = this.layout.floorY + HALF_SIZE * this.squashY;
    this.grounded = true;
    this.vel.x = 0;
    this.vel.y = 0;
    this.vel.z = 0;

    if (localT < 0.22) {
      const p = localT / 0.22;
      const ease = Math.sin(p * Math.PI * 0.5);
      this.turnAnticipate = ease;
      this.weightShiftX = -ease * 0.22;
      this.roll = ease * 0.18;
      this.slideHeightFactor = 1 - ease * 0.08;
      this.demoPhase = 'Anticipazione del peso';
      this.state = 'turn_in_place';
    } else if (localT < 0.65) {
      const p = (localT - 0.22) / 0.43;
      const smooth = p * p * (3 - 2 * p);
      this.facingYaw = prevTarget + (targetYaw - prevTarget) * smooth;
      this.yaw = this.facingYaw;
      this.weightShiftX = lerp(-0.22, 0.2, smooth);
      this.roll = lerp(0.18, -0.15, smooth);
      this.slideHeightFactor = 0.94 + Math.sin(p * Math.PI) * 0.08;
      this.demoPhase = 'Rotazione e trasferimento carico';
      this.state = 'turn_in_place';
    } else {
      const p = (localT - 0.65) / 0.35;
      const settle = Math.exp(-p * 6) * Math.cos(p * Math.PI * 2);
      this.facingYaw = targetYaw;
      this.yaw = targetYaw;
      this.weightShiftX = 0.1 * settle;
      this.roll = -0.09 * settle;
      this.slideHeightFactor = 1;
      this.demoPhase = 'Assestamento';
      this.state = 'idle';
    }
    this.pitch = damp(this.pitch, 0.05 * this.turnAnticipate, 8, dt);
    this.turnAnticipate *= 0.92;
  }

  private stepCarveTrack(
    dt: number,
    input: InputState,
    params: PhysicsParams,
    autoDemo: boolean
  ): void {
    const track = this.layout.curveTrack;
    if (!track) return;

    this.demoTime += dt;
    const pts = track.points;
    const maxSeg = pts.length - 1;

    if (autoDemo) {
      this.carveProgress += dt * 0.2;
      if (this.carveProgress >= 1) this.carveProgress = 0;
    } else {
      const dir = Math.abs(input.moveX) > 0.1 ? Math.sign(input.moveX) : 0;
      this.carveProgress = clamp(this.carveProgress + dir * dt * 0.22, 0.01, 0.99);
    }

    const fIdx = this.carveProgress * maxSeg;
    const idx0 = Math.min(maxSeg - 1, Math.floor(fIdx));
    const frac = fIdx - idx0;
    const p0 = pts[idx0];
    const p1 = pts[idx0 + 1];
    const p2 = pts[Math.min(maxSeg, idx0 + 2)];

    const px = lerp(p0.x, p1.x, frac);
    const pz = lerp(p0.z, p1.z, frac);
    const tx = p1.x - p0.x;
    const tz = p1.z - p0.z;
    const t2x = p2.x - p1.x;
    const t2z = p2.z - p1.z;

    const targetYaw = Math.atan2(tx, tz);
    const curvature = normalizeAngle(Math.atan2(t2x, t2z) - targetYaw);

    this.pos.x = px;
    this.pos.y = 0.12 + HALF_SIZE;
    this.pos.z = pz;

    const spd = params.moveSpeed * (autoDemo ? 0.9 : Math.abs(input.moveX) * 0.9);
    const tLen = Math.hypot(tx, tz) || 1;
    this.vel.x = (tx / tLen) * spd;
    this.vel.y = 0;
    this.vel.z = (tz / tLen) * spd;
    this.grounded = true;

    this.yaw = dampAngle(this.yaw, targetYaw, 14, dt);
    this.facingYaw = this.yaw;

    const targetRoll = clamp(curvature * 5.8, -0.58, 0.58);
    this.roll = damp(this.roll, targetRoll, 10, dt);
    this.pitch = damp(this.pitch, -0.05 * Math.abs(targetRoll), 10, dt);
    this.weightShiftX = damp(this.weightShiftX, targetRoll * 0.32, 10, dt);
    this.state = Math.abs(targetRoll) > 0.12 ? 'carve' : 'run';
    this.demoPhase =
      Math.abs(targetRoll) > 0.14
        ? targetRoll > 0
          ? 'Piega interna destra'
          : 'Piega interna sinistra'
        : 'Rientro in asse';
  }

  private stepGeneralPhysics(
    dt: number,
    physics: RapierPhysicsWorld,
    params: PhysicsParams,
    input: InputState,
    autoDemo: boolean,
    collectVectors: boolean
  ): void {
    if (this.coyoteTimer > 0) this.coyoteTimer -= dt;
    if (this.railCoyoteTimer > 0) this.railCoyoteTimer -= dt;
    if (this.landChainWindow > 0) this.landChainWindow -= dt;
    if (this.quickTurnWindow > 0) this.quickTurnWindow -= dt;
    if (this.quickTurnTimer > 0) this.quickTurnTimer -= dt;
    if (this.wallKickLock > 0) this.wallKickLock -= dt;
    if (this.swingCooldown > 0) this.swingCooldown -= dt;

    // 1. Active Vault parabola
    if (this.vaultTimer > 0) {
      this.vaultTimer -= dt;
      const t = 1 - Math.max(0, this.vaultTimer) / 0.34;
      this.pos.x = lerp(this.vaultStart.x, this.vaultEnd.x, t);
      this.pos.z = lerp(this.vaultStart.z, this.vaultEnd.z, t);
      this.pos.y = lerp(this.vaultStart.y, this.vaultEnd.y, t) + Math.sin(t * Math.PI) * 1.15;
      this.pitch = Math.sin(t * Math.PI) * 0.65;
      this.roll = Math.sin(t * Math.PI * 2) * 0.16;
      this.state = 'vault';
      this.grounded = false;
      this.slideHeightFactor = 0.85;
      if (this.vaultTimer <= 0) {
        this.vel.y = -0.8;
        this.pitch = 0;
        this.roll = 0;
        this.slideHeightFactor = 1;
        this.emitDust(this.pos.x, this.pos.y - HALF_SIZE + 0.06, this.pos.z, 3, 0.24);
      }
      return;
    }

    // 2. Active Pendulum Swing
    if (this.swingActive && this.activeSwingAnchor) {
      const a = this.activeSwingAnchor;
      const L = a.ropeLength;
      const prevAngVel = this.swingAngularVel;
      this.swingAngularVel += (-(params.gravity * 0.9) / L) * Math.sin(this.swingAngle) * dt;
      if (Math.abs(input.moveX) > 0.1) this.swingAngularVel += input.moveX * 1.5 * dt;
      const dAngle = this.swingAngularVel * dt;
      this.swingAngle += dAngle;
      this.swingAccumAngle += Math.abs(dAngle);
      if (
        prevAngVel !== 0 &&
        this.swingAngularVel !== 0 &&
        Math.sign(prevAngVel) !== Math.sign(this.swingAngularVel)
      ) {
        this.swingReversals += 1;
      }
      this.swingCycles = Math.max(
        Math.floor(this.swingReversals / 2),
        Math.floor(this.swingAccumAngle / (Math.PI * 2))
      );
      this.swingStalled = this.swingCycles >= 2;

      this.pos.x = a.x + Math.sin(this.swingAngle) * L;
      this.pos.y = Math.max(this.layout.floorY + HALF_SIZE, a.y - Math.cos(this.swingAngle) * L);
      this.pos.z = a.z;

      const vx = this.swingAngularVel * L * Math.cos(this.swingAngle);
      const vy = this.swingAngularVel * L * Math.sin(this.swingAngle);
      this.vel.x = vx;
      this.vel.y = vy;
      this.vel.z = 0;

      this.pitch = clamp(-this.swingAngle * 0.55, -0.7, 0.7);
      this.roll = damp(this.roll, 0, 12, dt);
      this.yaw = Math.PI / 2;
      this.facingYaw = this.yaw;
      this.state = 'swing';
      this.grounded = false;

      if (collectVectors) {
        this.rayLines.push({
          from: { x: a.x, y: a.y, z: a.z },
          to: { x: this.pos.x, y: this.pos.y, z: this.pos.z },
          color: 0x14171c,
          hit: true,
        });
      }

      if (
        input.jumpPressed ||
        (autoDemo &&
          (this.mechanicId === 'swing_release' || this.mechanicId === 'generated_course') &&
          this.swingAngle > 0.4)
      ) {
        this.swingActive = false;
        this.activeSwingAnchor = null;
        this.swingCooldown = 0.55;
        this.swingReversals = 0;
        this.swingAccumAngle = 0;
        this.swingCycles = 0;
        this.swingStalled = false;
        this.vel.x = Math.max(vx * 1.18, 7.6);
        this.vel.y = Math.max(vy * 1.25 + 3.6, 6.8);
        this.state = 'jump';
        this.triggerEvent('Rilascio tangente da pendolo', 'jump');
        this.emitDust(this.pos.x, this.pos.y, this.pos.z, 4, 0.24, vx * 0.2, 0.7, 0);
      }
      return;
    }

    // 3. Check Pendulum Swing attach (all anchors in course)
    const allSwings = this.getAllSwingAnchors();
    if (allSwings.length > 0 && this.swingCooldown <= 0 && !this.grounded) {
      for (const a of allSwings) {
        const dist = Math.hypot(this.pos.x - a.x, this.pos.y - a.y);
        const wantAttach =
          input.swingPressed ||
          input.swingHeld ||
          (autoDemo && Math.abs(this.pos.x - a.x) < 3.6 && this.pos.y < a.y - 0.8 && this.vel.x > 1.0);
        if (wantAttach && dist < a.ropeLength + 1.85) {
          this.swingActive = true;
          this.activeSwingAnchor = a;
          this.swingAngle = Math.atan2(this.pos.x - a.x, a.y - this.pos.y);
          const tanSpd = this.vel.x * Math.cos(this.swingAngle) + this.vel.y * Math.sin(this.swingAngle);
          this.swingAngularVel = clamp(tanSpd / a.ropeLength, 1.55, 3.2);
          this.swingReversals = 0;
          this.swingAccumAngle = 0;
          this.swingCycles = 0;
          this.swingStalled = false;
          this.triggerEvent('Aggancio pendolo', 'swing');
          this.emitDust(this.pos.x, this.pos.y, this.pos.z, 3, 0.2);
          return;
        }
      }
    }

    // 4. Horizontal Movement & Quick Turns
    const halfH = HALF_SIZE * this.slideHeightFactor;
    const rawLen = Math.hypot(input.moveX, input.moveZ);
    const inDirX = rawLen > 0.01 ? input.moveX / rawLen : 0;
    const inDirZ = rawLen > 0.01 ? input.moveZ / rawLen : 0;
    const mag = clamp(input.analogMag, 0, 1);
    const curvedMag =
      mag < 0.55
        ? (mag / 0.55) * params.analogWalkRatio
        : params.analogWalkRatio + ((mag - 0.55) / 0.45) * (1 - params.analogWalkRatio);

    const maxSpeed =
      params.moveSpeed *
      (this.slideTimer > 0 ? 1.22 : this.rollTimer > 0 ? 1.08 : curvedMag);
    const desiredVx = inDirX * maxSpeed;
    const desiredVz = inDirZ * maxSpeed;

    if (this.wallKickLock <= 0) {
      if (this.grounded) {
        if (this.slideTimer > 0) {
          this.slideTimer -= dt;
          this.slideHeightFactor = 0.46;
          this.vel.x = damp(this.vel.x, desiredVx * 1.18, 2.5, dt);
          this.vel.z = damp(this.vel.z, desiredVz * 1.18, 2.5, dt);
        } else if (this.rollTimer > 0) {
          this.rollTimer -= dt;
          this.rollAngle += dt * Math.PI * 4.5;
          this.slideHeightFactor = 0.72;
          this.vel.x = damp(this.vel.x, desiredVx * 1.04, 5, dt);
          this.vel.z = damp(this.vel.z, desiredVz * 1.04, 5, dt);
        } else {
          const underLowCeil =
            physics.getOverhangCeilingAt(
              this.pos.x,
              this.pos.z,
              this.pos.y - HALF_SIZE * this.slideHeightFactor
            ) !== null;
          this.slideHeightFactor = underLowCeil ? 0.46 : 1;
          const hSpd = Math.hypot(this.vel.x, this.vel.z);
          const dot =
            hSpd > 2.4 && rawLen > 0.2
              ? (this.vel.x * inDirX + this.vel.z * inDirZ) / hSpd
              : 1;
          if (dot < -0.48 && hSpd > 3.0) {
            this.quickTurnWindow = 0.28;
            this.quickTurnTimer = 0.22;
            this.vel.x = damp(this.vel.x, desiredVx, 22, dt);
            this.vel.z = damp(this.vel.z, desiredVz, 22, dt);
            this.triggerEvent('Quick turn!', 'turn');
            this.emitDust(this.pos.x, this.pos.y - HALF_SIZE + 0.06, this.pos.z, 3, 0.26, -this.vel.x * 0.2, 0.55, 0);
          } else {
            const accel = rawLen > 0.05 ? 11.5 : 11.0;
            this.vel.x = damp(this.vel.x, desiredVx, accel, dt);
            this.vel.z = damp(this.vel.z, desiredVz, accel, dt);
          }
        }
      } else {
        // Air Steering preserving forward speed magnitude
        const entrySpeed = Math.hypot(this.vel.x, this.vel.z);
        if (rawLen > 0.05) {
          const steer = 4.5 * params.airSteering;
          this.vel.x = damp(this.vel.x, desiredVx, steer, dt);
          this.vel.z = damp(this.vel.z, desiredVz, steer, dt);
          const newSpeed = Math.hypot(this.vel.x, this.vel.z);
          if (entrySpeed > 2.5 && newSpeed < entrySpeed * 0.96 && !this.diveActive) {
            const boost = (entrySpeed * 0.98) / Math.max(0.01, newSpeed);
            this.vel.x *= boost;
            this.vel.z *= boost;
          }
        }
      }
    }

    // 5. Slide / Dive inputs
    if (input.slidePressed) {
      if (this.grounded && Math.hypot(this.vel.x, this.vel.z) > 2.0) {
        this.slideTimer = 0.72;
        this.slideHeightFactor = 0.46;
        this.squashY = 0.48;
        this.triggerEvent('Slide', 'slide');
        this.emitDust(this.pos.x, this.pos.y - HALF_SIZE + 0.06, this.pos.z, 3, 0.24);
      } else if (!this.grounded && !this.diveActive) {
        this.diveActive = true;
        this.vel.x += Math.sin(this.yaw) * 3.6;
        this.vel.z += Math.cos(this.yaw) * 3.6;
        this.vel.y = Math.max(this.vel.y, 1.4);
        this.triggerEvent('Dive aereo', 'dive');
        this.emitDust(this.pos.x, this.pos.y, this.pos.z, 3, 0.22);
      }
    }

    // 6. Lateral wall check (analytic AABB proximity — engages automatically over open chasm with no floor blocks/belts!)
    this.wallNormal = null;
    let wallFaceZ: number | null = null;
    const underCheck = physics.findSupportingSurface(
      this.pos.x,
      this.pos.z,
      this.pos.y - HALF_SIZE * this.slideHeightFactor
    );
    const overOpenChasm = underCheck.tag === 'floor';
    if (!this.grounded || overOpenChasm) {
      for (const box of physics.getSolidObstacles()) {
        if (box.kind !== 'wall') continue;
        const inY =
          this.pos.y + HALF_SIZE > box.y - box.h * 0.5 &&
          this.pos.y - HALF_SIZE < box.y + box.h * 0.5;
        if (!inY) continue;
        const zPad = overOpenChasm ? 1.05 : 0.52;
        const inZ =
          this.pos.z + HALF_SIZE > box.z - box.d * 0.5 - zPad &&
          this.pos.z - HALF_SIZE < box.z + box.d * 0.5 + zPad;
        const inX =
          this.pos.x + HALF_SIZE > box.x - box.w * 0.5 - 0.35 &&
          this.pos.x - HALF_SIZE < box.x + box.w * 0.5 + 0.35;
        if (inX && inZ) {
          if (Math.abs(this.pos.x - box.x) > box.w * 0.5) {
            this.wallNormal = { x: Math.sign(this.pos.x - box.x), y: 0, z: 0 };
          } else {
            const signZ = Math.sign(this.pos.z - box.z) || 1;
            this.wallNormal = { x: 0, y: 0, z: signZ };
            wallFaceZ = box.z + signZ * (box.d * 0.5 + HALF_SIZE + 0.04);
          }
          break;
        }
      }
    }

    // 7. Jump / Pivot / Slide Jump / Chaining / Wall Kick / Lift / Rail Coyote
    const canCoyoteJump = this.grounded || this.coyoteTimer > 0 || this.railCoyoteTimer > 0;
    if (input.jumpPressed) {
      if (!this.grounded && this.wallNormal && Math.abs(this.wallNormal.x) > 0.5) {
        this.vel.x = this.wallNormal.x * 8.6;
        this.vel.y = 11.4;
        this.wallKickLock = 0.22;
        this.wallRunTimer = 0;
        this.squashY = 1.24;
        this.squashXZ = 0.84;
        this.state = 'wall_kick';
        this.triggerEvent('Wall kick!', 'wallkick');
        this.emitDust(this.pos.x - this.wallNormal.x * 0.45, this.pos.y, this.pos.z, 4, 0.26, this.wallNormal.x * 1.4, 0.7, 0);
      } else if (!this.grounded && this.wallNormal && Math.abs(this.wallNormal.z) > 0.5) {
        this.vel.z = this.wallNormal.z * 5.0;
        this.vel.y = 9.4;
        this.vel.x = Math.max(this.vel.x, 8.8);
        this.wallRunTimer = 0;
        this.state = 'wall_kick';
        this.triggerEvent('Stacco da wall run', 'wallkick');
        this.emitDust(this.pos.x, this.pos.y, this.pos.z - 0.35, 3, 0.24);
      } else if (canCoyoteJump) {
        const wasRailCoyote = !this.grounded && this.railCoyoteTimer > 0;
        let jumpVy = 9.9 * (0.94 + params.holdJumpBoost * 0.14);

        if (this.slideTimer > 0) {
          this.slideTimer = 0;
          this.slideHeightFactor = 1;
          this.vel.x *= 1.32;
          this.vel.z *= 1.32;
          jumpVy = 9.5;
          this.state = 'slide_jump';
          this.triggerEvent('Slide jump!', 'jump');
        } else if (this.quickTurnWindow > 0) {
          this.quickTurnWindow = 0;
          jumpVy = 12.2;
          this.state = 'pivot_jump';
          this.triggerEvent('Pivot jump!', 'jump');
        } else if (this.landChainWindow > 0 && this.jumpChain > 0 && this.jumpChain < 3) {
          this.jumpChain += 1;
          const mult = this.jumpChain === 2 ? 1.18 : 1.38;
          jumpVy = 9.4 * mult;
          this.state = 'jump';
          this.triggerEvent(`Jump chain ×${this.jumpChain}`, 'jump');
        } else {
          this.jumpChain = 1;
          if (wasRailCoyote) {
            this.vel.x = Math.max(this.vel.x, 9.8);
            jumpVy = 9.8;
            this.triggerEvent('Rail transfer (coyote!)', 'jump');
          } else {
            this.triggerEvent('Salto', 'jump');
          }
          this.state = 'jump';
        }

        if (this.onLift && this.onLiftVelY > 0.2) {
          jumpVy += this.onLiftVelY * 0.92;
          this.triggerEvent(`Lift momentum (+${this.onLiftVelY.toFixed(1)} m/s)`, 'jump');
        }

        this.vel.y = jumpVy;
        this.grounded = false;
        this.coyoteTimer = 0;
        this.railCoyoteTimer = 0;
        this.landChainWindow = 0;
        this.holdCharge = 1;
        this.jumpReleasedCut = false;
        this.squashY = 1.26;
        this.squashXZ = 0.82;
        this.emitDust(this.pos.x, this.pos.y - HALF_SIZE + 0.06, this.pos.z, 4, 0.24, -this.vel.x * 0.1, 0.5, 0);
      }
    }

    // Hold-for-height early release cut
    if (!input.jumpHeld && this.jumpHeldPrev && this.vel.y > 2.2 && !this.jumpReleasedCut) {
      this.vel.y *= 0.48;
      this.jumpReleasedCut = true;
      this.triggerEvent('Short hop (rilascio anticipato)');
    }
    this.jumpHeldPrev = input.jumpHeld;

    // 8. Gravity or Wall Run / Wall Walk (mandatory when wall exists with no floor block or belt underneath!)
    const isWallRunning =
      !this.grounded &&
      this.wallNormal !== null &&
      Math.abs(this.wallNormal.z) > 0.5 &&
      (overOpenChasm || Math.hypot(this.vel.x, this.vel.z) > 3.6) &&
      this.wallRunTimer < 2.8;

    if (isWallRunning) {
      this.wallRunTimer += dt;
      if (wallFaceZ !== null) {
        this.pos.z = damp(this.pos.z, wallFaceZ, 16, dt);
      }
      if (overOpenChasm) {
        // Zero drop when walking horizontally across an open-chasm wall!
        this.vel.y = Math.max(this.vel.y, 0.0);
        this.vel.x = Math.max(this.vel.x, 6.8);
      } else {
        this.vel.y -= params.gravity * 0.14 * dt;
        this.vel.y = Math.max(this.vel.y, -0.35);
      }
      this.state = 'wall_run';
    } else {
      if (this.grounded) this.wallRunTimer = 0;
      const gScale =
        this.vel.y > 0 && input.jumpHeld
          ? 0.84 - params.holdJumpBoost * 0.12
          : this.vel.y < 0
            ? 1.12
            : 1.0;
      this.vel.y -= params.gravity * gScale * dt;
    }

    // 9. Vault detection for low obstacles (exact AABB check, zero missed rays!)
    const moveSpd = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && moveSpd > 3.0 && this.slideTimer <= 0) {
      const fDirX = this.vel.x / moveSpd;
      const fDirZ = this.vel.z / moveSpd;
      const probeX = this.pos.x + fDirX * (HALF_SIZE + 0.6);
      const probeZ = this.pos.z + fDirZ * (HALF_SIZE + 0.6);
      for (const box of physics.getSolidObstacles()) {
        if (box.kind !== 'pillar') continue;
        const topY = box.y + box.h * 0.5;
        const footY = this.pos.y - HALF_SIZE;
        const obstacleHeight = topY - footY;
        if (obstacleHeight > 0.35 && obstacleHeight <= 1.38) {
          if (
            probeX > box.x - box.w * 0.5 &&
            probeX < box.x + box.w * 0.5 &&
            probeZ > box.z - box.d * 0.5 &&
            probeZ < box.z + box.d * 0.5
          ) {
            this.vaultTimer = 0.34;
            this.vaultStart = { ...this.pos };
            this.vaultEnd = {
              x: this.pos.x + fDirX * (box.w + 1.5),
              y: this.pos.y,
              z: this.pos.z + fDirZ * (box.d + 1.5),
            };
            this.triggerEvent('Vaulting!', 'vault');
            this.emitDust(this.pos.x, footY + 0.06, this.pos.z, 3, 0.22);
            return;
          }
        }
      }
    }

    // 10. Integrate position X/Z and resolve solid wall/pillar horizontal constraints
    const newHalfH = HALF_SIZE * this.slideHeightFactor;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    const footBeforeY = this.pos.y - newHalfH;
    const headBeforeY = this.pos.y + newHalfH;

    for (const box of physics.getSolidObstacles()) {
      if (box.isGhost) continue;
      if (box.kind !== 'wall' && box.kind !== 'pillar' && box.kind !== 'overhang') continue;
      const boxBottom = box.y - box.h * 0.5;
      const boxTop = box.y + box.h * 0.5;
      // Only block horizontally if vertically overlapping!
      if (headBeforeY <= boxBottom + 0.05 || footBeforeY >= boxTop - 0.12) continue;

      const ox = (box.w * 0.5 + HALF_SIZE) - Math.abs(this.pos.x - box.x);
      const oz = (box.d * 0.5 + HALF_SIZE) - Math.abs(this.pos.z - box.z);
      if (ox > 0 && oz > 0) {
        if (ox < oz) {
          this.pos.x += this.pos.x < box.x ? -ox : ox;
          this.vel.x = 0;
        } else {
          this.pos.z += this.pos.z < box.z ? -oz : oz;
          this.vel.z = 0;
        }
      }
    }

    // 11. Integrate vertical Y & HARD clamp against exact supporting surface (ZERO sinking!)
    this.pos.y += this.vel.y * dt;

    // Overhang ceiling clamp
    const ceilY = physics.getOverhangCeilingAt(this.pos.x, this.pos.z, this.pos.y - newHalfH);
    if (ceilY !== null && this.pos.y + newHalfH > ceilY) {
      this.pos.y = ceilY - newHalfH;
      if (this.vel.y > 0) this.vel.y = 0;
    }

    const support = physics.findSupportingSurface(
      this.pos.x,
      this.pos.z,
      this.pos.y - newHalfH
    );
    const minCenterY = support.y + newHalfH;
    const prevWasGrounded = this.grounded;
    this.wasGrounded = prevWasGrounded;

    // Detect leaving a ramp crest -> tangent launch preserving speed!
    const wasOnRamp = this.lastRampNormal !== null;
    if (
      prevWasGrounded &&
      wasOnRamp &&
      !support.tag.startsWith('ramp:') &&
      this.vel.x > 2.4 &&
      this.lastRampNormal
    ) {
      const n = this.lastRampNormal;
      const spd = Math.hypot(this.vel.x, this.vel.y);
      const dot = this.vel.x * n.x + this.vel.y * n.y;
      const tx = this.vel.x - dot * n.x;
      const ty = this.vel.y - dot * n.y;
      const tLen = Math.hypot(tx, ty) || 1;
      const launchBoost = this.mechanicId === 'ramp_launch' ? 1.2 : 1.1;
      this.vel.x = (tx / tLen) * spd * launchBoost;
      this.vel.y = Math.max((ty / tLen) * spd * launchBoost, 6.4);
      this.grounded = false;
      this.lastRampNormal = null;
      this.triggerEvent('Ramp launch tangenziale', 'jump');
      this.emitDust(this.pos.x, this.pos.y - HALF_SIZE, this.pos.z, 4, 0.28, -1.6, 1.1, 0);
    } else if (this.pos.y <= minCenterY + (prevWasGrounded && this.vel.y <= 0.4 ? 0.34 : 0.02) && this.vel.y <= 0.8) {
      // Strictly sit flush ON top of support surface
      this.pos.y = minCenterY;
      this.vel.y = 0;
      this.grounded = true;
      this.onLift = support.tag.startsWith('lift:');
      this.onLiftVelY = support.liftVelY ?? 0;
      this.railActive = support.tag.startsWith('rail:');
      this.touchedFloorPit =
        support.tag === 'floor' &&
        this.mechanicId === 'generated_course' &&
        this.pos.x > this.layout.spawn.x + 1.2 &&
        (!this.layout.goalX || this.pos.x < this.layout.goalX);
      if (support.beltSpeed && support.beltSpeed > 0.1) {
        this.vel.x = Math.max(this.vel.x, desiredVx + support.beltSpeed * 0.65);
        this.triggerEvent('Nastro trasportatore +boost');
      }
      if (this.railActive) {
        this.railCoyoteTimer = params.railCoyoteTime;
      }
      this.coyoteTimer = 0.14;
      this.lastRampNormal = support.tag.startsWith('ramp:') ? { ...support.normal } : null;

      if (!prevWasGrounded) {
        this.landChainWindow = 0.34;
        this.squashY = 0.74;
        this.squashXZ = 1.18;
        this.jumpReleasedCut = false;
        this.emitDust(this.pos.x, support.y + 0.05, this.pos.z, 4, 0.25, 0, 0.45, 0);
        const underLowLanding =
          physics.getOverhangCeilingAt(
            this.pos.x,
            this.pos.z,
            support.y
          ) !== null;
        if (input.slideHeld && underLowLanding) {
          this.diveActive = false;
          this.slideTimer = 0.85;
          this.slideHeightFactor = 0.46;
          this.state = 'slide';
          this.triggerEvent('Landing slide sotto trave', 'slide');
        } else if (this.diveActive) {
          this.diveActive = false;
          this.rollTimer = 0.45;
          this.rollAngle = 0;
          this.state = 'roll';
          this.triggerEvent('Capriola di atterraggio', 'roll');
        } else if (input.slideHeld) {
          this.slideTimer = 0.85;
          this.slideHeightFactor = 0.46;
          this.state = 'slide';
          this.triggerEvent('Landing slide attivo', 'slide');
        } else {
          this.frameEvent = 'land';
        }
      }
    } else {
      this.grounded = false;
      this.onLift = false;
      this.onLiftVelY = 0;
      this.railActive = false;
      if (this.landChainWindow <= 0 && this.coyoteTimer <= 0 && this.vel.y < -1) {
        this.jumpChain = 0;
      }
    }

    // Absolute floor safety net — physically impossible to ever sink beneath floorY!
    const hardFloorCenter = this.layout.floorY + newHalfH;
    if (this.pos.y < hardFloorCenter) {
      this.pos.y = hardFloorCenter;
      if (this.vel.y < 0) this.vel.y = 0;
      this.grounded = true;
    }

    // 12. Visual raycast vectors & dual-ray slope alignment
    let targetSlopePitch = 0;
    if (this.layout.slopeCurve || this.layout.ramps.length > 0) {
      const fwdX = Math.sin(this.yaw);
      const fwdZ = Math.cos(this.yaw);
      const sampleD = 0.65;
      const frontS = physics.findSupportingSurface(
        this.pos.x + fwdX * sampleD,
        this.pos.z + fwdZ * sampleD,
        this.pos.y + 1.5
      );
      const backS = physics.findSupportingSurface(
        this.pos.x - fwdX * sampleD,
        this.pos.z - fwdZ * sampleD,
        this.pos.y + 1.5
      );
      targetSlopePitch = -Math.atan2(frontS.y - backS.y, sampleD * 2);

      if (collectVectors) {
        this.rayLines.push(
          {
            from: { x: this.pos.x + fwdX * sampleD, y: this.pos.y + 0.7, z: this.pos.z + fwdZ * sampleD },
            to: { x: this.pos.x + fwdX * sampleD, y: frontS.y, z: this.pos.z + fwdZ * sampleD },
            color: 0x2563eb,
            hit: true,
          },
          {
            from: { x: this.pos.x - fwdX * sampleD, y: this.pos.y + 0.7, z: this.pos.z - fwdZ * sampleD },
            to: { x: this.pos.x - fwdX * sampleD, y: backS.y, z: this.pos.z - fwdZ * sampleD },
            color: 0x2563eb,
            hit: true,
          }
        );
      }
    } else if (collectVectors) {
      this.rayLines.push({
        from: { x: this.pos.x, y: this.pos.y, z: this.pos.z },
        to: { x: this.pos.x, y: support.y, z: this.pos.z },
        color: this.grounded ? 0x1e8e5a : 0x8b95a5,
        hit: this.grounded,
      });
    }

    // 13. Orientation (yaw, facingYaw, pitch, roll)
    const hSpeedFinal = Math.hypot(this.vel.x, this.vel.z);
    if (hSpeedFinal > 0.35) {
      this.yaw = dampAngle(this.yaw, Math.atan2(this.vel.x, this.vel.z), 12, dt);
    }

    if (this.facingLocked && this.layout.targetOrb) {
      const tx = this.layout.targetOrb.x - this.pos.x;
      const tz = this.layout.targetOrb.z - this.pos.z;
      this.facingYaw = dampAngle(this.facingYaw, Math.atan2(tx, tz), 14, dt);
      if (collectVectors) {
        this.rayLines.push({
          from: { x: this.pos.x, y: this.pos.y + 0.25, z: this.pos.z },
          to: {
            x: this.layout.targetOrb.x,
            y: this.layout.targetOrb.y,
            z: this.layout.targetOrb.z,
          },
          color: 0xd95d24,
          hit: true,
        });
      }
    } else {
      this.facingYaw = this.yaw;
    }

    const yawDelta = normalizeAngle(this.yaw - this.prevYaw);
    const carveRoll = clamp(-yawDelta * 1.4, -0.38, 0.38);

    if (this.rollTimer > 0) {
      this.pitch = this.rollAngle;
      this.roll = damp(this.roll, 0, 10, dt);
    } else if (this.diveActive) {
      this.pitch = damp(this.pitch, 0.65, 12, dt);
      this.roll = damp(this.roll, 0, 10, dt);
    } else if (isWallRunning && this.wallNormal) {
      this.roll = damp(this.roll, -this.wallNormal.z * 0.42, 12, dt);
      this.pitch = damp(this.pitch, 0.14, 10, dt);
    } else if (this.slideTimer > 0) {
      this.pitch = damp(this.pitch, -0.2, 14, dt);
      this.roll = damp(this.roll, 0, 12, dt);
    } else if (this.grounded) {
      this.pitch = damp(this.pitch, targetSlopePitch + (hSpeedFinal / params.moveSpeed) * 0.06, 12, dt);
      this.roll = damp(this.roll, carveRoll, 10, dt);
    } else {
      this.pitch = damp(this.pitch, clamp(this.vel.y * -0.024, -0.35, 0.4), 8, dt);
      this.roll = damp(this.roll, carveRoll * 0.6, 8, dt);
    }

    this.weightShiftX = damp(this.weightShiftX, this.roll * 0.16, 10, dt);
    this.weightShiftZ = damp(this.weightShiftZ, this.pitch * 0.05, 10, dt);

    // 14. Semantic state label
    if (this.rollTimer > 0) this.state = 'roll';
    else if (this.diveActive) this.state = 'dive';
    else if (isWallRunning) this.state = 'wall_run';
    else if (this.railActive) this.state = 'rail_grind';
    else if (this.slideTimer > 0) this.state = 'slide';
    else if (this.quickTurnTimer > 0) this.state = 'quick_turn';
    else if (!this.grounded) {
      if (this.state !== 'wall_kick' && this.state !== 'pivot_jump' && this.state !== 'slide_jump') {
        this.state = 'jump';
      }
    } else if (hSpeedFinal > 5.0) this.state = 'run';
    else if (hSpeedFinal > 0.35) this.state = 'walk';
    else this.state = 'idle';
  }

  private updateMotionMatchingBranches(input: InputState): void {
    const baseYaw =
      Math.abs(input.moveX) > 0.1 || Math.abs(input.moveZ) > 0.1
        ? Math.atan2(input.moveX, input.moveZ)
        : this.yaw;

    const curvatureOptions = [-0.55, -0.25, 0, 0.25, 0.55];
    const desiredCurvature = clamp(normalizeAngle(baseYaw - this.yaw) * 1.4, -0.55, 0.55);

    let bestIdx = 2;
    let bestCost = Infinity;
    for (let i = 0; i < 5; i++) {
      const cost = Math.abs(curvatureOptions[i] - desiredCurvature);
      if (cost < bestCost) {
        bestCost = cost;
        bestIdx = i;
      }
    }

    const stepLen = 0.55;
    for (let idx = 0; idx < 5; idx++) {
      const curv = curvatureOptions[idx];
      const pts: Vec3[] = [];
      let cx = this.pos.x;
      let cz = this.pos.z;
      let cyaw = this.yaw;
      for (let s = 1; s <= 7; s++) {
        cyaw += curv * 0.16;
        cx += Math.sin(cyaw) * stepLen;
        cz += Math.cos(cyaw) * stepLen;
        pts.push({ x: cx, y: Math.max(this.pos.y - 0.18, 0.22), z: cz });
      }
      this.branches.push({ points: pts, selected: idx === bestIdx });
    }
  }

  private once(key: string): boolean {
    if (this.demoFlags.has(key)) return false;
    this.demoFlags.add(key);
    return true;
  }

  private computeDemoInput(dt: number, physics: RapierPhysicsWorld): InputState {
    this.demoTime += dt;
    const t = this.demoTime;

    const base: InputState = {
      moveX: 0,
      moveZ: 0,
      analogMag: 1,
      jumpHeld: false,
      jumpPressed: false,
      slideHeld: false,
      slidePressed: false,
      swingHeld: false,
      swingPressed: false,
      lockFacing: false,
    };

    if (t > this.layout.demoLoopDuration) {
      this.reset();
      return base;
    }

    switch (this.mechanicId) {
      case 'turn_in_place':
      case 'carve_turn':
        return base;

      case 'motion_matching': {
        const wave = Math.sin(t * 1.4);
        base.moveZ = -1;
        base.moveX = wave * 0.85;
        base.analogMag = 0.82;
        this.demoPhase =
          wave > 0.28
            ? 'Ramo selezionato: curva destra'
            : wave < -0.28
              ? 'Ramo selezionato: curva sinistra'
              : 'Ramo selezionato: rettilineo';
        return base;
      }

      case 'slope_alignment': {
        base.moveX = t < 3.6 ? 1 : -1;
        base.analogMag = 0.82;
        this.demoPhase = 'Doppio raycast su profilo curvo';
        return base;
      }

      case 'independent_facing': {
        const angle = t * 1.15;
        const r = 3.2;
        const dx = Math.cos(angle) * r - this.pos.x;
        const dz = Math.sin(angle) * r - this.pos.z;
        const len = Math.hypot(dx, dz) || 1;
        base.moveX = dx / len;
        base.moveZ = dz / len;
        base.analogMag = 0.78;
        base.lockFacing = true;
        this.demoPhase = 'Strafe circolare con lock-on attivo';
        return base;
      }

      case 'analog_speed': {
        base.moveX = 1;
        if (t < 1.9) {
          base.analogMag = 0.92;
          this.demoPhase = 'Corsa piena (92% stick)';
        } else if (t < 5.0) {
          base.analogMag = 0.36;
          this.demoPhase = 'Camminata lenta al bordo (36% stick)';
        } else {
          base.moveX = 0;
          base.analogMag = 0;
          this.demoPhase = 'Stop preciso sul ciglio';
        }
        return base;
      }

      case 'quick_turns': {
        if (t < 1.35) {
          base.moveX = 1;
          this.demoPhase = 'Sprint verso destra';
        } else if (t < 2.7) {
          base.moveX = -1;
          this.demoPhase = 'Quick turn secco ←';
        } else if (t < 4.1) {
          base.moveX = 1;
          this.demoPhase = 'Quick turn secco →';
        } else {
          base.moveX = -1;
          this.demoPhase = 'Frenata in derapata';
        }
        return base;
      }

      case 'air_steering': {
        base.moveX = 1;
        if (t > 0.55 && this.once('air_j')) base.jumpPressed = true;
        if (t > 0.55 && t < 1.8) {
          base.jumpHeld = true;
          base.moveZ = 0.52;
          this.demoPhase = 'Correzione laterale in volo verso la piattaforma';
        } else if (t < 0.55) {
          this.demoPhase = 'Rincorsa allo stacco';
        } else {
          this.demoPhase = 'Atterraggio allineato';
        }
        return base;
      }

      case 'running_start': {
        base.moveX = 1;
        if (t > 0.9 && this.once('run_j')) base.jumpPressed = true;
        if (t > 0.9 && t < 2.0) {
          base.jumpHeld = true;
          this.demoPhase = 'Stacco con slancio completo';
        } else if (t < 0.9) {
          this.demoPhase = 'Accumulo velocità di rincorsa';
        } else {
          this.demoPhase = 'Superamento vuoto';
        }
        return base;
      }

      case 'pivot_jump': {
        if (t < 1.2) {
          base.moveX = 1;
          this.demoPhase = 'Corsa preparatoria';
        } else {
          base.moveX = -1;
          if (t > 1.32 && this.once('piv_j')) base.jumpPressed = true;
          if (t > 1.32 && t < 2.4) {
            base.jumpHeld = true;
            this.demoPhase = 'Pivot jump (+18% altezza)!';
          } else {
            this.demoPhase = 'Atterraggio sulla pedana alta';
          }
        }
        return base;
      }

      case 'jump_chaining': {
        base.moveX = 0.85;
        if (this.grounded && t > 0.3 && t < 4.2) {
          base.jumpPressed = true;
          base.jumpHeld = true;
          this.demoPhase = `Catena di salti ×${Math.min(3, this.jumpChain + 1)}`;
        } else if (!this.grounded && this.vel.y > 0) {
          base.jumpHeld = true;
        } else {
          this.demoPhase = 'Arrivo in quota';
        }
        return base;
      }

      case 'hold_for_height': {
        base.moveX = 0.78;
        if (this.pos.x > -3.9 && this.pos.x < -3.1 && this.once('hfh_short')) {
          base.jumpPressed = true;
        }
        if (this.pos.x > -3.9 && this.pos.x < -3.5) {
          base.jumpHeld = true;
          this.demoPhase = 'Short hop (rilascio rapido)';
        }
        if (this.pos.x > 0.25 && this.pos.x < 1.0 && this.once('hfh_long')) {
          base.jumpPressed = true;
        }
        if (this.pos.x > 0.25 && this.pos.x < 2.8) {
          base.jumpHeld = true;
          this.demoPhase = 'Full jump (Spazio tenuto premuto)';
        }
        return base;
      }

      case 'slide_jump': {
        base.moveX = 1;
        if (t > 0.65 && this.once('sj_slide')) {
          base.slidePressed = true;
          this.demoPhase = 'Scivolata di accelerazione';
        }
        if (t > 0.65 && t < 1.18) base.slideHeld = true;
        if (t > 1.2 && this.once('sj_jump')) {
          base.jumpPressed = true;
          this.demoPhase = 'Slide jump rasoterra!';
        }
        if (t > 1.2 && t < 2.1) base.jumpHeld = true;
        return base;
      }

      case 'dive_roll': {
        base.moveX = 1;
        if (t > 0.5 && this.once('dr_jump')) {
          base.jumpPressed = true;
          this.demoPhase = 'Stacco dalla pedana';
        }
        if (t > 0.88 && this.once('dr_dive')) {
          base.slidePressed = true;
          this.demoPhase = 'Dive aereo';
        }
        if (this.state === 'roll') {
          this.demoPhase = 'Capriola fluida → rientro in corsa';
        }
        return base;
      }

      case 'ramp_launch': {
        base.moveX = 1;
        this.demoPhase =
          this.pos.x < -0.6
            ? 'Salita e compressione su rampa'
            : this.grounded
              ? 'Atterraggio sulla pedana'
              : 'Lancio tangenziale dalla cresta';
        return base;
      }

      case 'landing_slide': {
        base.moveX = 1;
        if (this.pos.x > -4.8 && this.pos.x < 3.8) {
          base.slideHeld = true;
          this.demoPhase = this.grounded
            ? 'Landing slide sotto architrave'
            : 'Buffer scivolata in caduta';
        } else {
          this.demoPhase = 'Ripartenza libera';
        }
        return base;
      }

      case 'vaulting': {
        base.moveX = 1;
        this.demoPhase =
          this.state === 'vault'
            ? 'Vaulting senza perdita di velocità'
            : 'Avvicinamento in corsa all’ostacolo basso';
        return base;
      }

      case 'wall_kick': {
        if (t < 0.65) {
          base.moveX = -1;
          this.demoPhase = 'Corsa verso il muro sinistro';
        } else {
          if (t > 0.55 && this.once('wk_0')) base.jumpPressed = true;
          const hitLeft = this.wallNormal && this.wallNormal.x > 0.5;
          const hitRight = this.wallNormal && this.wallNormal.x < -0.5;
          if (hitLeft && this.pos.y < 5.8 && this.once(`wk_l_${Math.floor(this.pos.y)}`)) {
            base.jumpPressed = true;
            this.demoPhase = 'Wall kick → parete destra';
          } else if (hitRight && this.pos.y < 5.8 && this.once(`wk_r_${Math.floor(this.pos.y)}`)) {
            base.jumpPressed = true;
            this.demoPhase = 'Wall kick → parete sinistra';
          }
          base.moveX = this.vel.x >= 0 ? 1 : -1;
          if (this.pos.y > 5.8) base.moveX = 1;
        }
        return base;
      }

      case 'lift_momentum': {
        const liftUp = physics.liftVelocityY > 1.5 && (physics.liftPos?.y ?? 0) > 2.2;
        if (liftUp && this.grounded && this.once('lm_jump')) {
          base.jumpPressed = true;
          base.jumpHeld = true;
          base.moveX = 1;
          this.demoPhase = 'Stacco sincrono col lift in salita!';
        } else if (!this.grounded) {
          base.moveX = 1;
          base.jumpHeld = true;
          this.demoPhase = 'Quota extra da inerzia piattaforma';
        } else {
          this.demoPhase = 'Attesa picco di velocità del lift';
        }
        return base;
      }

      case 'swing_release': {
        base.moveX = 1;
        if (this.pos.x > -4.6 && this.once('sw_j')) {
          base.jumpPressed = true;
          this.demoPhase = 'Salto verso il punto di aggancio';
        }
        if (!this.grounded && this.pos.x > -3.6 && this.pos.x < 1.2) {
          base.swingHeld = true;
          this.demoPhase = 'Oscillazione pendolare';
        }
        if (this.swingActive && this.swingAngle > 0.42) {
          base.jumpPressed = true;
          this.demoPhase = 'Rilascio tangenziale al picco!';
        }
        return base;
      }

      case 'wall_run': {
        base.moveX = 1;
        if (this.pos.x > -5.5 && this.pos.x < -4.2 && this.once('wr_j')) {
          base.jumpPressed = true;
          base.moveZ = -0.8;
        }
        if (!this.grounded && this.pos.x > -4.6 && this.pos.x < 4.6) {
          base.moveZ = -0.25;
          this.demoPhase = 'Corsa orizzontale su parete verticale';
        }
        if (this.pos.x > 4.2 && this.wallNormal && this.once('wr_exit')) {
          base.jumpPressed = true;
          this.demoPhase = 'Stacco finale verso la piattaforma';
        }
        return base;
      }

      case 'rail_transfer': {
        base.moveX = 1;
        if (this.pos.x > -0.75 && this.pos.x < 0.35 && this.once('rt_jump')) {
          base.jumpPressed = true;
          this.demoPhase = 'Salto tardivo sull’estensione coyote!';
        } else if (this.pos.x < -1.2) {
          this.demoPhase = 'Grind su rail 1';
        } else if (this.pos.x > 1.5) {
          this.demoPhase = 'Atterraggio fluido su rail 2';
        }
        return base;
      }

      case 'chaining_moves': {
        base.moveX = 1;
        if (this.pos.x < -6.2) {
          this.demoPhase = '1. Rincorsa verso la rampa';
        } else if (this.pos.x < -2.2) {
          this.demoPhase = '2. Ramp launch tangenziale';
          if (this.pos.x > -3.4 && this.once('ch_dive')) base.slidePressed = true;
        } else if (this.pos.x < 4.6) {
          base.slideHeld = true;
          this.demoPhase = '3. Dive → Landing slide sotto trave';
        } else if (this.pos.x < 8.8) {
          this.demoPhase = '4. Vaulting fluido sull’ostacolo';
        } else if (this.pos.x < 14.5) {
          this.demoPhase = '5. Rail grind + estensione coyote';
          if (this.pos.x > 13.7 && this.once('ch_rt')) base.jumpPressed = true;
        } else if (this.pos.x < 20.8) {
          this.demoPhase = '6. Trasferimento su rail 2';
          if (this.pos.x > 19.6 && this.once('ch_swj')) base.jumpPressed = true;
          if (this.pos.x > 19.6) base.swingHeld = true;
        } else {
          this.demoPhase = '7. Swing release → arrivo!';
          if (this.swingActive && this.swingAngle > 0.35) base.jumpPressed = true;
        }
        return base;
      }

      case 'generated_course': {
        const seg = senseUpcomingSegment(this.layout, this.pos.x);
        base.moveX = 1;
        base.analogMag = 0.96;
        if (seg) {
          const dz = seg.z - this.pos.z;
          if (Math.abs(dz) > 0.14) base.moveZ = clamp(dz * 1.4, -0.7, 0.7);
          const distToStart = seg.xStart - this.pos.x;
          if (seg.type === 'overhang' && distToStart < 2.4 && this.pos.x < seg.xEnd - 1.2) {
            base.slideHeld = true;
            if (this.grounded && this.slideTimer <= 0 && this.once(`gen_sl_${seg.xStart.toFixed(1)}`)) {
              base.slidePressed = true;
            }
            this.demoPhase = 'Scivolata sotto architrave';
          } else if (seg.type === 'swing') {
            base.swingHeld = true;
            if (this.grounded && distToStart < 0.8 && this.once(`gen_sw_${seg.xStart.toFixed(1)}`)) {
              base.jumpPressed = true;
            }
            base.jumpHeld = !this.grounded && this.vel.y > 0;
            this.demoPhase = 'Swing pendolare sul vuoto';
          } else if (seg.type === 'bridge' || seg.type === 'wall_run' || seg.type === 'rail') {
            if (
              (this.grounded || this.railCoyoteTimer > 0) &&
              distToStart > -0.6 &&
              distToStart < 1.1 &&
              this.once(`gen_j_${seg.type}_${seg.xStart.toFixed(1)}`)
            ) {
              base.jumpPressed = true;
            }
            if (!this.grounded) base.jumpHeld = true;
            if (seg.type === 'wall_run') {
              base.moveZ = -0.3;
              this.demoPhase = 'Wall run su parete verticale';
            } else {
              this.demoPhase =
                seg.type === 'rail'
                  ? 'Rail transfer + coyote'
                  : 'Salto su ponte sospeso';
            }
          } else if (seg.type === 'lift') {
            if (this.onLift && this.onLiftVelY > 0.8 && this.once(`gen_lf_${seg.xStart.toFixed(1)}`)) {
              base.jumpPressed = true;
              base.jumpHeld = true;
            }
            this.demoPhase = 'Ascensore cinematico';
          } else if (seg.type === 'belt') {
            this.demoPhase = 'Accelerazione su nastro';
          } else if (seg.type === 'vault') {
            this.demoPhase = 'Vaulting su mattoni';
          } else if (seg.type === 'ramp') {
            this.demoPhase = 'Rampa di lancio';
          } else if (seg.type === 'carve') {
            this.demoPhase = 'Carve slalom laterale';
          } else if (seg.type === 'goal') {
            this.demoPhase = 'Traguardo raggiunto!';
          } else {
            this.demoPhase = 'Percorso procedurale attivo';
          }
        }
        if (this.layout.goalX && this.pos.x > this.layout.goalX + 1.8) {
          this.reset();
        }
        return base;
      }
    }
  }
}
