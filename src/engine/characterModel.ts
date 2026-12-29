import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CharacterTelemetry } from '../physics/types';

export interface CharacterRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  topArrowGroup: THREE.Group;
  shadowDisc: THREE.Mesh;
  update: (telemetry: CharacterTelemetry, floorY: number) => void;
  dispose: () => void;
}

const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

/**
 * Lightweight, composite procedural character rig honoring the iconic
 * matte-black cube with white directional arrow from the reference board.
 */
export function createCharacterRig(): CharacterRig {
  const disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];

  const root = new THREE.Group();
  root.name = 'kinetic_character_root';

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // 1. Primary bevelled obsidian hull (low segment count for fast rendering)
  const hullGeo = new RoundedBoxGeometry(1.02, 1.02, 1.02, 2, 0.08);
  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x15181e,
    roughness: 0.44,
    metalness: 0.16,
  });
  const hull = new THREE.Mesh(hullGeo, hullMat);
  hull.castShadow = true;
  hull.receiveShadow = true;
  bodyGroup.add(hull);
  disposables.push(hullGeo, hullMat);

  // 2. Crisp architectural edge lines
  const boxEdgeSource = new THREE.BoxGeometry(1.032, 1.032, 1.032);
  const edgeGeo = new THREE.EdgesGeometry(boxEdgeSource);
  boxEdgeSource.dispose();
  const edgeMat = new THREE.LineBasicMaterial({
    color: 0x5d6778,
    transparent: true,
    opacity: 0.38,
  });
  bodyGroup.add(new THREE.LineSegments(edgeGeo, edgeMat));
  disposables.push(edgeGeo, edgeMat);

  // 3. Recessed top mounting plate
  const plateGeo = new THREE.BoxGeometry(0.76, 0.035, 0.76);
  const plateMat = new THREE.MeshStandardMaterial({
    color: 0x0e1014,
    roughness: 0.85,
    metalness: 0.1,
  });
  const topPlate = new THREE.Mesh(plateGeo, plateMat);
  topPlate.position.y = 0.505;
  bodyGroup.add(topPlate);
  disposables.push(plateGeo, plateMat);

  // 4. White directional chevron/arrow plate (independent facing lock!)
  const topArrowGroup = new THREE.Group();
  topArrowGroup.position.y = 0.525;
  bodyGroup.add(topArrowGroup);

  const arrowShape = new THREE.Shape();
  arrowShape.moveTo(0, 0.28);
  arrowShape.lineTo(0.24, -0.2);
  arrowShape.lineTo(0, -0.1);
  arrowShape.lineTo(-0.24, -0.2);
  arrowShape.closePath();

  const arrowGeo = new THREE.ExtrudeGeometry(arrowShape, {
    depth: 0.03,
    bevelEnabled: false,
  });
  arrowGeo.rotateX(Math.PI / 2);
  const arrowMat = new THREE.MeshStandardMaterial({
    color: 0xf7f8fa,
    roughness: 0.3,
    metalness: 0.05,
    emissive: 0xffffff,
    emissiveIntensity: 0.1,
  });
  const arrowMesh = new THREE.Mesh(arrowGeo, arrowMat);
  arrowMesh.position.y = 0.015;
  topArrowGroup.add(arrowMesh);
  disposables.push(arrowGeo, arrowMat);

  // 5. Brushed steel equatorial gimbal seam
  const bandGeo = new THREE.BoxGeometry(1.04, 0.05, 1.04);
  const bandMat = new THREE.MeshStandardMaterial({
    color: 0x333b4a,
    roughness: 0.3,
    metalness: 0.78,
  });
  const band = new THREE.Mesh(bandGeo, bandMat);
  band.position.y = -0.12;
  bodyGroup.add(band);
  disposables.push(bandGeo, bandMat);

  // 6. Front visor / direction slit (amber accent on active moves)
  const visorGeo = new THREE.BoxGeometry(0.56, 0.11, 0.05);
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0xf3f4f6,
    emissive: 0xd95d24,
    emissiveIntensity: 0.16,
    roughness: 0.2,
    metalness: 0.2,
  });
  const visor = new THREE.Mesh(visorGeo, visorMat);
  visor.position.set(0, 0.14, 0.5);
  bodyGroup.add(visor);
  disposables.push(visorGeo, visorMat);

  // 7. Twin underside low-friction slide skids
  const skidGeo = new THREE.BoxGeometry(0.18, 0.04, 0.82);
  const skidMat = new THREE.MeshStandardMaterial({
    color: 0x7b8494,
    roughness: 0.28,
    metalness: 0.8,
  });
  const skidL = new THREE.Mesh(skidGeo, skidMat);
  skidL.position.set(-0.28, -0.5, 0);
  const skidR = new THREE.Mesh(skidGeo, skidMat);
  skidR.position.set(0.28, -0.5, 0);
  bodyGroup.add(skidL, skidR);
  disposables.push(skidGeo, skidMat);

  // Soft radial contact shadow disc
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 64;
  shadowCanvas.height = 64;
  const sctx = shadowCanvas.getContext('2d')!;
  const grad = sctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(15, 18, 24, 0.42)');
  grad.addColorStop(0.55, 'rgba(15, 18, 24, 0.14)');
  grad.addColorStop(1, 'rgba(15, 18, 24, 0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 64, 64);
  const shadowTex = new THREE.CanvasTexture(shadowCanvas);

  const shadowGeo = new THREE.PlaneGeometry(1.7, 1.7);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.62,
  });
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  disposables.push(shadowTex, shadowGeo, shadowMat);

  function update(t: CharacterTelemetry, floorY: number): void {
    root.position.set(t.position.x, t.position.y, t.position.z);

    bodyGroup.position.set(t.weightShiftX, t.weightShiftZ, 0);
    _euler.set(t.pitch, t.yaw, t.roll, 'YXZ');
    bodyGroup.rotation.copy(_euler);
    bodyGroup.scale.set(t.squashXZ, t.squashY, t.squashXZ);

    topArrowGroup.rotation.y = t.facingYaw - t.yaw;

    const isSpecial =
      t.state !== 'idle' &&
      t.state !== 'walk' &&
      t.state !== 'run' &&
      t.state !== 'jump';
    visorMat.emissiveIntensity = isSpecial || t.facingLocked ? 1.05 : 0.14;
    visorMat.color.setHex(isSpecial || t.facingLocked ? 0xffb27d : 0xf3f4f6);

    const heightAboveFloor = Math.max(0, t.position.y - 0.51 * t.squashY - floorY);
    const scale = 1 + heightAboveFloor * 0.18;
    shadowDisc.position.set(t.position.x, floorY + 0.025, t.position.z);
    shadowDisc.scale.set(scale, 1, scale);
    shadowMat.opacity = Math.max(0.08, 0.62 - heightAboveFloor * 0.12);
  }

  return {
    root,
    bodyGroup,
    topArrowGroup,
    shadowDisc,
    update,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
