import * as THREE from 'three';
import { DustBurst, RayVizLine, TrajectoryBranch } from '../physics/types';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
}

const MAX_DUST = 48;
const MAX_BRANCH_DOTS = 40;
const MAX_RAY_LINES = 16;

// Pre-allocated scratch helpers (zero GC inside the render loop)
const _dummy = new THREE.Object3D();
const _tmpCol = new THREE.Color();
const _selCol = new THREE.Color(0x14171c);
const _dimCol = new THREE.Color(0xadb4c0);
const _upVec = new THREE.Vector3(0, 1, 0);
const _ropeStart = new THREE.Vector3();
const _ropeEnd = new THREE.Vector3();
const _ropeDir = new THREE.Vector3();

/**
 * High-performance pooled particle, motion-matching dot arc, swing rope,
 * and pre-allocated LineSegments vector system.
 * Zero geometry/material allocations per frame.
 */
export class DustAndTrailsSystem {
  public group = new THREE.Group();

  private particles: Particle[] = [];
  private dustMesh: THREE.InstancedMesh;
  private branchDots: THREE.InstancedMesh;
  private rayLineSegments: THREE.LineSegments;
  private rayPosAttr: THREE.BufferAttribute;
  private rayColAttr: THREE.BufferAttribute;
  private ropeMesh: THREE.Mesh;
  private nextIdx = 0;

  private disposables: (THREE.BufferGeometry | THREE.Material)[] = [];

  constructor() {
    // 1. Lightweight pooled dust puffs (Octahedron detail 0 = fast + crisp low-poly sketch puff)
    const dustGeo = new THREE.OctahedronGeometry(0.24, 0);
    const dustMat = new THREE.MeshLambertMaterial({
      color: 0x8f96a2,
      transparent: true,
      opacity: 0.4,
    });
    this.dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, MAX_DUST);
    this.dustMesh.frustumCulled = false;
    this.disposables.push(dustGeo, dustMat);

    _dummy.position.set(0, -100, 0);
    _dummy.scale.set(0, 0, 0);
    _dummy.updateMatrix();
    for (let i = 0; i < MAX_DUST; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.45,
        size: 1,
      });
      this.dustMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.dustMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.dustMesh);

    // 2. Motion-matching dotted trajectory arcs
    const dotGeo = new THREE.SphereGeometry(0.09, 6, 6);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.branchDots = new THREE.InstancedMesh(dotGeo, dotMat, MAX_BRANCH_DOTS);
    this.branchDots.frustumCulled = false;
    for (let i = 0; i < MAX_BRANCH_DOTS; i++) {
      this.branchDots.setMatrixAt(i, _dummy.matrix);
      this.branchDots.setColorAt(i, _dimCol);
    }
    this.branchDots.instanceMatrix.needsUpdate = true;
    if (this.branchDots.instanceColor) this.branchDots.instanceColor.needsUpdate = true;
    this.disposables.push(dotGeo, dotMat);
    this.group.add(this.branchDots);

    // 3. Single pre-allocated LineSegments buffer for all raycast/velocity lines
    const lineGeo = new THREE.BufferGeometry();
    const posArr = new Float32Array(MAX_RAY_LINES * 2 * 3);
    const colArr = new Float32Array(MAX_RAY_LINES * 2 * 3);
    this.rayPosAttr = new THREE.BufferAttribute(posArr, 3);
    this.rayPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.rayColAttr = new THREE.BufferAttribute(colArr, 3);
    this.rayColAttr.setUsage(THREE.DynamicDrawUsage);
    lineGeo.setAttribute('position', this.rayPosAttr);
    lineGeo.setAttribute('color', this.rayColAttr);
    lineGeo.setDrawRange(0, 0);

    const lineMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
    });
    this.rayLineSegments = new THREE.LineSegments(lineGeo, lineMat);
    this.rayLineSegments.frustumCulled = false;
    this.disposables.push(lineGeo, lineMat);
    this.group.add(this.rayLineSegments);

    // 4. Dedicated pendulum rope cylinder
    const ropeGeo = new THREE.CylinderGeometry(0.026, 0.026, 1, 6);
    const ropeMat = new THREE.MeshBasicMaterial({ color: 0x1e232c });
    this.ropeMesh = new THREE.Mesh(ropeGeo, ropeMat);
    this.ropeMesh.visible = false;
    this.disposables.push(ropeGeo, ropeMat);
    this.group.add(this.ropeMesh);
  }

  public spawnBursts(bursts: DustBurst[]): void {
    for (let i = 0; i < bursts.length; i++) {
      const b = bursts[i];
      for (let k = 0; k < b.count; k++) {
        const p = this.particles[this.nextIdx];
        this.nextIdx = (this.nextIdx + 1) % MAX_DUST;
        p.active = true;
        p.x = b.x + (Math.random() - 0.5) * 0.36;
        p.y = b.y + Math.random() * 0.14;
        p.z = b.z + (Math.random() - 0.5) * 0.36;
        p.vx = b.vx + (Math.random() - 0.5) * 1.2;
        p.vy = b.vy + Math.random() * 0.9;
        p.vz = b.vz + (Math.random() - 0.5) * 1.2;
        p.age = 0;
        p.life = 0.38 + Math.random() * 0.25;
        p.size = b.scale * (0.75 + Math.random() * 0.8);
      }
    }
  }

  public update(
    dt: number,
    branches: TrajectoryBranch[],
    rays: RayVizLine[],
    showVectors: boolean,
    swingActive: boolean,
    swingAnchor: { x: number; y: number; z: number } | null,
    charPos: { x: number; y: number; z: number }
  ): void {
    // 1. Update dust pool
    let dustDirty = false;
    for (let i = 0; i < MAX_DUST; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      dustDirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        this.dustMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 0.93;
      p.vz *= 0.93;
      p.vy += 0.2 * dt;

      const t = p.age / p.life;
      const sc = p.size * (1 - t) * (0.8 + t * 1.3);
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(t * 2, t * 1.5, 0);
      _dummy.scale.set(sc * 2.1, sc * 1.7, sc * 2.1);
      _dummy.updateMatrix();
      this.dustMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (dustDirty) {
      this.dustMesh.instanceMatrix.needsUpdate = true;
    }

    // 2. Update Motion Matching dotted arcs (only touch GPU buffer if branches exist or clearing)
    let dotIdx = 0;
    if (branches.length > 0) {
      for (let b = 0; b < branches.length; b++) {
        const branch = branches[b];
        for (let j = 0; j < branch.points.length; j++) {
          if (dotIdx >= MAX_BRANCH_DOTS) break;
          const pt = branch.points[j];
          const sc = branch.selected ? 1.18 : 0.72;
          _dummy.position.set(pt.x, pt.y, pt.z);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(sc, sc, sc);
          _dummy.updateMatrix();
          this.branchDots.setMatrixAt(dotIdx, _dummy.matrix);
          this.branchDots.setColorAt(dotIdx, branch.selected ? _selCol : _dimCol);
          dotIdx++;
        }
      }
      this.branchDots.visible = true;
      this.branchDots.count = dotIdx;
      this.branchDots.instanceMatrix.needsUpdate = true;
      if (this.branchDots.instanceColor) this.branchDots.instanceColor.needsUpdate = true;
    } else {
      this.branchDots.visible = false;
    }

    // 3. Update pendulum rope cylinder
    if (swingAnchor) {
      this.ropeMesh.visible = true;
      _ropeStart.set(swingAnchor.x, swingAnchor.y, swingAnchor.z);
      if (swingActive) {
        _ropeEnd.set(charPos.x, charPos.y + 0.35, charPos.z);
      } else {
        _ropeEnd.set(swingAnchor.x - 1.5, swingAnchor.y - 3.55, swingAnchor.z);
      }
      _ropeDir.subVectors(_ropeEnd, _ropeStart);
      const len = _ropeDir.length();
      this.ropeMesh.position.copy(_ropeStart).addScaledVector(_ropeDir, 0.5);
      this.ropeMesh.scale.set(1, Math.max(0.05, len), 1);
      this.ropeMesh.quaternion.setFromUnitVectors(_upVec, _ropeDir.normalize());
      (this.ropeMesh.material as THREE.MeshBasicMaterial).color.setHex(
        swingActive ? 0xd95d24 : 0x5c6472
      );
    } else {
      this.ropeMesh.visible = false;
    }

    // 4. Update single pre-allocated LineSegments buffer (zero allocations!)
    if (showVectors && rays.length > 0) {
      const count = Math.min(rays.length, MAX_RAY_LINES);
      const pArr = this.rayPosAttr.array as Float32Array;
      const cArr = this.rayColAttr.array as Float32Array;
      for (let i = 0; i < count; i++) {
        const r = rays[i];
        const o = i * 6;
        pArr[o] = r.from.x;
        pArr[o + 1] = r.from.y;
        pArr[o + 2] = r.from.z;
        pArr[o + 3] = r.to.x;
        pArr[o + 4] = r.to.y;
        pArr[o + 5] = r.to.z;

        _tmpCol.setHex(r.color);
        cArr[o] = _tmpCol.r;
        cArr[o + 1] = _tmpCol.g;
        cArr[o + 2] = _tmpCol.b;
        cArr[o + 3] = _tmpCol.r;
        cArr[o + 4] = _tmpCol.g;
        cArr[o + 5] = _tmpCol.b;
      }
      this.rayLineSegments.geometry.setDrawRange(0, count * 2);
      this.rayPosAttr.needsUpdate = true;
      this.rayColAttr.needsUpdate = true;
      this.rayLineSegments.visible = true;
    } else {
      this.rayLineSegments.visible = false;
    }
  }

  public clearParticles(): void {
    _dummy.position.set(0, -100, 0);
    _dummy.scale.set(0, 0, 0);
    _dummy.updateMatrix();
    for (let i = 0; i < MAX_DUST; i++) {
      this.particles[i].active = false;
      this.dustMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.dustMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
