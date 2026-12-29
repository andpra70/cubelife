import {
  BoxPropDef,
  CourseLayout,
  GeneratedSegmentHint,
  LiftDef,
  RampDef,
  SegmentType,
  SlopeCurveDef,
  SwingAnchorDef,
} from './types';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type CourseLengthPreset = 'medium' | 'long' | 'epic';

const PRESET_SEGMENTS: Record<CourseLengthPreset, number> = {
  medium: 10,
  long: 15,
  epic: 21,
};

/**
 * Generates a long, cohesive, fully solvable procedural 3D obstacle course
 * chaining together every binding movement component:
 *   - Pavimenti & piattaforme (floor / platforms)
 *   - Mattoni bassi da vault (vault pillars)
 *   - Rampe di lancio (ramp launch)
 *   - Architravi basse (landing slide overhangs)
 *   - Nastri trasportatori (conveyor belts with speed boost)
 *   - Ponti stretti sospesi (narrow bridges)
 *   - Ascensori cinematici mobili (lifts)
 *   - Wall run su pareti verticali (wall runs)
 *   - Rail transfer con estensione coyote fantasma (rails)
 *   - Corde / pendoli (swing ropes)
 *   - Tratti di carve / slalom laterale (carve)
 *   - Arco di traguardo finale (goal)
 */
export function generateArticulatedCourse(
  seed: number = Math.floor(Math.random() * 99999),
  preset: CourseLengthPreset = 'long'
): CourseLayout {
  const rng = mulberry32(seed);
  const segCount = PRESET_SEGMENTS[preset];

  const boxes: BoxPropDef[] = [];
  const ramps: RampDef[] = [];
  const slopeCurves: SlopeCurveDef[] = [];
  const swings: SwingAnchorDef[] = [];
  const lifts: LiftDef[] = [];
  const segments: GeneratedSegmentHint[] = [];

  // Pool guaranteeing EVERY requested movement, jump, acrobatics & wavy ribbon is chained!
  const mandatoryOrder: SegmentType[] = [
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

  const pool: SegmentType[] = [];
  for (let i = 0; i < segCount; i++) {
    if (i < mandatoryOrder.length) {
      pool.push(mandatoryOrder[i]);
    } else {
      pool.push(mandatoryOrder[Math.floor(rng() * mandatoryOrder.length)]);
    }
  }
  // Fisher-Yates shuffle (keep first 2 gentle/accessible)
  for (let i = pool.length - 1; i > 1; i--) {
    const j = Math.floor(rng() * (i - 1)) + 1;
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  let cursorX = -6;
  let cursorY = 0;
  let cursorZ = 0;

  // Starting launch deck
  const startW = 7.0;
  boxes.push({
    id: 'gen_start_deck',
    x: cursorX + startW * 0.5,
    y: cursorY + 0.25,
    z: 0,
    w: startW,
    h: 0.5,
    d: 3.8,
    kind: 'platform',
  });
  cursorY = 0.5;
  cursorX += startW;

  segments.push({
    type: 'floor',
    xStart: -6,
    xEnd: cursorX,
    y: cursorY,
    z: 0,
  });

  for (let idx = 0; idx < pool.length; idx++) {
    const kind = pool[idx];
    const idPrefix = `gen_${idx}_${kind}`;

    switch (kind) {
      case 'belt': {
        // Accelerated conveyor belt leading into a clean floor pad
        const w = 7.4 + rng() * 2.2;
        const speed = 5.2 + rng() * 2.4;
        boxes.push({
          id: `${idPrefix}_slab`,
          x: cursorX + w * 0.5,
          y: cursorY - 0.25,
          z: cursorZ,
          w,
          h: 0.5,
          d: 3.4,
          kind: 'belt',
          accent: true,
          beltSpeed: speed,
        });
        segments.push({
          type: 'belt',
          xStart: cursorX,
          xEnd: cursorX + w,
          y: cursorY,
          z: cursorZ,
        });
        cursorX += w;
        break;
      }

      case 'vault': {
        // Long floor deck with 2 spaced vaulting brick pillars
        const w = 9.5;
        boxes.push({
          id: `${idPrefix}_floor`,
          x: cursorX + w * 0.5,
          y: cursorY - 0.25,
          z: cursorZ,
          w,
          h: 0.5,
          d: 3.6,
          kind: 'platform',
        });
        const b1X = cursorX + 3.0;
        const b2X = cursorX + 6.7;
        boxes.push({
          id: `${idPrefix}_brick1`,
          x: b1X,
          y: cursorY + 0.48,
          z: cursorZ,
          w: 1.3,
          h: 0.96,
          d: 3.0,
          kind: 'pillar',
          accent: true,
        });
        boxes.push({
          id: `${idPrefix}_brick2`,
          x: b2X,
          y: cursorY + 0.44,
          z: cursorZ,
          w: 1.15,
          h: 0.88,
          d: 3.0,
          kind: 'pillar',
        });
        segments.push({
          type: 'vault',
          xStart: cursorX,
          xEnd: cursorX + w,
          y: cursorY,
          z: cursorZ,
          recommendedJump: false,
        });
        cursorX += w;
        break;
      }

      case 'ramp': {
        // Launch ramp + airborne gap + slightly elevated landing deck
        const runW = 2.6;
        boxes.push({
          id: `${idPrefix}_runup`,
          x: cursorX + runW * 0.5,
          y: cursorY - 0.25,
          z: cursorZ,
          w: runW,
          h: 0.5,
          d: 3.6,
          kind: 'platform',
        });
        cursorX += runW;

        const rampL = 4.4;
        const rampH = 1.9 + rng() * 0.55;
        ramps.push({
          id: `${idPrefix}_wedge`,
          x: cursorX + rampL * 0.5,
          y: cursorY,
          z: cursorZ,
          length: rampL,
          height: rampH,
          width: 3.4,
          dir: 1,
        });
        cursorX += rampL;

        const gap = 3.0 + rng() * 1.1;
        const nextY = Math.max(0.5, Math.min(3.2, cursorY + 0.7));
        segments.push({
          type: 'ramp',
          xStart: cursorX - rampL,
          xEnd: cursorX + gap,
          y: nextY,
          z: cursorZ,
          recommendedJump: true,
        });
        cursorX += gap;

        const landW = 5.4;
        boxes.push({
          id: `${idPrefix}_land`,
          x: cursorX + landW * 0.5,
          y: nextY - 0.25,
          z: cursorZ,
          w: landW,
          h: 0.5,
          d: 3.6,
          kind: 'platform',
        });
        cursorY = nextY;
        cursorX += landW;
        break;
      }

      case 'overhang': {
        // Landing-slide deck beneath a crisp low overhang gate
        const w = 8.4;
        boxes.push({
          id: `${idPrefix}_floor`,
          x: cursorX + w * 0.5,
          y: cursorY - 0.25,
          z: cursorZ,
          w,
          h: 0.5,
          d: 3.6,
          kind: 'platform',
        });
        boxes.push({
          id: `${idPrefix}_gate`,
          x: cursorX + w * 0.52,
          y: cursorY + 1.9,
          z: cursorZ,
          w: 3.8,
          h: 2.55,
          d: 3.8,
          kind: 'overhang',
          accent: true,
        });
        segments.push({
          type: 'overhang',
          xStart: cursorX,
          xEnd: cursorX + w,
          y: cursorY,
          z: cursorZ,
          recommendedSlide: true,
        });
        cursorX += w;
        break;
      }

      case 'bridge': {
        // Elevated narrow suspended bridge with gap entry
        const gap = 2.1;
        cursorX += gap;
        const w = 8.8;
        boxes.push({
          id: `${idPrefix}_deck`,
          x: cursorX + w * 0.5,
          y: cursorY - 0.16,
          z: cursorZ,
          w,
          h: 0.32,
          d: 1.9,
          kind: 'bridge',
        });
        // Small curb markers at start and end
        boxes.push({
          id: `${idPrefix}_curb_end`,
          x: cursorX + w - 0.35,
          y: cursorY + 0.03,
          z: cursorZ,
          w: 0.5,
          h: 0.06,
          d: 1.9,
          kind: 'curb',
          accent: true,
        });
        segments.push({
          type: 'bridge',
          xStart: cursorX - gap,
          xEnd: cursorX + w,
          y: cursorY,
          z: cursorZ,
          recommendedJump: true,
        });
        cursorX += w;
        break;
      }

      case 'rail': {
        // Pair of elevated grind rails with coyote-time ghost extension
        const r1W = 5.4;
        const r2W = 5.6;
        const railY = cursorY + 0.34;
        boxes.push({
          id: `${idPrefix}_r1`,
          x: cursorX + r1W * 0.5,
          y: railY - 0.17,
          z: cursorZ,
          w: r1W,
          h: 0.34,
          d: 0.48,
          kind: 'rail',
        });
        boxes.push({
          id: `${idPrefix}_r1_ghost`,
          x: cursorX + r1W + 0.85,
          y: railY - 0.15,
          z: cursorZ,
          w: 1.7,
          h: 0.3,
          d: 0.4,
          kind: 'rail',
          isGhost: true,
        });
        const rGap = 2.6;
        const rail2Y = railY + 0.25;
        boxes.push({
          id: `${idPrefix}_r2`,
          x: cursorX + r1W + rGap + r2W * 0.5,
          y: rail2Y - 0.17,
          z: cursorZ,
          w: r2W,
          h: 0.34,
          d: 0.48,
          kind: 'rail',
          accent: true,
        });
        // Small support posts beneath rails
        for (const px of [
          cursorX + 0.9,
          cursorX + r1W - 0.6,
          cursorX + r1W + rGap + 0.8,
          cursorX + r1W + rGap + r2W - 0.8,
        ]) {
          boxes.push({
            id: `${idPrefix}_sup_${px.toFixed(1)}`,
            x: px,
            y: Math.max(0.4, railY * 0.5 - 0.1),
            z: cursorZ,
            w: 0.26,
            h: Math.max(0.8, railY),
            d: 0.26,
            kind: 'pillar',
          });
        }
        segments.push({
          type: 'rail',
          xStart: cursorX,
          xEnd: cursorX + r1W + rGap + r2W,
          y: rail2Y,
          z: cursorZ,
          recommendedJump: true,
        });
        cursorX += r1W + rGap + r2W + 1.2;
        cursorY = Math.max(0.5, rail2Y - 0.2);

        // Landing pad after rails
        const padW = 4.2;
        boxes.push({
          id: `${idPrefix}_exit`,
          x: cursorX + padW * 0.5,
          y: cursorY - 0.25,
          z: cursorZ,
          w: padW,
          h: 0.5,
          d: 3.4,
          kind: 'platform',
        });
        cursorX += padW;
        break;
      }

      case 'lift': {
        // Kinematic oscillating elevator leading up to a raised ledge
        const lw = 3.8;
        const yLow = cursorY;
        const yHigh = Math.min(3.8, cursorY + 2.0);
        const liftDef: LiftDef = {
          id: `${idPrefix}_lift`,
          x: cursorX + lw * 0.5 + 0.45,
          yStart: yLow - 0.24,
          yEnd: yHigh - 0.24,
          z: cursorZ,
          w: lw,
          h: 0.48,
          d: 3.4,
          speed: 1.15 + rng() * 0.25,
        };
        lifts.push(liftDef);
        segments.push({
          type: 'lift',
          xStart: cursorX,
          xEnd: cursorX + lw + 1.9,
          y: yHigh,
          z: cursorZ,
          recommendedJump: true,
        });
        cursorX += lw + 1.9;
        const upperW = 5.0;
        boxes.push({
          id: `${idPrefix}_upper`,
          x: cursorX + upperW * 0.5,
          y: yHigh - 0.25,
          z: cursorZ,
          w: upperW,
          h: 0.5,
          d: 3.4,
          kind: 'platform',
          accent: true,
        });
        cursorY = yHigh;
        cursorX += upperW;
        break;
      }

      case 'wall_run': {
        // Pure vertical wall-run corridor spanning the chasm (zero lower floor pad!)
        const wrLen = 7.8;
        boxes.push({
          id: `${idPrefix}_wall`,
          x: cursorX + wrLen * 0.5 + 0.6,
          y: cursorY + 1.9,
          z: cursorZ - 1.08,
          w: wrLen,
          h: 4.5,
          d: 0.56,
          kind: 'wall',
          accent: true,
        });
        segments.push({
          type: 'wall_run',
          xStart: cursorX,
          xEnd: cursorX + wrLen + 1.2,
          y: cursorY,
          z: cursorZ - 0.22,
          recommendedJump: true,
        });
        cursorX += wrLen + 1.2;
        const padW = 4.8;
        boxes.push({
          id: `${idPrefix}_land`,
          x: cursorX + padW * 0.5,
          y: cursorY - 0.25,
          z: cursorZ,
          w: padW,
          h: 0.5,
          d: 3.6,
          kind: 'platform',
        });
        cursorX += padW;
        break;
      }

      case 'swing': {
        // Pendulum grapple rope over a scenic chasm
        const gapW = 8.4;
        const anchor: SwingAnchorDef = {
          x: cursorX + gapW * 0.5,
          y: cursorY + 4.4,
          z: cursorZ,
          ropeLength: 3.45,
        };
        swings.push(anchor);
        segments.push({
          type: 'swing',
          xStart: cursorX,
          xEnd: cursorX + gapW,
          y: cursorY,
          z: cursorZ,
          recommendedSwing: true,
          recommendedJump: true,
        });
        cursorX += gapW;
        const landW = 5.2;
        boxes.push({
          id: `${idPrefix}_land`,
          x: cursorX + landW * 0.5,
          y: cursorY - 0.25,
          z: cursorZ,
          w: landW,
          h: 0.5,
          d: 3.6,
          kind: 'platform',
          accent: true,
        });
        cursorX += landW;
        break;
      }

      case 'slope_ribbon': {
        // Long undulating elevated ribbon for smooth Slope Alignment pitch tracking
        const ribbonLen = 14.0 + rng() * 3.0;
        const x0 = cursorX;
        const x1 = cursorX + ribbonLen;
        const baseY = cursorY;
        const zCenter = cursorZ;
        const amp = 0.85 + rng() * 0.45;
        const waves = 2; // smooth crests and valleys ending exactly flush at baseY
        slopeCurves.push({
          xMin: x0,
          xMax: x1,
          zHalf: 1.55,
          zCenter,
          thickness: 0.42,
          segments: 28,
          heightAt: (x: number) => {
            const u = Math.max(0, Math.min(1, (x - x0) / ribbonLen));
            const env = Math.sin(u * Math.PI); // 0 at both ends for seamless join
            return baseY + Math.sin(u * Math.PI * 2 * waves) * amp * env + env * 0.35;
          },
        });
        segments.push({
          type: 'slope_ribbon',
          xStart: x0,
          xEnd: x1,
          y: baseY,
          z: zCenter,
        });
        cursorX = x1;
        break;
      }

      case 'quick_turn': {
        // High-tempo alternating lateral switchback pads requiring crisp responsive turns
        const steps = 3;
        const padW = 3.8;
        const gap = 0.5;
        let zCur = cursorZ;
        for (let s = 0; s < steps; s++) {
          const zNext = s % 2 === 0 ? (zCur >= 0 ? -1.6 : 1.6) : 0;
          boxes.push({
            id: `${idPrefix}_p${s}`,
            x: cursorX + padW * 0.5,
            y: cursorY - 0.22,
            z: zNext,
            w: padW,
            h: 0.44,
            d: 2.35,
            kind: 'platform',
            accent: s % 2 === 0,
          });
          boxes.push({
            id: `${idPrefix}_curb${s}`,
            x: cursorX + padW - 0.25,
            y: cursorY + 0.04,
            z: zNext,
            w: 0.35,
            h: 0.08,
            d: 2.35,
            kind: 'curb',
            accent: true,
          });
          segments.push({
            type: 'quick_turn',
            xStart: cursorX,
            xEnd: cursorX + padW + gap,
            y: cursorY,
            z: zNext,
          });
          cursorX += padW + gap;
          zCur = zNext;
        }
        cursorZ = zCur;
        break;
      }

      case 'air_steer': {
        // Floating stepping islands offset in Z requiring mid-air steering without losing forward speed
        const islands = 3;
        const islW = 3.2;
        const gap = 2.0;
        let zCur = cursorZ;
        for (let s = 0; s < islands; s++) {
          cursorX += gap;
          const zTarget = s === islands - 1 ? 0 : s % 2 === 0 ? 1.55 : -1.55;
          boxes.push({
            id: `${idPrefix}_isl${s}`,
            x: cursorX + islW * 0.5,
            y: cursorY - 0.22,
            z: zTarget,
            w: islW,
            h: 0.44,
            d: 2.25,
            kind: 'bridge',
            accent: s % 2 === 1,
          });
          segments.push({
            type: 'air_steer',
            xStart: cursorX - gap,
            xEnd: cursorX + islW,
            y: cursorY,
            z: zTarget,
            recommendedJump: true,
          });
          cursorX += islW;
          zCur = zTarget;
        }
        cursorZ = zCur;
        break;
      }

      case 'jump_chain': {
        // Chained jump medley: low short-hop deck -> tall step -> slide-jump gap -> landing
        const pad1W = 3.6;
        boxes.push({
          id: `${idPrefix}_start`,
          x: cursorX + pad1W * 0.5,
          y: cursorY - 0.25,
          z: cursorZ,
          w: pad1W,
          h: 0.5,
          d: 3.3,
          kind: 'platform',
        });
        cursorX += pad1W + 1.8;

        const stepY = Math.min(3.1, cursorY + 0.85);
        const pad2W = 4.2;
        boxes.push({
          id: `${idPrefix}_mid`,
          x: cursorX + pad2W * 0.5,
          y: stepY - 0.25,
          z: cursorZ,
          w: pad2W,
          h: 0.5,
          d: 3.3,
          kind: 'platform',
          accent: true,
        });
        segments.push({
          type: 'jump_chain',
          xStart: cursorX - pad1W - 1.8,
          xEnd: cursorX + pad2W,
          y: stepY,
          z: cursorZ,
          recommendedJump: true,
        });
        cursorX += pad2W + 2.2;

        const highY = Math.min(3.6, stepY + 0.65);
        const pad3W = 4.4;
        boxes.push({
          id: `${idPrefix}_high`,
          x: cursorX + pad3W * 0.5,
          y: highY - 0.25,
          z: cursorZ,
          w: pad3W,
          h: 0.5,
          d: 3.3,
          kind: 'platform',
        });
        segments.push({
          type: 'jump_chain',
          xStart: cursorX - 2.2,
          xEnd: cursorX + pad3W,
          y: highY,
          z: cursorZ,
          recommendedJump: true,
        });
        cursorY = highY;
        cursorX += pad3W;
        break;
      }

      case 'acrobatics': {
        // Signature chained stunt combo: ramp launch -> landing-slide low gate -> vault brick -> rail exit!
        const rampL = 3.8;
        const rampH = 1.65;
        ramps.push({
          id: `${idPrefix}_ramp`,
          x: cursorX + rampL * 0.5,
          y: cursorY,
          z: cursorZ,
          length: rampL,
          height: rampH,
          width: 3.4,
          dir: 1,
        });
        cursorX += rampL + 2.3;

        const landW = 9.0;
        boxes.push({
          id: `${idPrefix}_deck`,
          x: cursorX + landW * 0.5,
          y: cursorY - 0.25,
          z: cursorZ,
          w: landW,
          h: 0.5,
          d: 3.6,
          kind: 'platform',
          accent: true,
        });
        // Low overhang requiring landing slide right on arrival
        boxes.push({
          id: `${idPrefix}_gate`,
          x: cursorX + 2.6,
          y: cursorY + 1.9,
          z: cursorZ,
          w: 3.2,
          h: 2.55,
          d: 3.8,
          kind: 'overhang',
          accent: true,
        });
        // Vault block right after exiting the low gate
        boxes.push({
          id: `${idPrefix}_vault`,
          x: cursorX + 6.9,
          y: cursorY + 0.45,
          z: cursorZ,
          w: 1.2,
          h: 0.9,
          d: 3.0,
          kind: 'pillar',
        });
        segments.push({
          type: 'acrobatics',
          xStart: cursorX - rampL - 2.3,
          xEnd: cursorX + 5.2,
          y: cursorY,
          z: cursorZ,
          recommendedSlide: true,
          recommendedJump: true,
        });
        segments.push({
          type: 'acrobatics',
          xStart: cursorX + 5.2,
          xEnd: cursorX + landW,
          y: cursorY,
          z: cursorZ,
        });
        cursorX += landW;
        break;
      }

      case 'carve':
      default: {
        // S-slalom curved bridge section inviting banked carving turns
        const segW = 3.2;
        const zShift = cursorZ > 0 ? -1.4 : 1.4;
        boxes.push({
          id: `${idPrefix}_a`,
          x: cursorX + segW * 0.5,
          y: cursorY - 0.2,
          z: cursorZ + zShift * 0.35,
          w: segW + 0.6,
          h: 0.4,
          d: 3.2,
          kind: 'bridge',
        });
        boxes.push({
          id: `${idPrefix}_b`,
          x: cursorX + segW * 1.5,
          y: cursorY - 0.2,
          z: cursorZ + zShift * 0.85,
          w: segW + 0.6,
          h: 0.4,
          d: 3.2,
          kind: 'bridge',
        });
        boxes.push({
          id: `${idPrefix}_c`,
          x: cursorX + segW * 2.5,
          y: cursorY - 0.2,
          z: cursorZ,
          w: segW + 0.6,
          h: 0.4,
          d: 3.2,
          kind: 'bridge',
        });
        segments.push({
          type: 'carve',
          xStart: cursorX,
          xEnd: cursorX + segW * 3,
          y: cursorY,
          z: cursorZ + zShift * 0.5,
        });
        cursorX += segW * 3;
        break;
      }
    }
  }

  // Final finish deck + crisp Goal Arch
  const finishW = 7.2;
  const goalX = cursorX + 3.2;
  boxes.push({
    id: 'gen_finish_deck',
    x: cursorX + finishW * 0.5,
    y: cursorY - 0.25,
    z: 0,
    w: finishW,
    h: 0.5,
    d: 4.2,
    kind: 'platform',
    accent: true,
  });
  boxes.push({
    id: 'gen_goal_arch_l',
    x: goalX,
    y: cursorY + 1.55,
    z: -1.75,
    w: 0.32,
    h: 3.1,
    d: 0.32,
    kind: 'goal',
    accent: true,
  });
  boxes.push({
    id: 'gen_goal_arch_r',
    x: goalX,
    y: cursorY + 1.55,
    z: 1.75,
    w: 0.32,
    h: 3.1,
    d: 0.32,
    kind: 'goal',
    accent: true,
  });
  boxes.push({
    id: 'gen_goal_arch_top',
    x: goalX,
    y: cursorY + 3.05,
    z: 0,
    w: 0.4,
    h: 0.38,
    d: 3.82,
    kind: 'goal',
    accent: true,
  });

  segments.push({
    type: 'goal',
    xStart: goalX - 1,
    xEnd: goalX + 2,
    y: cursorY,
    z: 0,
  });

  return {
    id: 'generated_course',
    spawn: { x: -4.2, y: 1.05, z: 0 },
    spawnYaw: Math.PI / 2,
    boxes,
    ramps,
    slopeCurves,
    swingAnchor: swings[0],
    extraSwings: swings.slice(1),
    lift: lifts[0],
    extraLifts: lifts.slice(1),
    segments,
    goalX,
    seed,
    hasFloorGrid: true,
    floorY: 0,
    demoLoopDuration: 36,
    cameraHint: { offset: [0, 4.8, 16.2], target: [2.0, 2.0, 0] },
  };
}

/**
 * Returns the nearest upcoming segment hint ahead of position x
 * for the neural agent's sensor vector.
 */
export function senseUpcomingSegment(
  layout: CourseLayout,
  x: number
): GeneratedSegmentHint | null {
  const segs = layout.segments;
  if (!segs || segs.length === 0) return null;
  for (let i = 0; i < segs.length; i++) {
    if (segs[i].xEnd >= x - 0.5) return segs[i];
  }
  return segs[segs.length - 1];
}
