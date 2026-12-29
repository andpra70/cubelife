import { CourseLayout, MechanicId, Vec3 } from './types';
import { generateArticulatedCourse } from './levelGenerator';

function makeSlopeHeightFn() {
  return (x: number): number => {
    const t = (x + 11) / 22; // 0..1 across hill span
    const envelope = Math.sin(Math.PI * Math.max(0, Math.min(1, t)));
    return (
      envelope *
      (1.35 + 1.05 * Math.sin(x * 0.42 + 0.35) + 0.35 * Math.cos(x * 0.85))
    );
  };
}

function makeCarvePoints(): Vec3[] {
  const pts: Vec3[] = [];
  const count = 48;
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const x = -11 + t * 22;
    const z = Math.sin(t * Math.PI * 2) * 3.8;
    const y = 0.0;
    pts.push({ x, y, z });
  }
  return pts;
}

export function buildCourseLayout(id: MechanicId): CourseLayout {
  switch (id) {
    case 'turn_in_place':
      return {
        id,
        spawn: { x: 0, y: 0.55, z: 0 },
        spawnYaw: 0,
        boxes: [],
        ramps: [],
        hasFloorGrid: true,
        floorY: 0,
        demoLoopDuration: 5.4,
        cameraHint: { offset: [4.2, 3.2, 4.6], target: [0, 0.55, 0] },
      };

    case 'motion_matching':
      return {
        id,
        spawn: { x: 0, y: 0.55, z: 5.5 },
        spawnYaw: Math.PI,
        boxes: [],
        ramps: [],
        hasFloorGrid: true,
        floorY: 0,
        demoLoopDuration: 6.5,
        cameraHint: { offset: [0, 5.8, 11.2], target: [0, 0.6, -1.5] },
      };

    case 'slope_alignment':
      return {
        id,
        spawn: { x: -8.5, y: 1.5, z: 0 },
        spawnYaw: Math.PI / 2,
        boxes: [],
        ramps: [],
        slopeCurve: {
          xMin: -11,
          xMax: 11,
          zHalf: 3.2,
          segments: 44,
          heightAt: makeSlopeHeightFn(),
        },
        hasFloorGrid: true,
        floorY: -0.02,
        demoLoopDuration: 7.2,
        cameraHint: { offset: [0, 3.8, 12.2], target: [0, 1.3, 0] },
      };

    case 'independent_facing':
      return {
        id,
        spawn: { x: -3.2, y: 0.55, z: 1.5 },
        spawnYaw: Math.atan2(3.2, -1.5),
        boxes: [],
        ramps: [],
        targetOrb: { x: 0, y: 0.72, z: 0, radius: 0.52 },
        hasFloorGrid: true,
        floorY: 0,
        showTargetRing: true,
        demoLoopDuration: 7.5,
        cameraHint: { offset: [0, 5.6, 8.6], target: [0, 0.6, 0] },
      };

    case 'analog_speed':
      return {
        id,
        spawn: { x: -5.2, y: 0.95, z: 0 },
        spawnYaw: Math.PI / 2,
        boxes: [
          {
            id: 'narrow_plank',
            x: 0,
            y: 0.25,
            z: 0,
            w: 12.4,
            h: 0.5,
            d: 2.2,
            kind: 'platform',
          },
          {
            id: 'edge_marker',
            x: 5.9,
            y: 0.52,
            z: 0,
            w: 0.45,
            h: 0.06,
            d: 2.2,
            kind: 'curb',
            accent: true,
          },
        ],
        ramps: [],
        hasFloorGrid: true,
        floorY: 0,
        demoLoopDuration: 7.0,
        cameraHint: { offset: [2.4, 3.8, 9.8], target: [0.4, 0.75, 0] },
      };

    case 'quick_turns':
      return {
        id,
        spawn: { x: -4.8, y: 0.55, z: 0 },
        spawnYaw: Math.PI / 2,
        boxes: [],
        ramps: [],
        hasFloorGrid: true,
        floorY: 0,
        demoLoopDuration: 5.6,
        cameraHint: { offset: [0, 4.1, 10.6], target: [0, 0.6, 0] },
      };

    case 'air_steering':
      return {
        id,
        spawn: { x: -5.4, y: 2.1, z: 0 },
        spawnYaw: Math.PI / 2,
        boxes: [
          {
            id: 'air_left',
            x: -5.6,
            y: 0.75,
            z: 0,
            w: 4.8,
            h: 1.5,
            d: 3.4,
            kind: 'platform',
          },
          {
            id: 'air_right',
            x: 5.6,
            y: 0.75,
            z: 1.2,
            w: 4.8,
            h: 1.5,
            d: 3.4,
            kind: 'platform',
          },
          {
            id: 'air_right_alt',
            x: 5.6,
            y: 0.75,
            z: -2.6,
            w: 3.6,
            h: 1.5,
            d: 2.2,
            kind: 'curb',
          },
        ],
        ramps: [],
        hasFloorGrid: true,
        floorY: -0.02,
        demoLoopDuration: 5.8,
        cameraHint: { offset: [1.5, 5.2, 12.2], target: [0.2, 1.3, 0.2] },
      };

    case 'running_start':
      return {
        id,
        spawn: { x: -8.0, y: 1.25, z: 0 },
        spawnYaw: Math.PI / 2,
        boxes: [
          {
            id: 'run_left',
            x: -6.4,
            y: 0.35,
            z: 0,
            w: 5.8,
            h: 0.7,
            d: 3.2,
            kind: 'platform',
          },
          {
            id: 'run_right',
            x: 6.4,
            y: 0.35,
            z: 0,
            w: 5.8,
            h: 0.7,
            d: 3.2,
            kind: 'platform',
          },
        ],
        ramps: [],
        hasFloorGrid: true,
        floorY: -0.02,
        demoLoopDuration: 5.6,
        cameraHint: { offset: [0, 3.8, 12.6], target: [0, 1.4, 0] },
      };

    case 'pivot_jump':
      return {
        id,
        spawn: { x: -4.2, y: 0.55, z: 0 },
        spawnYaw: Math.PI / 2,
        boxes: [
          {
            id: 'pivot_high_ledge',
            x: -3.2,
            y: 2.2,
            z: 0,
            w: 3.0,
            h: 0.45,
            d: 2.8,
            kind: 'platform',
          },
        ],
        ramps: [],
        hasFloorGrid: true,
        floorY: 0,
        demoLoopDuration: 5.8,
        cameraHint: { offset: [0, 3.9, 11.4], target: [0, 1.4, 0] },
      };

    case 'jump_chaining':
      return {
        id,
        spawn: { x: -7.5, y: 0.55, z: 0 },
        spawnYaw: Math.PI / 2,
        boxes: [
          {
            id: 'chain_step_1',
            x: 6.2,
            y: 2.4,
            z: 0,
            w: 3.6,
            h: 0.5,
            d: 3.0,
            kind: 'platform',
          },
          {
            id: 'chain_marker_1',
            x: -3.8,
            y: 0.03,
            z: 0,
            w: 1.4,
            h: 0.06,
            d: 2.4,
            kind: 'curb',
            accent: true,
          },
          {
            id: 'chain_marker_2',
            x: -0.4,
            y: 0.03,
            z: 0,
            w: 1.4,
            h: 0.06,
            d: 2.4,
            kind: 'curb',
            accent: true,
          },
          {
            id: 'chain_marker_3',
            x: 2.8,
            y: 0.03,
            z: 0,
            w: 1.4,
            h: 0.06,
            d: 2.4,
            kind: 'curb',
            accent: true,
          },
        ],
        ramps: [],
        hasFloorGrid: true,
        floorY: 0,
        demoLoopDuration: 6.2,
        cameraHint: { offset: [0, 4.2, 12.6], target: [0, 1.8, 0] },
      };

    case 'hold_for_height':
      return {
        id,
        spawn: { x: -6.2, y: 0.55, z: 0 },
        spawnYaw: Math.PI / 2,
        boxes: [
          {
            id: 'short_pillar',
            x: -2.2,
            y: 0.55,
            z: 0,
            w: 1.0,
            h: 1.1,
            d: 2.6,
            kind: 'pillar',
          },
          {
            id: 'tall_pillar',
            x: 2.6,
            y: 1.45,
            z: 0,
            w: 1.0,
            h: 2.9,
            d: 2.6,
            kind: 'pillar',
            accent: true,
          },
        ],
        ramps: [],
        hasFloorGrid: true,
        floorY: 0,
        demoLoopDuration: 6.6,
        cameraHint: { offset: [0, 4.0, 12.4], target: [0, 1.7, 0] },
      };

    case 'slide_jump':
      return {
        id,
        spawn: { x: -7.8, y: 1.5, z: 0 },
        spawnYaw: Math.PI / 2,
        boxes: [
          {
            id: 'slide_left',
            x: -5.4,
            y: 0.5,
            z: 0,
            w: 7.2,
            h: 1.0,
            d: 3.0,
            kind: 'platform',
          },
          {
            id: 'slide_right',
            x: 6.6,
            y: 0.5,
            z: 0,
            w: 5.0,
            h: 1.0,
            d: 3.0,
            kind: 'platform',
          },
        ],
        ramps: [],
        hasFloorGrid: true,
        floorY: -0.02,
        demoLoopDuration: 5.8,
        cameraHint: { offset: [0, 3.6, 12.2], target: [0.2, 1.3, 0] },
      };

    case 'dive_roll':
      return {
        id,
        spawn: { x: -6.8, y: 2.7, z: 0 },
        spawnYaw: Math.PI / 2,
        boxes: [
          {
            id: 'dive_start',
            x: -6.5,
            y: 1.1,
            z: 0,
            w: 4.2,
            h: 2.2,
            d: 3.0,
            kind: 'platform',
          },
          {
            id: 'dive_land',
            x: 3.8,
            y: 0.3,
            z: 0,
            w: 10.6,
            h: 0.6,
            d: 3.0,
            kind: 'platform',
          },
        ],
        ramps: [],
        hasFloorGrid: true,
        floorY: -0.02,
        demoLoopDuration: 6.2,
        cameraHint: { offset: [0, 3.8, 12.6], target: [0, 1.3, 0] },
      };

    case 'ramp_launch':
      return {
        id,
        spawn: { x: -8.6, y: 0.55, z: 0 },
        spawnYaw: Math.PI / 2,
        boxes: [
          {
            id: 'ramp_catch',
            x: 6.8,
            y: 0.9,
            z: 0,
            w: 4.8,
            h: 1.8,
            d: 3.2,
            kind: 'platform',
          },
        ],
        ramps: [
          {
            id: 'launch_ramp',
            x: -3.2,
            y: 0,
            z: 0,
            length: 4.8,
            height: 2.35,
            width: 3.2,
            dir: 1,
          },
        ],
        hasFloorGrid: true,
        floorY: 0,
        demoLoopDuration: 5.8,
        cameraHint: { offset: [0, 4.2, 13.4], target: [0.4, 1.9, 0] },
      };

    case 'landing_slide':
      return {
        id,
        spawn: { x: -7.2, y: 2.8, z: 0 },
        spawnYaw: Math.PI / 2,
        boxes: [
          {
            id: 'landing_drop',
            x: -7.2,
            y: 1.15,
            z: 0,
            w: 3.6,
            h: 2.3,
            d: 3.0,
            kind: 'platform',
          },
          {
            id: 'low_overhang',
            x: 0.8,
            y: 2.35,
            z: 0,
            w: 5.8,
            h: 3.1,
            d: 3.4,
            kind: 'overhang',
            accent: true,
          },
        ],
        ramps: [],
        hasFloorGrid: true,
        floorY: 0,
        demoLoopDuration: 6.2,
        cameraHint: { offset: [0, 3.6, 12.2], target: [0, 1.5, 0] },
      };

    case 'vaulting':
      return {
        id,
        spawn: { x: -7.2, y: 0.55, z: 0 },
        spawnYaw: Math.PI / 2,
        boxes: [
          {
            id: 'vault_box_1',
            x: -1.6,
            y: 0.62,
            z: 0,
            w: 1.55,
            h: 1.24,
            d: 2.8,
            kind: 'pillar',
            accent: true,
          },
          {
            id: 'vault_box_2',
            x: 3.4,
            y: 0.58,
            z: 0,
            w: 1.2,
            h: 1.16,
            d: 2.8,
            kind: 'pillar',
          },
        ],
        ramps: [],
        hasFloorGrid: true,
        floorY: 0,
        demoLoopDuration: 5.6,
        cameraHint: { offset: [0, 3.5, 11.4], target: [0, 1.1, 0] },
      };

    case 'wall_kick':
      return {
        id,
        spawn: { x: 0.2, y: 0.55, z: 0 },
        spawnYaw: -Math.PI / 2,
        boxes: [
          {
            id: 'wall_left',
            x: -3.2,
            y: 3.6,
            z: 0,
            w: 0.65,
            h: 7.2,
            d: 3.6,
            kind: 'wall',
          },
          {
            id: 'wall_right',
            x: 3.2,
            y: 3.6,
            z: 0,
            w: 0.65,
            h: 7.2,
            d: 3.6,
            kind: 'wall',
          },
          {
            id: 'wall_goal',
            x: 5.6,
            y: 6.1,
            z: 0,
            w: 4.2,
            h: 0.45,
            d: 3.6,
            kind: 'platform',
            accent: true,
          },
        ],
        ramps: [],
        hasFloorGrid: true,
        floorY: 0,
        demoLoopDuration: 6.4,
        cameraHint: { offset: [0, 4.6, 13.4], target: [0, 3.2, 0] },
      };

    case 'lift_momentum':
      return {
        id,
        spawn: { x: -2.0, y: 1.2, z: 0 },
        spawnYaw: Math.PI / 2,
        boxes: [
          {
            id: 'lift_high_ledge',
            x: 4.4,
            y: 4.45,
            z: 0,
            w: 5.2,
            h: 0.55,
            d: 3.4,
            kind: 'platform',
            accent: true,
          },
          {
            id: 'lift_base',
            x: -6.2,
            y: 0.45,
            z: 0,
            w: 3.2,
            h: 0.9,
            d: 3.4,
            kind: 'platform',
          },
        ],
        lift: {
          id: 'moving_lift',
          x: -2.0,
          yStart: 0.65,
          yEnd: 3.55,
          z: 0,
          w: 3.6,
          h: 0.48,
          d: 3.2,
          speed: 1.0,
        },
        ramps: [],
        hasFloorGrid: true,
        floorY: 0,
        demoLoopDuration: 6.2,
        cameraHint: { offset: [0, 4.2, 13.0], target: [0.8, 2.7, 0] },
      };

    case 'swing_release':
      return {
        id,
        spawn: { x: -6.4, y: 2.2, z: 0 },
        spawnYaw: Math.PI / 2,
        boxes: [
          {
            id: 'swing_start',
            x: -6.4,
            y: 0.85,
            z: 0,
            w: 3.8,
            h: 1.7,
            d: 3.0,
            kind: 'platform',
          },
          {
            id: 'swing_end',
            x: 6.8,
            y: 1.55,
            z: 0,
            w: 4.8,
            h: 3.1,
            d: 3.0,
            kind: 'platform',
            accent: true,
          },
        ],
        swingAnchor: {
          x: 0,
          y: 6.2,
          z: 0,
          ropeLength: 3.85,
        },
        ramps: [],
        hasFloorGrid: true,
        floorY: 0,
        demoLoopDuration: 6.2,
        cameraHint: { offset: [0, 4.4, 13.8], target: [0, 2.8, 0] },
      };

    case 'carve_turn':
      return {
        id,
        spawn: { x: -10.0, y: 0.55, z: 0 },
        spawnYaw: Math.PI / 2,
        boxes: [],
        ramps: [],
        curveTrack: {
          points: makeCarvePoints(),
          width: 3.2,
          bankAngle: 0.16,
          thickness: 0.25,
        },
        hasFloorGrid: true,
        floorY: -0.02,
        demoLoopDuration: 6.8,
        cameraHint: { offset: [2.5, 6.2, 11.4], target: [0, 0.7, 0] },
      };

    case 'wall_run':
      return {
        id,
        spawn: { x: -7.0, y: 2.1, z: 0.2 },
        spawnYaw: Math.PI / 2,
        boxes: [
          {
            id: 'wr_start',
            x: -7.0,
            y: 0.8,
            z: 0,
            w: 3.4,
            h: 1.6,
            d: 3.2,
            kind: 'platform',
          },
          {
            id: 'wr_wall',
            x: 0,
            y: 2.6,
            z: -1.45,
            w: 10.6,
            h: 4.8,
            d: 0.55,
            kind: 'wall',
            accent: true,
          },
          {
            id: 'wr_end',
            x: 7.0,
            y: 0.8,
            z: 0,
            w: 3.4,
            h: 1.6,
            d: 3.2,
            kind: 'platform',
          },
        ],
        ramps: [],
        hasFloorGrid: true,
        floorY: 0,
        demoLoopDuration: 5.6,
        cameraHint: { offset: [0, 3.8, 12.8], target: [0, 2.2, 0] },
      };

    case 'rail_transfer':
      return {
        id,
        spawn: { x: -6.8, y: 2.1, z: 0 },
        spawnYaw: Math.PI / 2,
        boxes: [
          {
            id: 'rail_1',
            x: -4.4,
            y: 1.25,
            z: 0,
            w: 6.4,
            h: 0.34,
            d: 0.42,
            kind: 'rail',
          },
          {
            id: 'rail_1_coyote',
            x: -0.25,
            y: 1.25,
            z: 0,
            w: 1.9,
            h: 0.32,
            d: 0.4,
            kind: 'rail',
            isGhost: true,
          },
          {
            id: 'rail_2',
            x: 4.8,
            y: 1.45,
            z: 0,
            w: 6.6,
            h: 0.34,
            d: 0.42,
            kind: 'rail',
            accent: true,
          },
          {
            id: 'rail_support_1',
            x: -7.0,
            y: 0.6,
            z: 0,
            w: 0.28,
            h: 1.2,
            d: 0.28,
            kind: 'pillar',
          },
          {
            id: 'rail_support_2',
            x: -1.8,
            y: 0.6,
            z: 0,
            w: 0.28,
            h: 1.2,
            d: 0.28,
            kind: 'pillar',
          },
          {
            id: 'rail_support_3',
            x: 2.1,
            y: 0.7,
            z: 0,
            w: 0.28,
            h: 1.4,
            d: 0.28,
            kind: 'pillar',
          },
          {
            id: 'rail_support_4',
            x: 7.5,
            y: 0.7,
            z: 0,
            w: 0.28,
            h: 1.4,
            d: 0.28,
            kind: 'pillar',
          },
        ],
        ramps: [],
        hasFloorGrid: true,
        floorY: 0,
        demoLoopDuration: 5.8,
        cameraHint: { offset: [0, 3.8, 12.2], target: [0.3, 1.5, 0] },
      };

    case 'chaining_moves':
    default:
      return {
        id: 'chaining_moves',
        spawn: { x: -13.2, y: 0.55, z: 0 },
        spawnYaw: Math.PI / 2,
        boxes: [
          // Landing deck after ramp + dive
          {
            id: 'chain_deck',
            x: 2.6,
            y: 0.25,
            z: 0,
            w: 11.4,
            h: 0.5,
            d: 3.6,
            kind: 'platform',
          },
          // Low overhang for landing slide right onto chain_deck
          {
            id: 'chain_overhang',
            x: 2.2,
            y: 2.45,
            z: 0,
            w: 4.4,
            h: 2.8,
            d: 3.8,
            kind: 'overhang',
            accent: true,
          },
          // Vault block right after exiting overhang
          {
            id: 'chain_vault',
            x: 6.9,
            y: 0.92,
            z: 0,
            w: 1.25,
            h: 0.95,
            d: 3.0,
            kind: 'pillar',
          },
          // Elevated rail transfer out of vault
          {
            id: 'chain_rail_1',
            x: 11.2,
            y: 1.55,
            z: 0,
            w: 4.6,
            h: 0.34,
            d: 0.42,
            kind: 'rail',
          },
          {
            id: 'chain_rail_1_ghost',
            x: 14.3,
            y: 1.55,
            z: 0,
            w: 1.6,
            h: 0.3,
            d: 0.38,
            kind: 'rail',
            isGhost: true,
          },
          {
            id: 'chain_rail_2',
            x: 18.2,
            y: 1.9,
            z: 0,
            w: 5.2,
            h: 0.34,
            d: 0.42,
            kind: 'rail',
            accent: true,
          },
          // Finish platform
          {
            id: 'chain_finish',
            x: 24.4,
            y: 1.2,
            z: 0,
            w: 4.8,
            h: 2.4,
            d: 3.6,
            kind: 'platform',
          },
          // Vertical wall running backdrop beside rail gap
          {
            id: 'chain_wall_bg',
            x: 15.0,
            y: 3.6,
            z: -2.2,
            w: 7.4,
            h: 3.8,
            d: 0.45,
            kind: 'wall',
          },
        ],
        ramps: [
          {
            id: 'chain_ramp',
            x: -8.2,
            y: 0,
            z: 0,
            length: 4.8,
            height: 2.55,
            width: 3.6,
            dir: 1,
          },
        ],
        swingAnchor: {
          x: 21.8,
          y: 6.4,
          z: 0,
          ropeLength: 3.6,
        },
        hasFloorGrid: true,
        floorY: 0,
        demoLoopDuration: 9.2,
        cameraHint: { offset: [1.5, 5.2, 16.5], target: [2.5, 2.0, 0] },
      };

    case 'generated_course':
      return generateArticulatedCourse(4207, 'long');
  }
}
