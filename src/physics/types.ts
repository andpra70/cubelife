/**
 * Shared types for Kinetic Lab — 3D movement mechanics sandbox.
 * Keeping physics, rendering, and UI decoupled makes each mechanic
 * easy to read, tune, and inspect.
 */

export type MechanicId =
  | 'turn_in_place'
  | 'motion_matching'
  | 'slope_alignment'
  | 'independent_facing'
  | 'analog_speed'
  | 'quick_turns'
  | 'air_steering'
  | 'running_start'
  | 'pivot_jump'
  | 'jump_chaining'
  | 'hold_for_height'
  | 'slide_jump'
  | 'dive_roll'
  | 'ramp_launch'
  | 'landing_slide'
  | 'vaulting'
  | 'wall_kick'
  | 'lift_momentum'
  | 'swing_release'
  | 'carve_turn'
  | 'wall_run'
  | 'rail_transfer'
  | 'chaining_moves'
  | 'generated_course';

export type MechanicCategory =
  | 'locomotion'
  | 'jumps'
  | 'acrobatics'
  | 'traversal'
  | 'combo';

export interface MechanicMeta {
  id: MechanicId;
  index: number;
  title: string;
  titleIt: string;
  category: MechanicCategory;
  summary: string;
  gameFeel: string;
  implementation: string;
  keyHint: string;
  cameraOffset: [number, number, number];
  cameraTarget: [number, number, number];
  defaultSpeed: number;
  highlights: string[];
}

export interface PhysicsParams {
  gravity: number;
  moveSpeed: number;
  airSteering: number;
  holdJumpBoost: number;
  railCoyoteTime: number;
  analogWalkRatio: number;
}

export const DEFAULT_PHYSICS_PARAMS: PhysicsParams = {
  gravity: 24,
  moveSpeed: 9.2,
  airSteering: 0.72,
  holdJumpBoost: 1.0,
  railCoyoteTime: 0.24,
  analogWalkRatio: 0.36,
};

export type MoveState =
  | 'idle'
  | 'turn_in_place'
  | 'walk'
  | 'run'
  | 'quick_turn'
  | 'jump'
  | 'pivot_jump'
  | 'slide'
  | 'slide_jump'
  | 'dive'
  | 'roll'
  | 'vault'
  | 'wall_kick'
  | 'wall_run'
  | 'swing'
  | 'rail_grind'
  | 'carve';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BoxPropDef {
  id: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  kind:
    | 'platform'
    | 'wall'
    | 'pillar'
    | 'overhang'
    | 'rail'
    | 'lift'
    | 'ramp_block'
    | 'curb'
    | 'belt'
    | 'bridge'
    | 'goal';
  /** If true, raytracer highlights this object as an accent/interactive piece */
  accent?: boolean;
  /** Optional ghost/coyote extension (not solid in physics, visual only) */
  isGhost?: boolean;
  /** Conveyor belt horizontal speed (+X push) */
  beltSpeed?: number;
}

export type SegmentType =
  | 'floor'
  | 'ramp'
  | 'gap'
  | 'overhang'
  | 'vault'
  | 'wall_run'
  | 'rail'
  | 'lift'
  | 'swing'
  | 'belt'
  | 'slope_ribbon'
  | 'quick_turn'
  | 'air_steer'
  | 'jump_chain'
  | 'acrobatics'
  | 'bridge'
  | 'carve'
  | 'goal';

export interface GeneratedSegmentHint {
  type: SegmentType;
  xStart: number;
  xEnd: number;
  y: number;
  z: number;
  recommendedJump?: boolean;
  recommendedSlide?: boolean;
  recommendedSwing?: boolean;
}

export interface SlopeCurveDef {
  xMin: number;
  xMax: number;
  zHalf: number;
  zCenter?: number;
  thickness?: number;
  segments: number;
  heightAt: (x: number) => number;
}

export interface RampDef {
  id: string;
  x: number;
  y: number;
  z: number;
  length: number;
  height: number;
  width: number;
  /** Facing direction along +X (1) or -X (-1) */
  dir: 1 | -1;
}

export interface CurveTrackDef {
  points: Vec3[];
  width: number;
  bankAngle: number;
  thickness: number;
}

export interface SwingAnchorDef {
  x: number;
  y: number;
  z: number;
  ropeLength: number;
}

export interface TargetOrbDef {
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface LiftDef {
  id: string;
  x: number;
  yStart: number;
  yEnd: number;
  z: number;
  w: number;
  h: number;
  d: number;
  speed: number;
}

export interface CourseLayout {
  id: MechanicId;
  spawn: Vec3;
  spawnYaw: number;
  boxes: BoxPropDef[];
  ramps: RampDef[];
  slopeCurve?: SlopeCurveDef;
  slopeCurves?: SlopeCurveDef[];
  curveTrack?: CurveTrackDef;
  swingAnchor?: SwingAnchorDef;
  extraSwings?: SwingAnchorDef[];
  targetOrb?: TargetOrbDef;
  lift?: LiftDef;
  extraLifts?: LiftDef[];
  segments?: GeneratedSegmentHint[];
  goalX?: number;
  seed?: number;
  hasFloorGrid: boolean;
  floorY: number;
  showTargetRing?: boolean;
  demoLoopDuration: number;
  cameraHint: {
    offset: [number, number, number];
    target: [number, number, number];
  };
}

export interface MLTrainingStats {
  generation: number;
  maxGenerations: number;
  isTraining: boolean;
  backend: 'webgpu' | 'cpu-float32';
  bestFitness: number;
  avgFitness: number;
  bestReward: number;
  bestPenalty: number;
  lastAvgReward: number;
  lastAvgPenalty: number;
  attempts: number;
  attemptsPerSec: number;
  totalStalls: number;
  lastGenStalls: number;
  bestProgressPct: number;
  bestFalls: number;
  generalizationPct: number;
  coursesPerGen: number;
  elementMastery: Record<string, number>;
  levelsCleared: number;
  bestChainScore: number;
  checkpointRecoveries: number;
  lastCriticalElement: string;
  courseCompletions: number;
  targetCompletions: number;
  liveFloorFalls: number;
  solved: boolean;
  fitnessHistory: number[];
  rewardHistory: number[];
  penaltyHistory: number[];
  populationSize: number;
  policyReady: boolean;
}

export interface KinematicCheckpoint {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  facingYaw: number;
  pitch: number;
  roll: number;
  grounded: boolean;
  onLift: boolean;
  onLiftVelY: number;
  railActive: boolean;
  railCoyoteTimer: number;
  coyoteTimer: number;
  slideTimer: number;
  wallRunTimer: number;
  liftPhase: number;
  extraLiftPhases: number[];
  segmentType: string;
}

export interface DustBurst {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
  count: number;
}

export interface RayVizLine {
  from: Vec3;
  to: Vec3;
  color: number;
  hit: boolean;
}

export interface TrajectoryBranch {
  points: Vec3[];
  selected: boolean;
}

export interface CharacterTelemetry {
  position: Vec3;
  velocity: Vec3;
  speed: number;
  state: MoveState;
  stateLabel: string;
  grounded: boolean;
  yaw: number;
  facingYaw: number;
  pitch: number;
  roll: number;
  squashY: number;
  squashXZ: number;
  weightShiftX: number;
  weightShiftZ: number;
  jumpChain: number;
  holdCharge: number;
  coyoteTimer: number;
  wallNormal: Vec3 | null;
  swingActive: boolean;
  swingCycles?: number;
  swingStalled?: boolean;
  swingAnchor: Vec3 | null;
  railActive: boolean;
  facingLocked: boolean;
  analogMag: number;
  rayLines: RayVizLine[];
  branches: TrajectoryBranch[];
  targetPos: Vec3 | null;
  activeLiftPos: Vec3 | null;
  activeLiftVelY: number;
  extraLiftPositions?: { id: string; pos: Vec3; velY: number }[];
  reachedGoal?: boolean;
  touchedFloor?: boolean;
  demoPhase: string;
  physicsBackend: 'rapier3d';
  frameEvent: string | null;
}

export type RendererMode = 'webgl' | 'raytracer';
export type RaytracerBackend = 'webgpu' | 'webgl2-sdf' | 'none';
export type CameraMode = 'follow' | 'orbit' | 'side';

export interface HudSnapshot {
  speed: number;
  stateLabel: string;
  grounded: boolean;
  jumpChain: number;
  slopeDeg: number;
  coyoteMs: number;
  analogPct: number;
  demoPhase: string;
  activeMode: 'demo' | 'manual';
  lastEvent: string;
}
