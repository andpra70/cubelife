import { CharacterTelemetry, CourseLayout, DustBurst } from '../physics/types';

interface Puff2D {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  r: number;
}

/**
 * Lightweight architectural 2D Canvas renderer fallback.
 * Matches the monochrome sketch diagram aesthetic and activates automatically
 * if the browser temporarily blocks WebGL context creation.
 */
export class Canvas2DFallbackRenderer {
  public canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private layout: CourseLayout;
  private camX = 0;
  private camY = 2.0;
  private puffs: Puff2D[] = [];
  private showEdges = true;

  constructor(container: HTMLElement, initialLayout: CourseLayout) {
    this.layout = initialLayout;
    this.canvas = document.createElement('canvas');
    this.canvas.style.display = 'block';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.resize(container.clientWidth || 1280, container.clientHeight || 720);
  }

  public loadCourse(layout: CourseLayout): void {
    this.layout = layout;
    this.puffs.length = 0;
    this.camX = layout.spawn.x;
    this.camY = Math.max(2.0, layout.spawn.y + 1.0);
  }

  public setShowEdges(show: boolean): void {
    this.showEdges = show;
  }

  public clearParticles(): void {
    this.puffs.length = 0;
  }

  public spawnBursts(bursts: DustBurst[]): void {
    for (const b of bursts) {
      for (let i = 0; i < b.count; i++) {
        if (this.puffs.length > 60) this.puffs.shift();
        this.puffs.push({
          x: b.x + (Math.random() - 0.5) * 0.4,
          y: b.y + Math.random() * 0.15,
          vx: b.vx + (Math.random() - 0.5) * 1.1,
          vy: b.vy + Math.random() * 0.8,
          age: 0,
          life: 0.45 + Math.random() * 0.25,
          r: 8 + Math.random() * 8,
        });
      }
    }
  }

  public resize(width: number, height: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.max(320, Math.floor(width * dpr));
    this.canvas.height = Math.max(240, Math.floor(height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public updateAndRender(
    dt: number,
    telemetry: CharacterTelemetry,
    showVectors: boolean
  ): void {
    const w = this.canvas.clientWidth || 1280;
    const h = this.canvas.clientHeight || 720;
    const ctx = this.ctx;
    const scale = Math.max(28, Math.min(54, w / 24));

    const targetCamX =
      this.layout.id === 'chaining_moves' || this.layout.id === 'generated_course'
        ? telemetry.position.x + 2.8
        : telemetry.position.x * 0.35;
    const targetCamY = Math.max(1.8, telemetry.position.y * 0.4 + 1.4);
    this.camX += (targetCamX - this.camX) * Math.min(1, dt * 6);
    this.camY += (targetCamY - this.camY) * Math.min(1, dt * 6);

    const sx = (wx: number) => w * 0.5 + (wx - this.camX) * scale;
    const sy = (wy: number) => h * 0.58 - (wy - this.camY) * scale;

    // Background
    ctx.fillStyle = '#eceef1';
    ctx.fillRect(0, 0, w, h);

    // Subtle architectural grid
    ctx.strokeStyle = 'rgba(20,23,28,0.06)';
    ctx.lineWidth = 1;
    const startX = Math.floor(this.camX - w / (2 * scale)) - 1;
    const endX = Math.ceil(this.camX + w / (2 * scale)) + 1;
    for (let gx = startX; gx <= endX; gx += 1) {
      const px = sx(gx);
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();
    }

    // Floor horizon line
    const floorPy = sy(this.layout.floorY);
    ctx.fillStyle = '#e4e7ec';
    ctx.fillRect(0, floorPy, w, h - floorPy);
    ctx.strokeStyle = '#9aa3b2';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, floorPy);
    ctx.lineTo(w, floorPy);
    ctx.stroke();

    // Slope curve hill(s) & wavy ribbons
    const allCurves = [
      ...(this.layout.slopeCurve ? [this.layout.slopeCurve] : []),
      ...(this.layout.slopeCurves ?? []),
    ];
    for (const c of allCurves) {
      ctx.beginPath();
      if (c.thickness && c.thickness > 0) {
        for (let i = 0; i <= c.segments; i++) {
          const x = c.xMin + ((c.xMax - c.xMin) * i) / c.segments;
          if (i === 0) ctx.moveTo(sx(x), sy(c.heightAt(x)));
          else ctx.lineTo(sx(x), sy(c.heightAt(x)));
        }
        for (let i = c.segments; i >= 0; i--) {
          const x = c.xMin + ((c.xMax - c.xMin) * i) / c.segments;
          ctx.lineTo(sx(x), sy(c.heightAt(x) - c.thickness));
        }
      } else {
        ctx.moveTo(sx(c.xMin), sy(this.layout.floorY));
        for (let i = 0; i <= c.segments; i++) {
          const x = c.xMin + ((c.xMax - c.xMin) * i) / c.segments;
          ctx.lineTo(sx(x), sy(c.heightAt(x)));
        }
        ctx.lineTo(sx(c.xMax), sy(this.layout.floorY));
      }
      ctx.closePath();
      ctx.fillStyle = c.thickness ? '#f0f3f8' : '#fafbfc';
      ctx.fill();
      if (this.showEdges) {
        ctx.strokeStyle = c.thickness ? '#d95d24' : '#1f252e';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // Ramps
    for (const r of this.layout.ramps) {
      const hl = r.length * 0.5;
      ctx.beginPath();
      ctx.moveTo(sx(r.x - r.dir * hl), sy(r.y));
      ctx.lineTo(sx(r.x + r.dir * hl), sy(r.y));
      ctx.lineTo(sx(r.x + r.dir * hl), sy(r.y + r.height));
      ctx.closePath();
      ctx.fillStyle = '#fafbfc';
      ctx.fill();
      if (this.showEdges) {
        ctx.strokeStyle = '#1f252e';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // Boxes / rails / overhangs
    for (const b of this.layout.boxes) {
      const x0 = sx(b.x - b.w * 0.5);
      const y0 = sy(b.y + b.h * 0.5);
      const bw = b.w * scale;
      const bh = b.h * scale;
      if (b.isGhost) {
        ctx.fillStyle = 'rgba(217, 93, 36, 0.2)';
        ctx.fillRect(x0, y0, bw, bh);
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = '#d95d24';
        ctx.strokeRect(x0, y0, bw, bh);
        ctx.setLineDash([]);
        continue;
      }
      if (b.kind === 'goal') {
        ctx.fillStyle = '#d95d24';
      } else if (b.kind === 'belt') {
        ctx.fillStyle = '#262d38';
      } else if (b.kind === 'bridge') {
        ctx.fillStyle = '#e6eaf0';
      } else {
        ctx.fillStyle =
          b.kind === 'rail'
            ? b.accent
              ? '#d95d24'
              : '#2b323e'
            : b.accent
              ? '#f4ede7'
              : '#ffffff';
      }
      ctx.fillRect(x0, y0, bw, bh);
      if (b.kind === 'belt') {
        ctx.fillStyle = '#e87b3e';
        for (let sxOff = 6; sxOff < bw - 6; sxOff += 18) {
          ctx.fillRect(x0 + sxOff, y0, 6, 3);
        }
      }
      if (this.showEdges && b.kind !== 'goal') {
        ctx.strokeStyle = '#1f252e';
        ctx.lineWidth = 1.25;
        ctx.strokeRect(x0, y0, bw, bh);
      }
    }

    // Lifts (primary + extras)
    if (this.layout.lift && telemetry.activeLiftPos) {
      const l = this.layout.lift;
      const lp = telemetry.activeLiftPos;
      const x0 = sx(lp.x - l.w * 0.5);
      const y0 = sy(lp.y + l.h * 0.5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x0, y0, l.w * scale, l.h * scale);
      ctx.fillStyle = '#d95d24';
      ctx.fillRect(x0, y0, l.w * scale, 4);
      ctx.strokeStyle = '#1f252e';
      ctx.strokeRect(x0, y0, l.w * scale, l.h * scale);
    }
    if (this.layout.extraLifts && telemetry.extraLiftPositions) {
      for (const lp of telemetry.extraLiftPositions) {
        const def = this.layout.extraLifts.find((d) => d.id === lp.id);
        if (!def) continue;
        const x0 = sx(lp.pos.x - def.w * 0.5);
        const y0 = sy(lp.pos.y + def.h * 0.5);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x0, y0, def.w * scale, def.h * scale);
        ctx.fillStyle = '#d95d24';
        ctx.fillRect(x0, y0, def.w * scale, 4);
        ctx.strokeStyle = '#1f252e';
        ctx.strokeRect(x0, y0, def.w * scale, def.h * scale);
      }
    }

    // Target orb
    if (this.layout.targetOrb) {
      const o = this.layout.targetOrb;
      ctx.beginPath();
      ctx.arc(sx(o.x), sy(o.y), o.radius * scale, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#1f252e';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Swing anchor hubs (extra anchors + active/nearest rope)
    if (this.layout.extraSwings) {
      for (const sw of this.layout.extraSwings) {
        ctx.beginPath();
        ctx.arc(sx(sw.x), sy(sw.y), 5, 0, Math.PI * 2);
        ctx.fillStyle = '#14171c';
        ctx.fill();
      }
    }
    if (telemetry.swingAnchor) {
      const a = telemetry.swingAnchor;
      const endX = telemetry.swingActive ? telemetry.position.x : a.x - 1.5;
      const endY = telemetry.swingActive ? telemetry.position.y + 0.35 : a.y - 3.5;
      ctx.strokeStyle = telemetry.swingActive ? '#d95d24' : '#5c6472';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx(a.x), sy(a.y));
      ctx.lineTo(sx(endX), sy(endY));
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(sx(a.x), sy(a.y), 6, 0, Math.PI * 2);
      ctx.fillStyle = '#14171c';
      ctx.fill();
    }

    // Motion matching dots
    for (const br of telemetry.branches) {
      ctx.fillStyle = br.selected ? '#14171c' : '#adb4c0';
      for (const pt of br.points) {
        ctx.beginPath();
        ctx.arc(sx(pt.x), sy(pt.y), br.selected ? 4 : 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Dust puffs
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.puffs.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const alpha = (1 - p.age / p.life) * 0.38;
      ctx.fillStyle = `rgba(110, 118, 130, ${alpha})`;
      ctx.beginPath();
      ctx.arc(sx(p.x), sy(p.y), p.r * (0.6 + p.age / p.life), 0, Math.PI * 2);
      ctx.fill();
    }

    // Hero character cube
    ctx.save();
    ctx.translate(sx(telemetry.position.x), sy(telemetry.position.y));
    ctx.rotate(-telemetry.pitch);
    const cw = 1.02 * telemetry.squashXZ * scale;
    const ch = 1.02 * telemetry.squashY * scale;
    ctx.fillStyle = '#15181e';
    ctx.fillRect(-cw * 0.5, -ch * 0.5, cw, ch);
    ctx.strokeStyle = '#555e6d';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-cw * 0.5, -ch * 0.5, cw, ch);
    // White directional arrow accent
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cw * 0.25, 0);
    ctx.lineTo(-cw * 0.12, -ch * 0.18);
    ctx.lineTo(-cw * 0.12, ch * 0.18);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Vectors / ray lines
    if (showVectors) {
      for (const r of telemetry.rayLines) {
        ctx.strokeStyle = `#${r.color.toString(16).padStart(6, '0')}`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(sx(r.from.x), sy(r.from.y));
        ctx.lineTo(sx(r.to.x), sy(r.to.y));
        ctx.stroke();
      }
    }
  }

  public dispose(): void {
    this.canvas.remove();
  }
}
