import * as THREE from 'three';

export interface ProceduralTextureSet {
  floorGrid: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Compact crisp 256×256 blueprint grid texture (4× faster upload & bandwidth).
 */
export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const gridCanvas = document.createElement('canvas');
  gridCanvas.width = 256;
  gridCanvas.height = 256;
  const gctx = gridCanvas.getContext('2d')!;
  gctx.fillStyle = '#eceef1';
  gctx.fillRect(0, 0, 256, 256);

  // Fine sub-grid lines
  gctx.strokeStyle = 'rgba(20, 23, 28, 0.07)';
  gctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const p = (i * 256) / 4;
    gctx.beginPath();
    gctx.moveTo(p, 0);
    gctx.lineTo(p, 256);
    gctx.stroke();

    gctx.beginPath();
    gctx.moveTo(0, p);
    gctx.lineTo(256, p);
    gctx.stroke();
  }

  // Major border
  gctx.strokeStyle = 'rgba(20, 23, 28, 0.15)';
  gctx.lineWidth = 1.5;
  gctx.strokeRect(0, 0, 256, 256);

  const floorGrid = new THREE.CanvasTexture(gridCanvas);
  floorGrid.wrapS = THREE.RepeatWrapping;
  floorGrid.wrapT = THREE.RepeatWrapping;
  floorGrid.repeat.set(20, 20);
  floorGrid.colorSpace = THREE.SRGBColorSpace;
  floorGrid.anisotropy = Math.min(4, maxAnisotropy);

  return {
    floorGrid,
    dispose: () => {
      floorGrid.dispose();
    },
  };
}
