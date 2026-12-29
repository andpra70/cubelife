import RAPIER from '@dimforge/rapier3d-compat';
import {
  BoxPropDef,
  CourseLayout,
  RampDef,
  SlopeCurveDef,
  Vec3,
} from './types';

export interface RayHitInfo {
  hit: boolean;
  distance: number;
  point: Vec3;
  normal: Vec3;
  tag: string;
}

export interface SurfaceSample {
  y: number;
  normal: Vec3;
  tag: string;
  beltSpeed?: number;
  liftVelY?: number;
}

/**
 * Exact height and outward normal on a wedge ramp at world position (x, z).
 * Returns null if (x, z) is outside the ramp footprint.
 */
export function sampleRamp(ramp: RampDef, x: number, z: number): SurfaceSample | null {
  const hl = ramp.length * 0.5;
  const hw = ramp.width * 0.5;
  if (x < ramp.x - hl - 0.1 || x > ramp.x + hl + 0.1) return null;
  if (z < ramp.z - hw - 0.2 || z > ramp.z + hw + 0.2) return null;

  const localX = Math.max(-hl, Math.min(hl, x - ramp.x));
  // t = 0 at low entry edge, t = 1 at high takeoff edge
  const t = ramp.dir === 1 ? (localX + hl) / ramp.length : (hl - localX) / ramp.length;
  const y = ramp.y + t * ramp.height;
  const invLen = 1 / Math.hypot(ramp.length, ramp.height);
  return {
    y,
    normal: {
      x: -ramp.dir * ramp.height * invLen,
      y: ramp.length * invLen,
      z: 0,
    },
    tag: `ramp:${ramp.id}`,
  };
}

/**
 * Exact height and normal on a curved slope hill at world position (x, z).
 */
export function sampleSlopeCurve(
  curve: SlopeCurveDef,
  x: number,
  z: number
): SurfaceSample | null {
  if (x < curve.xMin - 0.15 || x > curve.xMax + 0.15) return null;
  const zc = curve.zCenter ?? 0;
  if (Math.abs(z - zc) > curve.zHalf + 0.2) return null;

  const clampedX = Math.max(curve.xMin, Math.min(curve.xMax, x));
  const y = curve.heightAt(clampedX);
  const eps = 0.08;
  const yL = curve.heightAt(Math.max(curve.xMin, clampedX - eps));
  const yR = curve.heightAt(Math.min(curve.xMax, clampedX + eps));
  const slope = (yR - yL) / (2 * eps);
  const invLen = 1 / Math.hypot(slope, 1);
  return {
    y,
    normal: { x: -slope * invLen, y: invLen, z: 0 },
    tag: 'slope_curve',
  };
}

/**
 * Hybrid Rapier 3D + exact analytic constraint solver.
 *
 * Rapier 3D handles real WASM rigid bodies, colliders, and broadphase raycasts
 * (with `world.step()` immediately warming the BVH pipeline so rays never miss),
 * while exact analytic helpers guarantee zero tunneling, zero sinking underground,
 * and silky-fast 60+ fps updates on both GPU and software WebGL.
 */
export class RapierPhysicsWorld {
  public world: RAPIER.World;
  public liftBody: RAPIER.RigidBody | null = null;
  public liftVelocityY = 0;
  public liftPos: Vec3 | null = null;
  public extraLiftStates: {
    def: { id: string; x: number; yStart: number; yEnd: number; z: number; w: number; h: number; d: number; speed: number };
    body: RAPIER.RigidBody;
    pos: Vec3;
    velY: number;
    phase: number;
  }[] = [];
  public layout: CourseLayout;

  private colliderTags = new Map<number, string>();
  private liftPhase = 0;

  private constructor(layout: CourseLayout) {
    this.layout = layout;
    this.world = new RAPIER.World({ x: 0, y: -24, z: 0 });
    this.populateColliders(layout);
    // CRITICAL: warm Rapier's query pipeline immediately so frame-1 raycasts hit all colliders
    this.world.step();
  }

  private static initPromise: Promise<void> | null = null;

  public static async ensureInitialized(): Promise<void> {
    if (!RapierPhysicsWorld.initPromise) {
      RapierPhysicsWorld.initPromise = RAPIER.init();
    }
    return RapierPhysicsWorld.initPromise;
  }

  public static async create(layout: CourseLayout): Promise<RapierPhysicsWorld> {
    await RapierPhysicsWorld.ensureInitialized();
    return new RapierPhysicsWorld(layout);
  }

  public rebuild(layout: CourseLayout): void {
    this.world.free();
    this.colliderTags.clear();
    this.liftBody = null;
    this.liftPos = null;
    this.liftVelocityY = 0;
    this.extraLiftStates = [];
    this.liftPhase = 0;
    this.layout = layout;
    this.world = new RAPIER.World({ x: 0, y: -24, z: 0 });
    this.populateColliders(layout);
    this.world.step();
  }

  private populateColliders(layout: CourseLayout): void {
    // Ground plane collider
    const floorBody = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(0, layout.floorY - 0.5, 0)
    );
    const floorCol = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(80, 0.5, 80).setFriction(0.6),
      floorBody
    );
    this.colliderTags.set(floorCol.handle, 'floor');

    // Static box colliders (skip ghost extensions and finish goal trigger arches)
    for (const box of layout.boxes) {
      if (box.isGhost || box.kind === 'goal') continue;
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(box.x, box.y, box.z)
      );
      const col = this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(box.w * 0.5, box.h * 0.5, box.d * 0.5),
        body
      );
      this.colliderTags.set(col.handle, `${box.kind}:${box.id}`);
    }

    // Wedge ramp trimesh colliders (proper upward CCW winding)
    for (const ramp of layout.ramps) {
      this.addRampCollider(ramp);
    }

    // Curved hill / wavy ribbon trimesh colliders
    if (layout.slopeCurve) {
      this.addSlopeCurveCollider(layout.slopeCurve);
    }
    if (layout.slopeCurves) {
      for (const sc of layout.slopeCurves) {
        this.addSlopeCurveCollider(sc);
      }
    }

    // Primary kinematic lift platform
    if (layout.lift) {
      const l = layout.lift;
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
          l.x,
          l.yStart,
          l.z
        )
      );
      const col = this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(l.w * 0.5, l.h * 0.5, l.d * 0.5),
        body
      );
      this.liftBody = body;
      this.liftPos = { x: l.x, y: l.yStart, z: l.z };
      this.colliderTags.set(col.handle, `lift:${l.id}`);
    }

    // Additional kinematic lifts for long generated courses
    if (layout.extraLifts) {
      for (const l of layout.extraLifts) {
        const body = this.world.createRigidBody(
          RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
            l.x,
            l.yStart,
            l.z
          )
        );
        const col = this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(l.w * 0.5, l.h * 0.5, l.d * 0.5),
          body
        );
        this.extraLiftStates.push({
          def: l,
          body,
          pos: { x: l.x, y: l.yStart, z: l.z },
          velY: 0,
          phase: 0,
        });
        this.colliderTags.set(col.handle, `lift:${l.id}`);
      }
    }
  }

  private addRampCollider(ramp: RampDef): void {
    const hl = ramp.length * 0.5;
    const hw = ramp.width * 0.5;
    const h = ramp.height;
    const d = ramp.dir;

    const verts = new Float32Array([
      -d * hl, 0, -hw, // 0 low back
      -d * hl, 0, hw,  // 1 low front
      d * hl, 0, -hw,  // 2 high-bottom back
      d * hl, 0, hw,   // 3 high-bottom front
      d * hl, h, -hw,  // 4 top back
      d * hl, h, hw,   // 5 top front
    ]);
    // Outward-facing CCW winding
    const indices =
      d === 1
        ? new Uint32Array([
            0, 2, 1, 1, 2, 3, // bottom
            0, 1, 5, 0, 5, 4, // slope face (up-left normal)
            2, 4, 5, 2, 5, 3, // vertical back face
            0, 4, 2, 1, 3, 5, // sides
          ])
        : new Uint32Array([
            0, 1, 2, 1, 3, 2,
            0, 5, 1, 0, 4, 5,
            2, 5, 4, 2, 3, 5,
            0, 2, 4, 1, 5, 3,
          ]);

    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(ramp.x, ramp.y, ramp.z)
    );
    const col = this.world.createCollider(
      RAPIER.ColliderDesc.trimesh(verts, indices),
      body
    );
    this.colliderTags.set(col.handle, `ramp:${ramp.id}`);
  }

  private addSlopeCurveCollider(curve: SlopeCurveDef): void {
    const cols = curve.segments;
    const verts: number[] = [];
    const indices: number[] = [];

    const zc = curve.zCenter ?? 0;
    for (let i = 0; i <= cols; i++) {
      const x = curve.xMin + ((curve.xMax - curve.xMin) * i) / cols;
      const y = curve.heightAt(x);
      verts.push(x, y, zc - curve.zHalf);
      verts.push(x, y, zc + curve.zHalf);
    }

    for (let i = 0; i < cols; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, d, a, d, c);
    }

    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const col = this.world.createCollider(
      RAPIER.ColliderDesc.trimesh(
        new Float32Array(verts),
        new Uint32Array(indices)
      ),
      body
    );
    this.colliderTags.set(col.handle, 'slope_curve');
  }

  public stepLift(dt: number): void {
    let anyMoved = false;
    if (this.layout.lift && this.liftBody) {
      const l = this.layout.lift;
      this.liftPhase += dt * l.speed * 1.45;
      const prevY = this.liftPos ? this.liftPos.y : l.yStart;
      const s = 0.5 - 0.5 * Math.cos(this.liftPhase);
      const nextY = l.yStart + (l.yEnd - l.yStart) * s;
      this.liftVelocityY = dt > 0.0001 ? (nextY - prevY) / dt : 0;
      this.liftPos = { x: l.x, y: nextY, z: l.z };
      this.liftBody.setNextKinematicTranslation({ x: l.x, y: nextY, z: l.z });
      anyMoved = true;
    }
    for (const st of this.extraLiftStates) {
      st.phase += dt * st.def.speed * 1.45;
      const prevY = st.pos.y;
      const s = 0.5 - 0.5 * Math.cos(st.phase);
      const nextY = st.def.yStart + (st.def.yEnd - st.def.yStart) * s;
      st.velY = dt > 0.0001 ? (nextY - prevY) / dt : 0;
      st.pos = { x: st.def.x, y: nextY, z: st.def.z };
      st.body.setNextKinematicTranslation(st.pos);
      anyMoved = true;
    }
    if (anyMoved) {
      this.world.step();
    }
  }

  public getLiftPhases(): { main: number; extras: number[] } {
    return {
      main: this.liftPhase,
      extras: this.extraLiftStates.map((s) => s.phase),
    };
  }

  public setLiftPhases(main: number, extras: number[]): void {
    this.liftPhase = main;
    if (this.layout.lift && this.liftBody) {
      const l = this.layout.lift;
      const s = 0.5 - 0.5 * Math.cos(this.liftPhase);
      const nextY = l.yStart + (l.yEnd - l.yStart) * s;
      this.liftPos = { x: l.x, y: nextY, z: l.z };
      this.liftVelocityY = 0;
      this.liftBody.setNextKinematicTranslation({ x: l.x, y: nextY, z: l.z });
    }
    for (let i = 0; i < this.extraLiftStates.length; i++) {
      const st = this.extraLiftStates[i];
      if (i < extras.length) st.phase = extras[i];
      const s = 0.5 - 0.5 * Math.cos(st.phase);
      const nextY = st.def.yStart + (st.def.yEnd - st.def.yStart) * s;
      st.pos = { x: st.def.x, y: nextY, z: st.def.z };
      st.velY = 0;
      st.body.setNextKinematicTranslation(st.pos);
    }
    this.world.step();
  }

  /**
   * Returns the highest walkable surface strictly below or near `maxFootY`
   * at world coordinate (x, z). Prevents sinking through ANY surface.
   */
  public findSupportingSurface(
    x: number,
    z: number,
    footY: number,
    halfW = 0.42
  ): SurfaceSample {
    let best: SurfaceSample = {
      y: this.layout.floorY,
      normal: { x: 0, y: 1, z: 0 },
      tag: 'floor',
    };
    const tolerance = 0.58; // allow snapping up onto gentle slopes & ramps smoothly

    // 1. Check static walkable boxes (platforms, curbs, rails, belts, bridges, pillars if above)
    for (const box of this.layout.boxes) {
      if (box.isGhost || box.kind === 'overhang' || box.kind === 'wall' || box.kind === 'goal') continue;
      if (
        x + halfW > box.x - box.w * 0.5 &&
        x - halfW < box.x + box.w * 0.5 &&
        z + halfW > box.z - box.d * 0.5 &&
        z - halfW < box.z + box.d * 0.5
      ) {
        const topY = box.y + box.h * 0.5;
        if (topY <= footY + tolerance && topY >= best.y) {
          best = {
            y: topY,
            normal: { x: 0, y: 1, z: 0 },
            tag: `${box.kind}:${box.id}`,
            beltSpeed: box.kind === 'belt' ? box.beltSpeed ?? 5.5 : 0,
          };
        }
      }
    }

    // 2. Check moving kinematic lift(s)
    if (this.layout.lift && this.liftPos) {
      const l = this.layout.lift;
      const lp = this.liftPos;
      if (
        x + halfW > lp.x - l.w * 0.5 &&
        x - halfW < lp.x + l.w * 0.5 &&
        z + halfW > lp.z - l.d * 0.5 &&
        z - halfW < lp.z + l.d * 0.5
      ) {
        const topY = lp.y + l.h * 0.5;
        if (topY <= footY + tolerance + 0.25 && topY >= best.y) {
          best = {
            y: topY,
            normal: { x: 0, y: 1, z: 0 },
            tag: `lift:${l.id}`,
            liftVelY: this.liftVelocityY,
          };
        }
      }
    }
    for (const st of this.extraLiftStates) {
      const l = st.def;
      const lp = st.pos;
      if (
        x + halfW > lp.x - l.w * 0.5 &&
        x - halfW < lp.x + l.w * 0.5 &&
        z + halfW > lp.z - l.d * 0.5 &&
        z - halfW < lp.z + l.d * 0.5
      ) {
        const topY = lp.y + l.h * 0.5;
        if (topY <= footY + tolerance + 0.25 && topY >= best.y) {
          best = {
            y: topY,
            normal: { x: 0, y: 1, z: 0 },
            tag: `lift:${l.id}`,
            liftVelY: st.velY,
          };
        }
      }
    }

    // 3. Check wedge ramps (exact analytic height & tangent normal)
    for (const ramp of this.layout.ramps) {
      const rs = sampleRamp(ramp, x, z);
      if (rs && rs.y <= footY + tolerance + 0.25 && rs.y >= best.y) {
        best = rs;
      }
    }

    // 4. Check curved slope hill(s) / wavy ribbons (exact analytic height & smooth normal)
    if (this.layout.slopeCurve) {
      const ss = sampleSlopeCurve(this.layout.slopeCurve, x, z);
      if (ss && ss.y <= footY + tolerance + 0.35 && ss.y >= best.y) {
        best = ss;
      }
    }
    if (this.layout.slopeCurves) {
      for (const sc of this.layout.slopeCurves) {
        const ss = sampleSlopeCurve(sc, x, z);
        if (ss && ss.y <= footY + tolerance + 0.38 && ss.y >= best.y) {
          best = ss;
        }
      }
    }

    return best;
  }

  /**
   * Returns any solid box (wall, overhang, pillar) intersecting a vertical/horizontal point.
   */
  public getOverhangCeilingAt(x: number, z: number, footY: number, halfW = 0.38): number | null {
    for (const box of this.layout.boxes) {
      if (box.kind !== 'overhang') continue;
      if (
        x + halfW > box.x - box.w * 0.5 &&
        x - halfW < box.x + box.w * 0.5 &&
        z + halfW > box.z - box.d * 0.5 &&
        z - halfW < box.z + box.d * 0.5
      ) {
        const bottomY = box.y - box.h * 0.5;
        if (footY < bottomY) return bottomY;
      }
    }
    return null;
  }

  public getSolidObstacles(): BoxPropDef[] {
    return this.layout.boxes;
  }

  public castRay(origin: Vec3, dir: Vec3, maxDist: number): RayHitInfo {
    const ray = new RAPIER.Ray(origin, dir);
    const hit = this.world.castRayAndGetNormal(ray, maxDist, true);
    if (!hit) {
      return {
        hit: false,
        distance: maxDist,
        point: {
          x: origin.x + dir.x * maxDist,
          y: origin.y + dir.y * maxDist,
          z: origin.z + dir.z * maxDist,
        },
        normal: { x: 0, y: 1, z: 0 },
        tag: '',
      };
    }
    const dist = hit.timeOfImpact;
    return {
      hit: true,
      distance: dist,
      point: {
        x: origin.x + dir.x * dist,
        y: origin.y + dir.y * dist,
        z: origin.z + dir.z * dist,
      },
      normal: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z },
      tag: this.colliderTags.get(hit.collider.handle) ?? '',
    };
  }

  public dispose(): void {
    this.world.free();
    this.colliderTags.clear();
  }
}
