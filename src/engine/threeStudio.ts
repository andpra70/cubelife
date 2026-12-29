import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  CameraMode,
  CharacterTelemetry,
  CourseLayout,
  CurveTrackDef,
  LiftDef,
  RampDef,
  SlopeCurveDef,
  SwingAnchorDef,
} from '../physics/types';
import { CharacterRig, createCharacterRig } from './characterModel';
import { DustAndTrailsSystem } from './dustAndTrails';
import { createProceduralTextures, ProceduralTextureSet } from './proceduralTextures';

const _targetPos = new THREE.Vector3();
const _desiredCamPos = new THREE.Vector3();
const _lookAt = new THREE.Vector3();

function isSoftwareContext(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export class ThreeStudioEngine {
  public renderer: THREE.WebGLRenderer;
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;
  public controls: OrbitControls;
  public isSoftwareGl: boolean;
  public character: CharacterRig;
  public effects: DustAndTrailsSystem;
  public contextLost = false;

  private textures: ProceduralTextureSet;
  private courseGroup = new THREE.Group();
  private floorMesh: THREE.Mesh;
  private liftMesh: THREE.Group | null = null;
  private extraLiftMeshes = new Map<string, THREE.Group>();
  private targetOrbMesh: THREE.Mesh | null = null;
  private anchorMesh: THREE.Group | null = null;
  private extraAnchorMeshes: THREE.Group[] = [];
  private currentLayout: CourseLayout;
  private edgeObjects: THREE.LineSegments[] = [];
  private sharedEdgeMat: THREE.LineBasicMaterial;
  private sharedGhostEdgeMat: THREE.LineBasicMaterial;
  private showEdges = true;
  private cameraMode: CameraMode = 'follow';
  private userOrbiting = false;
  private activeTransition = false;
  private desiredOffset = new THREE.Vector3(0, 4.4, 12.6);
  private desiredTargetOffset = new THREE.Vector3(0, 1.4, 0);
  private currentFloorY = 0;

  constructor(container: HTMLElement, initialLayout: CourseLayout) {
    this.currentLayout = initialLayout;

    // 1. Create WebGLRenderer ONCE directly (never probe + loseContext!)
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'default',
      alpha: false,
      failIfMajorPerformanceCaveat: false,
    });
    const gl = this.renderer.getContext();
    this.isSoftwareGl = isSoftwareContext(gl);

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.5)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || 1280, container.clientHeight || 720);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
    });
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
    });

    container.appendChild(this.renderer.domElement);

    // 2. Daylight architectural studio scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xeceef1);
    this.scene.fog = new THREE.Fog(0xeceef1, 34, 108);

    // 3. Lightweight studio reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // 4. Camera & OrbitControls
    const aspect = (container.clientWidth || 1280) / Math.max(1, container.clientHeight || 720);
    this.camera = new THREE.PerspectiveCamera(42, aspect, 0.1, 130);
    this.camera.position.set(0, 5.2, 16.5);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.minDistance = 3.2;
    this.controls.maxDistance = 38;
    this.controls.addEventListener('start', () => {
      this.userOrbiting = true;
      this.activeTransition = false;
    });
    this.controls.addEventListener('end', () => {
      this.userOrbiting = false;
    });

    // 5. Fast 3-point warm/cool lighting rig (1024 shadow map)
    const hemi = new THREE.HemisphereLight(0xf6f9ff, 0xd4d6dc, 1.05);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff5e6, 2.0);
    key.position.set(14, 24, 16);
    key.castShadow = !this.isSoftwareGl;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -26;
    key.shadow.camera.right = 26;
    key.shadow.camera.top = 18;
    key.shadow.camera.bottom = -14;
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 65;
    key.shadow.bias = -0.0005;
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0xd9e6f7, 0.8);
    rim.position.set(-16, 10, -14);
    this.scene.add(rim);

    // 6. Shared outline materials (zero redundant material cloning!)
    this.sharedEdgeMat = new THREE.LineBasicMaterial({
      color: 0x262c36,
      transparent: true,
      opacity: 0.48,
    });
    this.sharedGhostEdgeMat = new THREE.LineBasicMaterial({
      color: 0xd95d24,
      transparent: true,
      opacity: 0.85,
    });

    // 7. Fast matte studio floor
    this.textures = createProceduralTextures(
      this.renderer.capabilities.getMaxAnisotropy()
    );
    const floorGeo = new THREE.PlaneGeometry(140, 140);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshLambertMaterial({
      map: this.textures.floorGrid,
    });
    this.floorMesh = new THREE.Mesh(floorGeo, floorMat);
    this.floorMesh.receiveShadow = true;
    this.scene.add(this.floorMesh);

    // 8. Scene hierarchy
    this.scene.add(this.courseGroup);
    this.character = createCharacterRig();
    this.scene.add(this.character.root);
    this.scene.add(this.character.shadowDisc);
    this.effects = new DustAndTrailsSystem();
    this.scene.add(this.effects.group);

    this.loadCourse(initialLayout);
  }

  public setShowEdges(show: boolean): void {
    this.showEdges = show;
    for (let i = 0; i < this.edgeObjects.length; i++) {
      this.edgeObjects[i].visible = show;
    }
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.activeTransition = true;
  }

  public resetCamera(): void {
    const h = this.currentLayout.cameraHint;
    this.desiredOffset.set(h.offset[0], h.offset[1], h.offset[2]);
    this.desiredTargetOffset.set(h.target[0], h.target[1], h.target[2]);
    this.activeTransition = true;
  }

  public resize(width: number, height: number): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private clearCourse(): void {
    this.edgeObjects = [];
    this.liftMesh = null;
    this.extraLiftMeshes.clear();
    this.targetOrbMesh = null;
    this.anchorMesh = null;
    this.extraAnchorMeshes = [];
    while (this.courseGroup.children.length > 0) {
      const obj = this.courseGroup.children.pop()!;
      obj.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mat = mesh.material;
        if (
          mat &&
          mat !== this.sharedEdgeMat &&
          mat !== this.sharedGhostEdgeMat
        ) {
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else mat.dispose();
        }
      });
    }
  }

  public loadCourse(layout: CourseLayout): void {
    this.clearCourse();
    this.currentLayout = layout;
    this.currentFloorY = layout.floorY;
    this.floorMesh.position.y = layout.floorY;
    this.effects.clearParticles();

    const h = layout.cameraHint;
    this.desiredOffset.set(h.offset[0], h.offset[1], h.offset[2]);
    this.desiredTargetOffset.set(h.target[0], h.target[1], h.target[2]);
    this.activeTransition = true;

    for (const box of layout.boxes) {
      const geo = new THREE.BoxGeometry(box.w, box.h, box.d);
      let mat: THREE.Material;

      if (box.isGhost) {
        mat = new THREE.MeshBasicMaterial({
          color: 0xd95d24,
          transparent: true,
          opacity: 0.22,
        });
      } else if (box.kind === 'goal') {
        mat = new THREE.MeshStandardMaterial({
          color: 0xd95d24,
          roughness: 0.34,
          metalness: 0.35,
        });
      } else if (box.kind === 'belt') {
        mat = new THREE.MeshStandardMaterial({
          color: 0x262d38,
          roughness: 0.58,
          metalness: 0.38,
        });
      } else if (box.kind === 'bridge') {
        mat = new THREE.MeshStandardMaterial({
          color: 0xe6eaf0,
          roughness: 0.72,
          metalness: 0.14,
        });
      } else if (box.kind === 'rail') {
        mat = new THREE.MeshStandardMaterial({
          color: box.accent ? 0xd95d24 : 0x2b323e,
          roughness: 0.28,
          metalness: 0.78,
        });
      } else if (box.accent) {
        mat = new THREE.MeshStandardMaterial({
          color: 0xf4ede7,
          roughness: 0.82,
          metalness: 0.04,
        });
      } else {
        mat = new THREE.MeshStandardMaterial({
          color: 0xfafbfc,
          roughness: 0.86,
          metalness: 0.02,
        });
      }

      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(box.x, box.y, box.z);
      if (box.rotX) mesh.rotation.x = box.rotX;
      if (box.rotY) mesh.rotation.y = box.rotY;
      if (box.rotZ) mesh.rotation.z = box.rotZ;
      mesh.castShadow = !box.isGhost;
      mesh.receiveShadow = !box.isGhost;
      this.courseGroup.add(mesh);

      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo),
        box.isGhost ? this.sharedGhostEdgeMat : this.sharedEdgeMat
      );
      edges.visible = this.showEdges;
      mesh.add(edges);
      this.edgeObjects.push(edges);

      if (box.kind === 'belt') {
        const stripeCount = Math.max(3, Math.floor(box.w / 1.4));
        const stripeGeo = new THREE.BoxGeometry(0.18, 0.03, box.d * 0.74);
        const stripeMat = new THREE.MeshBasicMaterial({ color: 0xe87b3e });
        for (let i = 0; i < stripeCount; i++) {
          const sx = -box.w * 0.42 + (i / Math.max(1, stripeCount - 1)) * (box.w * 0.84);
          const sMesh = new THREE.Mesh(stripeGeo, stripeMat);
          sMesh.position.set(sx, box.h / 2 + 0.015, 0);
          mesh.add(sMesh);
        }
      } else if (box.kind === 'bridge') {
        const trimGeo = new THREE.BoxGeometry(box.w, 0.08, 0.08);
        const trimMat = new THREE.MeshBasicMaterial({ color: 0x3b424f });
        for (const sz of [-box.d / 2 + 0.04, box.d / 2 - 0.04]) {
          const trim = new THREE.Mesh(trimGeo, trimMat);
          trim.position.set(0, box.h / 2 + 0.04, sz);
          mesh.add(trim);
        }
      } else if (box.accent && !box.isGhost && box.kind !== 'rail' && box.kind !== 'goal') {
        const capGeo = new THREE.BoxGeometry(box.w + 0.02, 0.055, box.d + 0.02);
        const capMat = new THREE.MeshBasicMaterial({ color: 0xd95d24 });
        const cap = new THREE.Mesh(capGeo, capMat);
        cap.position.y = box.kind === 'overhang' ? -box.h / 2 + 0.02 : box.h / 2 - 0.02;
        mesh.add(cap);
      }

      if (box.kind === 'overhang') {
        const legH = box.y - box.h / 2 - layout.floorY;
        if (legH > 0.1) {
          const legGeo = new THREE.BoxGeometry(0.18, legH, 0.18);
          const legMat = new THREE.MeshStandardMaterial({
            color: 0x3b424f,
            roughness: 0.45,
            metalness: 0.65,
          });
          for (const sx of [-box.w / 2 + 0.12, box.w / 2 - 0.12]) {
            const leg = new THREE.Mesh(legGeo, legMat);
            leg.position.set(sx, -box.h / 2 - legH / 2, -box.d / 2 + 0.12);
            mesh.add(leg);
          }
        }
      }
    }

    for (const ramp of layout.ramps) {
      this.buildRampMesh(ramp);
    }

    if (layout.slopeCurve) {
      this.buildSlopeCurveMesh(layout.slopeCurve);
    }
    if (layout.slopeCurves) {
      for (const sc of layout.slopeCurves) {
        this.buildSlopeCurveMesh(sc);
      }
    }

    if (layout.curveTrack) {
      this.buildCurveTrackMesh(layout.curveTrack);
    }

    if (layout.lift) {
      this.liftMesh = this.buildLiftMesh(layout.lift);
    }
    if (layout.extraLifts) {
      for (const el of layout.extraLifts) {
        const grp = this.buildLiftMesh(el);
        this.extraLiftMeshes.set(el.id, grp);
      }
    }

    if (layout.targetOrb) {
      const t = layout.targetOrb;
      const orbGeo = new THREE.SphereGeometry(t.radius, 20, 20);
      const orbMat = new THREE.MeshStandardMaterial({
        color: 0xf7f8fa,
        roughness: 0.28,
        metalness: 0.18,
      });
      const orb = new THREE.Mesh(orbGeo, orbMat);
      orb.position.set(t.x, t.y, t.z);
      orb.castShadow = true;
      this.courseGroup.add(orb);

      const ringGeo = new THREE.TorusGeometry(t.radius + 0.01, 0.018, 6, 28);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0x262c36 });
      const r1 = new THREE.Mesh(ringGeo, ringMat);
      r1.rotation.y = Math.PI / 2;
      orb.add(r1, new THREE.Mesh(ringGeo, ringMat));

      if (layout.showTargetRing) {
        const floorRingGeo = new THREE.RingGeometry(3.14, 3.24, 48);
        floorRingGeo.rotateX(-Math.PI / 2);
        const floorRingMat = new THREE.MeshBasicMaterial({
          color: 0x7b8391,
          transparent: true,
          opacity: 0.45,
          side: THREE.DoubleSide,
        });
        const floorRing = new THREE.Mesh(floorRingGeo, floorRingMat);
        floorRing.position.set(t.x, 0.02, t.z);
        this.courseGroup.add(floorRing);
      }
      this.targetOrbMesh = orb;
    }

    if (layout.swingAnchor) {
      this.anchorMesh = this.buildSwingAnchorMesh(layout.swingAnchor);
    }
    if (layout.extraSwings) {
      for (const sw of layout.extraSwings) {
        this.extraAnchorMeshes.push(this.buildSwingAnchorMesh(sw));
      }
    }
  }

  private buildLiftMesh(l: LiftDef): THREE.Group {
    const guideH = l.yEnd + 1.4;
    const guideGeo = new THREE.CylinderGeometry(0.075, 0.075, guideH, 8);
    const guideMat = new THREE.MeshStandardMaterial({
      color: 0x4b5361,
      roughness: 0.32,
      metalness: 0.8,
    });
    for (const sx of [-l.w / 2 + 0.25, l.w / 2 - 0.25]) {
      const col = new THREE.Mesh(guideGeo, guideMat);
      col.position.set(l.x + sx, guideH / 2, l.z - l.d / 2 - 0.14);
      this.courseGroup.add(col);
    }

    const grp = new THREE.Group();
    const platGeo = new THREE.BoxGeometry(l.w, l.h, l.d);
    const platMat = new THREE.MeshStandardMaterial({
      color: 0xfbfcfd,
      roughness: 0.68,
      metalness: 0.06,
    });
    const plat = new THREE.Mesh(platGeo, platMat);
    plat.castShadow = true;
    plat.receiveShadow = true;
    grp.add(plat);

    const stripeGeo = new THREE.BoxGeometry(l.w + 0.02, 0.08, l.d + 0.02);
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xd95d24 });
    const stripe = new THREE.Mesh(stripeGeo, stripeMat);
    stripe.position.y = l.h / 2 - 0.03;
    grp.add(stripe);

    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(platGeo),
      this.sharedEdgeMat
    );
    edges.visible = this.showEdges;
    grp.add(edges);
    this.edgeObjects.push(edges);

    grp.position.set(l.x, l.yStart, l.z);
    this.courseGroup.add(grp);
    return grp;
  }

  private buildSwingAnchorMesh(a: SwingAnchorDef): THREE.Group {
    const grp = new THREE.Group();
    grp.position.set(a.x, a.y, a.z);

    const hubGeo = new THREE.SphereGeometry(0.18, 12, 12);
    const hubMat = new THREE.MeshStandardMaterial({
      color: 0x15181e,
      roughness: 0.28,
      metalness: 0.8,
    });
    grp.add(new THREE.Mesh(hubGeo, hubMat));

    const ringGeo = new THREE.TorusGeometry(0.28, 0.04, 8, 20);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xd95d24 });
    grp.add(new THREE.Mesh(ringGeo, ringMat));

    const barGeo = new THREE.BoxGeometry(0.16, 0.16, 4.0);
    const barMat = new THREE.MeshStandardMaterial({
      color: 0x4b5361,
      roughness: 0.4,
      metalness: 0.72,
    });
    const bar = new THREE.Mesh(barGeo, barMat);
    bar.position.z = -1.2;
    grp.add(bar);

    this.courseGroup.add(grp);
    return grp;
  }

  private buildRampMesh(ramp: RampDef): void {
    const hl = ramp.length / 2;
    const h = ramp.height;
    const d = ramp.dir;

    const shape = new THREE.Shape();
    shape.moveTo(-d * hl, 0);
    shape.lineTo(d * hl, 0);
    shape.lineTo(d * hl, h);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: ramp.width,
      bevelEnabled: false,
    });
    geo.translate(0, 0, -ramp.width / 2);

    const mat = new THREE.MeshStandardMaterial({
      color: 0xf8f9fb,
      roughness: 0.84,
      metalness: 0.02,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(ramp.x, ramp.y, ramp.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.courseGroup.add(mesh);

    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geo),
      this.sharedEdgeMat
    );
    edges.visible = this.showEdges;
    mesh.add(edges);
    this.edgeObjects.push(edges);
  }

  private buildSlopeCurveMesh(curve: SlopeCurveDef): void {
    const zc = curve.zCenter ?? 0;
    const thick = curve.thickness;
    const shape = new THREE.Shape();

    if (thick && thick > 0) {
      // Sculptural floating wavy ribbon with smooth thickness
      for (let i = 0; i <= curve.segments; i++) {
        const x = curve.xMin + ((curve.xMax - curve.xMin) * i) / curve.segments;
        const y = curve.heightAt(x);
        if (i === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
      }
      for (let i = curve.segments; i >= 0; i--) {
        const x = curve.xMin + ((curve.xMax - curve.xMin) * i) / curve.segments;
        shape.lineTo(x, curve.heightAt(x) - thick);
      }
      shape.closePath();
    } else {
      shape.moveTo(curve.xMin, -0.05);
      for (let i = 0; i <= curve.segments; i++) {
        const x = curve.xMin + ((curve.xMax - curve.xMin) * i) / curve.segments;
        shape.lineTo(x, curve.heightAt(x));
      }
      shape.lineTo(curve.xMax, -0.05);
      shape.closePath();
    }

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: curve.zHalf * 2,
      bevelEnabled: false,
    });
    geo.translate(0, 0, zc - curve.zHalf);

    const mat = new THREE.MeshStandardMaterial({
      color: thick ? 0xf2f4f8 : 0xfafbfc,
      roughness: thick ? 0.62 : 0.85,
      metalness: thick ? 0.08 : 0.02,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.courseGroup.add(mesh);

    // Subtle orange centerline runner stripe on wavy ribbons
    if (thick && thick > 0) {
      const stripPts: THREE.Vector3[] = [];
      for (let i = 0; i <= curve.segments; i++) {
        const x = curve.xMin + ((curve.xMax - curve.xMin) * i) / curve.segments;
        stripPts.push(new THREE.Vector3(x, curve.heightAt(x) + 0.025, zc));
      }
      const lineGeo = new THREE.BufferGeometry().setFromPoints(stripPts);
      const lineMat = new THREE.LineBasicMaterial({ color: 0xd95d24 });
      this.courseGroup.add(new THREE.Line(lineGeo, lineMat));
    }

    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geo, 16),
      this.sharedEdgeMat
    );
    edges.visible = this.showEdges;
    mesh.add(edges);
    this.edgeObjects.push(edges);
  }

  private buildCurveTrackMesh(track: CurveTrackDef): void {
    const vecs = track.points.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    const curve = new THREE.CatmullRomCurve3(vecs);

    const segs = 56;
    const hw = track.width / 2;
    const positions: number[] = [];
    const indices: number[] = [];
    const leftPts: THREE.Vector3[] = [];
    const rightPts: THREE.Vector3[] = [];
    const up = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const p = curve.getPointAt(u);
      const t = curve.getTangentAt(u).normalize();
      const side = new THREE.Vector3().crossVectors(up, t).normalize();

      const l = p.clone().addScaledVector(side, hw);
      const r = p.clone().addScaledVector(side, -hw);
      l.y = 0.12;
      r.y = 0.12;
      leftPts.push(l);
      rightPts.push(r);

      positions.push(l.x, l.y, l.z, r.x, r.y, r.z);
      if (i < segs) {
        const a = i * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.courseGroup.add(mesh);

    this.courseGroup.add(
      new THREE.Line(new THREE.BufferGeometry().setFromPoints(leftPts), this.sharedEdgeMat)
    );
    this.courseGroup.add(
      new THREE.Line(new THREE.BufferGeometry().setFromPoints(rightPts), this.sharedEdgeMat)
    );
  }

  public updateAndRender(
    dt: number,
    telemetry: CharacterTelemetry,
    showVectors: boolean
  ): void {
    this.character.update(telemetry, this.currentFloorY);

    if (this.liftMesh && telemetry.activeLiftPos) {
      this.liftMesh.position.set(
        telemetry.activeLiftPos.x,
        telemetry.activeLiftPos.y,
        telemetry.activeLiftPos.z
      );
    }

    if (telemetry.extraLiftPositions) {
      for (const lp of telemetry.extraLiftPositions) {
        const mesh = this.extraLiftMeshes.get(lp.id);
        if (mesh) {
          mesh.position.set(lp.pos.x, lp.pos.y, lp.pos.z);
        }
      }
    }

    if (this.targetOrbMesh) {
      this.targetOrbMesh.rotation.y += dt * 0.45;
    }

    this.effects.update(
      dt,
      telemetry.branches,
      telemetry.rayLines,
      showVectors,
      telemetry.swingActive,
      telemetry.swingAnchor,
      telemetry.position
    );

    const safeDt = Math.min(dt, 0.05);
    if (this.cameraMode === 'follow' && !this.userOrbiting) {
      if (
        this.currentLayout.id === 'chaining_moves' ||
        this.currentLayout.id === 'generated_course'
      ) {
        _targetPos.set(telemetry.position.x + 2.8, Math.max(1.8, telemetry.position.y + 0.65), telemetry.position.z * 0.3);
        _desiredCamPos.set(_targetPos.x - 1.8, _targetPos.y + 3.6, 16.0);
      } else if (
        this.currentLayout.id === 'turn_in_place' ||
        this.currentLayout.id === 'independent_facing' ||
        this.currentLayout.id === 'motion_matching' ||
        this.currentLayout.id === 'carve_turn'
      ) {
        _targetPos.set(
          this.desiredTargetOffset.x + telemetry.position.x * 0.25,
          this.desiredTargetOffset.y,
          this.desiredTargetOffset.z + telemetry.position.z * 0.25
        );
        _desiredCamPos.set(
          _targetPos.x + this.desiredOffset.x,
          _targetPos.y + this.desiredOffset.y,
          _targetPos.z + this.desiredOffset.z
        );
      } else {
        _targetPos.set(
          telemetry.position.x * 0.35 + this.desiredTargetOffset.x * 0.65,
          this.desiredTargetOffset.y + Math.max(0, telemetry.position.y - 2) * 0.22,
          this.desiredTargetOffset.z
        );
        _desiredCamPos.set(
          _targetPos.x + this.desiredOffset.x,
          this.desiredOffset.y,
          this.desiredOffset.z
        );
      }

      const lambda = this.activeTransition ? 4.8 : 6.0;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _desiredCamPos.x, lambda, safeDt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _desiredCamPos.y, lambda, safeDt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _desiredCamPos.z, lambda, safeDt);

      this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, _targetPos.x, lambda, safeDt);
      this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, _targetPos.y, lambda, safeDt);
      this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, _targetPos.z, lambda, safeDt);

      if (this.camera.position.distanceTo(_desiredCamPos) < 0.08) {
        this.activeTransition = false;
      }
    } else if (this.cameraMode === 'side' && !this.userOrbiting) {
      _lookAt.set(telemetry.position.x + 1.0, Math.max(1.5, telemetry.position.y), 0);
      _desiredCamPos.set(_lookAt.x, _lookAt.y + 1.0, 14.2);
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _desiredCamPos.x, 6, safeDt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _desiredCamPos.y, 6, safeDt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _desiredCamPos.z, 6, safeDt);
      this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, _lookAt.x, 6, safeDt);
      this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, _lookAt.y, 6, safeDt);
      this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, _lookAt.z, 6, safeDt);
    }

    if (this.anchorMesh) {
      this.anchorMesh.rotation.z = telemetry.swingActive ? 0.25 : 0;
    }

    this.controls.update();
    if (!this.contextLost) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  public dispose(): void {
    this.clearCourse();
    this.sharedEdgeMat.dispose();
    this.sharedGhostEdgeMat.dispose();
    this.character.dispose();
    this.effects.dispose();
    this.textures.dispose();
    this.controls.dispose();
    this.floorMesh.geometry.dispose();
    (this.floorMesh.material as THREE.Material).dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
