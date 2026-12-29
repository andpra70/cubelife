import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, LayoutGrid, Volume2, VolumeX } from 'lucide-react';
import { MECHANIC_BY_ID } from './data/mechanics';
import { buildCourseLayout } from './physics/courseLayouts';
import {
  CourseLengthPreset,
  generateArticulatedCourse,
} from './physics/levelGenerator';
import { RapierPhysicsWorld } from './physics/rapierWorld';
import { InputState, MovementController } from './physics/movementController';
import { WebGPUNeuralTrainer } from './ml/webgpuNeuralAgent';
import {
  CameraMode,
  CourseLayout,
  DEFAULT_PHYSICS_PARAMS,
  HudSnapshot,
  KinematicCheckpoint,
  MechanicId,
  MLTrainingStats,
  PhysicsParams,
  RaytracerBackend,
  RendererMode,
} from './physics/types';
import { ThreeStudioEngine } from './engine/threeStudio';
import { Canvas2DFallbackRenderer } from './engine/canvas2dFallback';
import {
  buildRaytracerUniforms,
  RaytracerEngine,
} from './engine/raytracerEngine';
import { ProceduralSoundFX } from './engine/soundEffects';
import { ControlDock } from './components/ControlDock';
import { GuideDrawer } from './components/GuideDrawer';
import { ReferenceModal } from './components/ReferenceModal';

const INITIAL_ML_STATS: MLTrainingStats = {
  generation: 0,
  maxGenerations: 60,
  isTraining: false,
  backend: 'cpu-float32',
  bestFitness: 0,
  avgFitness: 0,
  bestReward: 0,
  bestPenalty: 0,
  lastAvgReward: 0,
  lastAvgPenalty: 0,
  attempts: 0,
  attemptsPerSec: 0,
  totalStalls: 0,
  lastGenStalls: 0,
  bestProgressPct: 0,
  bestFalls: 0,
  generalizationPct: 0,
  coursesPerGen: 3,
  elementMastery: {
    belt: 0,
    slope_ribbon: 0,
    vault: 0,
    quick_turn: 0,
    ramp: 0,
    overhang: 0,
    air_steer: 0,
    bridge: 0,
    jump_chain: 0,
    rail: 0,
    lift: 0,
    wall_run: 0,
    swing: 0,
    acrobatics: 0,
    carve: 0,
  },
  levelsCleared: 0,
  bestChainScore: 0,
  checkpointRecoveries: 0,
  lastCriticalElement: '',
  courseCompletions: 0,
  targetCompletions: 3,
  liveFloorFalls: 0,
  solved: false,
  fitnessHistory: [],
  rewardHistory: [],
  penaltyHistory: [],
  populationSize: 44,
  policyReady: false,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const raytracerMountRef = useRef<HTMLDivElement | null>(null);

  const [activeMechanic, setActiveMechanic] =
    useState<MechanicId>('chaining_moves');
  const [activeMode, setActiveMode] = useState<'demo' | 'manual'>('demo');
  const [rendererMode, setRendererMode] = useState<RendererMode>('webgl');
  const [raytracerBackend, setRaytracerBackend] =
    useState<RaytracerBackend>('none');
  const [showVectors, setShowVectors] = useState(true);
  const [showEdges, setShowEdges] = useState(true);
  const [cameraMode, setCameraMode] = useState<CameraMode>('follow');
  const [params, setParams] = useState<PhysicsParams>(DEFAULT_PHYSICS_PARAMS);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [refModalOpen, setRefModalOpen] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [coursePreset, setCoursePreset] = useState<CourseLengthPreset>('long');
  const [courseSeed, setCourseSeed] = useState<number | null>(null);
  const [aiActive, setAiActive] = useState(false);
  const [mlStats, setMlStats] = useState<MLTrainingStats>(INITIAL_ML_STATS);
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  const [hud, setHud] = useState<HudSnapshot>({
    speed: 0,
    stateLabel: 'Inizio',
    grounded: true,
    jumpChain: 0,
    slopeDeg: 0,
    coyoteMs: 0,
    analogPct: 0,
    demoPhase: 'Inizializzazione Rapier 3D…',
    activeMode: 'demo',
    lastEvent: '',
  });

  // Mutable refs read inside the continuous RAF loop without re-mounting the canvas
  const stateRef = useRef({
    activeMechanic,
    activeMode,
    aiActive,
    coursePreset,
    rendererMode,
    showVectors,
    showEdges,
    cameraMode,
    params,
  });
  stateRef.current = {
    activeMechanic,
    activeMode,
    aiActive,
    coursePreset,
    rendererMode,
    showVectors,
    showEdges,
    cameraMode,
    params,
  };

  const physicsRef = useRef<RapierPhysicsWorld | null>(null);
  const studioRef = useRef<ThreeStudioEngine | null>(null);
  const fallback2dRef = useRef<Canvas2DFallbackRenderer | null>(null);
  const controllerRef = useRef<MovementController | null>(null);
  const layoutRef = useRef<CourseLayout | null>(null);
  const raytracerRef = useRef<RaytracerEngine | null>(null);
  const soundRef = useRef<ProceduralSoundFX | null>(null);
  const trainerRef = useRef<WebGPUNeuralTrainer | null>(null);
  const trainingCancelRef = useRef(false);
  const goalPauseRef = useRef(0);
  const aiStallRef = useRef(0);
  const checkpointsRef = useRef<KinematicCheckpoint[]>([]);
  const recoverBannerRef = useRef<{ text: string; timer: number }>({ text: '', timer: 0 });

  // Keyboard input ref with edge-triggered press flags
  const keysRef = useRef({
    left: false,
    right: false,
    up: false,
    down: false,
    jump: false,
    jumpQueued: false,
    slide: false,
    slideQueued: false,
    swing: false,
    swingQueued: false,
    slowWalk: false,
    lockFacing: false,
  });

  // Helper ensuring a single persistent neural brain exists (restored from localStorage if saved)
  const ensureTrainer = useCallback((layout: CourseLayout): WebGPUNeuralTrainer => {
    if (!trainerRef.current) {
      const tr = new WebGPUNeuralTrainer(layout, stateRef.current.params);
      trainerRef.current = tr;
      tr.ensureBackend().then(() => {
        if (trainerRef.current === tr) setMlStats(tr.getStats());
      });
    } else {
      trainerRef.current.setActiveCourse(layout, stateRef.current.params);
    }
    return trainerRef.current;
  }, []);

  // Switch active mechanic course
  const applyMechanic = useCallback((id: MechanicId) => {
    trainingCancelRef.current = true;
    trainerRef.current?.setTrainingFlag(false);
    goalPauseRef.current = 0;
    aiStallRef.current = 0;

    const layout = buildCourseLayout(id);
    layoutRef.current = layout;
    if (physicsRef.current) {
      physicsRef.current.rebuild(layout);
    }
    if (controllerRef.current) {
      controllerRef.current.reset(layout);
    }
    if (studioRef.current) {
      studioRef.current.loadCourse(layout);
    }
    if (fallback2dRef.current) {
      fallback2dRef.current.loadCourse(layout);
    }
    setAiActive(false);
    setActiveMechanic(id);
    setActiveMode('demo');
    if (id === 'generated_course') {
      setCourseSeed(layout.seed ?? null);
      const tr = ensureTrainer(layout);
      setMlStats(tr.getStats());
    }
  }, [ensureTrainer]);

  const handleGenerateCourse = useCallback(
    (presetOverride?: CourseLengthPreset) => {
      const usePreset = presetOverride ?? coursePreset;
      trainingCancelRef.current = true;
      goalPauseRef.current = 0;
      aiStallRef.current = 0;

      const seed = Math.floor(Math.random() * 90000) + 1000;
      const layout = generateArticulatedCourse(seed, usePreset);
      layoutRef.current = layout;
      checkpointsRef.current = [];
      recoverBannerRef.current = { text: '', timer: 0 };
      if (physicsRef.current) {
        physicsRef.current.rebuild(layout);
      }
      if (controllerRef.current) {
        controllerRef.current.reset(layout);
      }
      if (studioRef.current) {
        studioRef.current.loadCourse(layout);
      }
      if (fallback2dRef.current) {
        fallback2dRef.current.loadCourse(layout);
      }

      // IMPORTANT: keep the learned neural network weights across new courses!
      const tr = ensureTrainer(layout);
      tr.setTrainingFlag(false);
      const stats = tr.getStats();
      setMlStats(stats);

      setCoursePreset(usePreset);
      setCourseSeed(seed);
      // If a policy is already trained, let it run the brand-new course immediately!
      setAiActive(stats.policyReady);
      setActiveMechanic('generated_course');
      setActiveMode('demo');
    },
    [coursePreset, ensureTrainer]
  );

  const handleResetBrain = useCallback(() => {
    trainingCancelRef.current = true;
    aiStallRef.current = 0;
    const layout = layoutRef.current;
    if (trainerRef.current) {
      trainerRef.current.resetBrain(layout ?? undefined, stateRef.current.params);
      setMlStats(trainerRef.current.getStats());
    }
    setAiActive(false);
  }, []);

  const handleStopTraining = useCallback(() => {
    trainingCancelRef.current = true;
    trainerRef.current?.setTrainingFlag(false);
    setMlStats((prev) => ({ ...prev, isTraining: false }));
  }, []);

  const handleReset = useCallback(() => {
    const layout = layoutRef.current;
    goalPauseRef.current = 0;
    aiStallRef.current = 0;
    checkpointsRef.current = [];
    recoverBannerRef.current = { text: '', timer: 0 };
    if (physicsRef.current && layout) {
      physicsRef.current.rebuild(layout);
    }
    if (controllerRef.current && layout) {
      controllerRef.current.reset(layout);
    }
    trainerRef.current?.resetPlaybackState();
    if (studioRef.current) {
      studioRef.current.effects.clearParticles();
      studioRef.current.resetCamera();
    }
    if (fallback2dRef.current) {
      fallback2dRef.current.clearParticles();
    }
  }, []);

  const [targetCompletions, setTargetCompletions] = useState(3);

  const handleChangeTargetCompletions = useCallback((next: number) => {
    setTargetCompletions(next);
    trainerRef.current?.setTargetCompletions(next);
    setMlStats((prev) => ({ ...prev, targetCompletions: next }));
  }, []);

  const handleStartTraining = useCallback(async () => {
    if (stateRef.current.activeMechanic !== 'generated_course' || !layoutRef.current) {
      handleGenerateCourse(coursePreset);
      await new Promise((r) => window.setTimeout(r, 20));
    }
    const layout = layoutRef.current;
    if (!layout) return;
    const trainer = ensureTrainer(layout);
    trainer.setTargetCompletions(targetCompletions);

    trainingCancelRef.current = false;
    trainer.beginTrainingSession();
    setAiActive(false);
    setActiveMode('demo');
    setMlStats(trainer.getStats());

    const startGen = trainer.getStats().generation;
    const maxSafetyGens = startGen + 600;
    let latest = trainer.getStats();
    const stopGoal =
      latest.courseCompletions >= targetCompletions
        ? latest.courseCompletions + targetCompletions
        : targetCompletions;

    while (
      !trainingCancelRef.current &&
      trainerRef.current === trainer &&
      latest.courseCompletions < stopGoal &&
      latest.generation < maxSafetyGens
    ) {
      // Run fast multi-generation bursts per frame budget until target X clean completions!
      const sliceStart = performance.now();
      do {
        latest = await trainer.stepGeneration();
        if (trainingCancelRef.current || trainerRef.current !== trainer) break;
        if (latest.courseCompletions >= stopGoal) break;
      } while (performance.now() - sliceStart < 28 && latest.generation < maxSafetyGens);

      if (trainerRef.current !== trainer) break;
      setMlStats(latest);

      if (latest.courseCompletions >= stopGoal) break;
      await new Promise((r) => window.setTimeout(r, 4));
    }

    if (trainerRef.current === trainer) {
      trainer.endTrainingSession();
      const finalStats = trainer.getStats();
      setMlStats(finalStats);
      if (finalStats.policyReady && !trainingCancelRef.current) {
        handleReset();
        setAiActive(true);
        setActiveMode('demo');
      }
    }
  }, [coursePreset, ensureTrainer, handleGenerateCourse, handleReset, targetCompletions]);

  const handleToggleAI = useCallback(() => {
    if (!trainerRef.current?.getStats().policyReady) return;
    setAiActive((prev) => {
      const next = !prev;
      if (next) {
        handleReset();
        setActiveMode('demo');
      }
      return next;
    });
  }, [handleReset]);

  const handleChangeCamera = useCallback((mode: CameraMode) => {
    setCameraMode(mode);
    studioRef.current?.setCameraMode(mode);
  }, []);

  const handleToggleEdges = useCallback(() => {
    setShowEdges((prev) => {
      const next = !prev;
      studioRef.current?.setShowEdges(next);
      fallback2dRef.current?.setShowEdges(next);
      return next;
    });
  }, []);

  const handleToggleAudio = useCallback(() => {
    setAudioEnabled((prev) => {
      const next = !prev;
      soundRef.current?.setEnabled(next);
      return next;
    });
  }, []);

  // Lazily initialize WebGPU / WebGL2 Raytracer when user enables it
  useEffect(() => {
    let cancelled = false;
    if (rendererMode === 'raytracer' && !raytracerRef.current && raytracerMountRef.current) {
      RaytracerEngine.create(raytracerMountRef.current).then((rt) => {
        if (cancelled) {
          rt.dispose();
          return;
        }
        raytracerRef.current = rt;
        setRaytracerBackend(rt.backend);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [rendererMode]);

  // Global keyboard bindings (seamless manual takeover on movement keys)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      const code = e.code;
      const k = keysRef.current;

      if (code === 'KeyH') {
        setDockCollapsed((v) => !v);
        return;
      }
      if (code === 'KeyR') {
        handleReset();
        return;
      }
      if (code === 'KeyF') {
        k.lockFacing = !k.lockFacing;
        return;
      }
      if (code === 'Escape') {
        setGuideOpen(false);
        setRefModalOpen(false);
        return;
      }

      let tookManual = false;
      if (code === 'KeyA' || code === 'ArrowLeft') {
        k.left = true;
        tookManual = true;
      }
      if (code === 'KeyD' || code === 'ArrowRight') {
        k.right = true;
        tookManual = true;
      }
      if (code === 'KeyW' || code === 'ArrowUp') {
        k.up = true;
        tookManual = true;
      }
      if (code === 'KeyS' || code === 'ArrowDown') {
        k.down = true;
        tookManual = true;
      }
      if (code === 'Space') {
        e.preventDefault();
        if (!k.jump) k.jumpQueued = true;
        k.jump = true;
        tookManual = true;
      }
      if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyC') {
        if (!k.slide) k.slideQueued = true;
        k.slide = true;
        tookManual = true;
      }
      if (code === 'KeyE') {
        if (!k.swing) k.swingQueued = true;
        k.swing = true;
        tookManual = true;
      }
      if (code === 'ControlLeft' || code === 'ControlRight') {
        k.slowWalk = true;
      }

      if (tookManual && (stateRef.current.activeMode === 'demo' || stateRef.current.aiActive)) {
        setAiActive(false);
        setActiveMode('manual');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const code = e.code;
      const k = keysRef.current;
      if (code === 'KeyA' || code === 'ArrowLeft') k.left = false;
      if (code === 'KeyD' || code === 'ArrowRight') k.right = false;
      if (code === 'KeyW' || code === 'ArrowUp') k.up = false;
      if (code === 'KeyS' || code === 'ArrowDown') k.down = false;
      if (code === 'Space') k.jump = false;
      if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyC') k.slide = false;
      if (code === 'KeyE') k.swing = false;
      if (code === 'ControlLeft' || code === 'ControlRight') k.slowWalk = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleReset]);

  // Mount Rapier + Three.js studio once
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    let disposed = false;
    let frameId = 0;
    let lastTime = performance.now();
    let hudTimer = 0;
    let totalTime = 0;
    let removeResize: (() => void) | null = null;

    const sound = new ProceduralSoundFX();
    soundRef.current = sound;

    const initialLayout = buildCourseLayout('chaining_moves');
    layoutRef.current = initialLayout;

    RapierPhysicsWorld.create(initialLayout)
      .then((physics) => {
        if (disposed) {
          physics.dispose();
          return;
        }
        let studio: ThreeStudioEngine | null = null;
        let fallback2d: Canvas2DFallbackRenderer | null = null;
        try {
          studio = new ThreeStudioEngine(container, initialLayout);
        } catch (webglErr) {
          console.warn('WebGL unavailable, switching to 2D Canvas fallback:', webglErr);
          fallback2d = new Canvas2DFallbackRenderer(container, initialLayout);
        }

        const controller = new MovementController(initialLayout);
        physicsRef.current = physics;
        studioRef.current = studio;
        fallback2dRef.current = fallback2d;
        controllerRef.current = controller;
        setReady(true);

        const onResize = () => {
          const w = container.clientWidth || window.innerWidth;
          const h = container.clientHeight || window.innerHeight;
          studio?.resize(w, h);
          fallback2d?.resize(w, h);
          raytracerRef.current?.resize(w, h);
        };
        window.addEventListener('resize', onResize);
        removeResize = () => window.removeEventListener('resize', onResize);

        const afterDraw = (cb: () => void) => {
          if (!studio) {
            frameId = requestAnimationFrame(cb);
            return;
          }
          const gl = studio.renderer.getContext() as WebGL2RenderingContext;
          const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          const poll = () => {
            if (disposed) return;
            const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
            if (st === gl.UNSIGNALED) {
              frameId = window.setTimeout(poll, 5);
            } else {
              if (sync) gl.deleteSync(sync);
              frameId = window.setTimeout(cb, 24);
            }
          };
          frameId = window.setTimeout(poll, 5);
        };

        const tick = () => {
          if (disposed) return;
          const now = performance.now();
          const dt = Math.min((now - lastTime) / 1000, 0.035);
          lastTime = now;
          totalTime += dt;

          const cur = stateRef.current;
          const k = keysRef.current;
          const manualInput: InputState = {
            moveX: (k.right ? 1 : 0) - (k.left ? 1 : 0),
            moveZ: (k.down ? 1 : 0) - (k.up ? 1 : 0),
            analogMag: k.slowWalk ? 0.36 : 1.0,
            jumpHeld: k.jump,
            jumpPressed: k.jumpQueued,
            slideHeld: k.slide,
            slidePressed: k.slideQueued,
            swingHeld: k.swing,
            swingPressed: k.swingQueued,
            lockFacing: k.lockFacing,
          };
          k.jumpQueued = false;
          k.slideQueued = false;
          k.swingQueued = false;

          let externalInput: InputState | null = null;
          if (
            cur.aiActive &&
            cur.activeMechanic === 'generated_course' &&
            cur.activeMode === 'demo' &&
            trainerRef.current
          ) {
            externalInput = trainerRef.current.predictLive(
              controller.pos.x,
              controller.pos.y,
              controller.pos.z,
              controller.vel.x,
              controller.vel.y,
              controller.grounded,
              controller.railCoyoteTimer,
              controller.wallNormal ? controller.wallNormal.z : 0,
              controller.onLift ? controller.onLiftVelY : 0
            );
          }

          const telemetry = controller.step(
            dt,
            physics,
            cur.params,
            manualInput,
            cur.activeMode === 'demo' && !externalInput,
            cur.showVectors,
            externalInput
          );

          if (externalInput && cur.showVectors && trainerRef.current) {
            telemetry.rayLines.push(
              ...trainerRef.current.getLiveVisionRays(
                controller.pos.x,
                controller.pos.y,
                controller.pos.z
              )
            );
          }

          if (externalInput) {
            // 1. Continuously record safe elevated kinematic checkpoints spaced ~1.8m apart
            const cps = checkpointsRef.current;
            const lastCp = cps.length > 0 ? cps[cps.length - 1] : null;
            if (
              telemetry.grounded &&
              !telemetry.touchedFloor &&
              !telemetry.reachedGoal &&
              telemetry.speed > 2.2 &&
              (!lastCp || controller.pos.x - lastCp.x >= 1.8)
            ) {
              cps.push(controller.captureCheckpoint(physics));
              if (cps.length > 48) cps.shift();
            }

            // Helper: pick run-up checkpoint ~3.5-5.5m before the critical fail point
            // so the cube keeps exact forward dynamics/kinematics approaching the obstacle!
            const triggerCheckpointRecovery = (failX: number, reason: string) => {
              if (!layoutRef.current) return;
              let chosen: KinematicCheckpoint | null = null;
              for (let i = cps.length - 1; i >= 0; i--) {
                const dist = failX - cps[i].x;
                if (dist >= 2.8 && dist <= 7.2) {
                  chosen = cps[i];
                  break;
                }
              }
              if (!chosen && cps.length > 0) {
                chosen = cps[Math.max(0, cps.length - 2)];
              }

              if (chosen && trainerRef.current) {
                // Targeted Go-Explore micro-RL burst right from the run-up checkpoint!
                const { stats, cleared } = trainerRef.current.trainFromCheckpoint(chosen, failX, 8);
                setMlStats(stats);
                controller.restoreCheckpoint(chosen, physics);
                trainerRef.current.resetPlaybackState();
                // Keep checkpoints strictly up to the rewind point
                while (cps.length > 0 && cps[cps.length - 1].x > chosen.x + 0.1) {
                  cps.pop();
                }
                const label = chosen.segmentType || 'ostacolo';
                recoverBannerRef.current = {
                  text: cleared
                    ? `Punto critico (${label}) risolto! Ripartenza dinamica (-${(failX - chosen.x).toFixed(1)}m)`
                    : `${reason} · Rinforzo locale su ${label} (-${(failX - chosen.x).toFixed(1)}m)`,
                  timer: 2.2,
                };
              } else {
                // Fallback if failure happened right on the very start edge
                physics.rebuild(layoutRef.current);
                controller.reset(layoutRef.current);
                trainerRef.current?.resetPlaybackState();
                cps.length = 0;
                recoverBannerRef.current = { text: `${reason} · Riavvio partenza`, timer: 1.4 };
              }
            };

            if (recoverBannerRef.current.timer > 0) {
              recoverBannerRef.current.timer -= dt;
            }

            if (telemetry.reachedGoal) {
              aiStallRef.current = 0;
              goalPauseRef.current += dt;
              telemetry.demoPhase = 'Livello completato senza errori! Nuovo tracciato…';
              if (goalPauseRef.current > 1.25 && layoutRef.current) {
                goalPauseRef.current = 0;
                cps.length = 0;
                trainerRef.current?.recordLevelCleared();
                const nextSeed = Math.floor(Math.random() * 90000) + 1000;
                const nextLayout = generateArticulatedCourse(nextSeed, cur.coursePreset);
                layoutRef.current = nextLayout;
                physics.rebuild(nextLayout);
                controller.reset(nextLayout);
                studioRef.current?.loadCourse(nextLayout);
                fallback2dRef.current?.loadCourse(nextLayout);
                trainerRef.current?.setActiveCourse(nextLayout, cur.params);
                setCourseSeed(nextSeed);
                if (trainerRef.current) setMlStats(trainerRef.current.getStats());
              }
            } else if (telemetry.touchedFloor && layoutRef.current) {
              aiStallRef.current = 0;
              goalPauseRef.current = 0;
              // Record penalized floor fall (-1200), reinforce from run-up snapshot, AND fully restart from spawn!
              let cp: KinematicCheckpoint | null = null;
              for (let i = cps.length - 1; i >= 0; i--) {
                const dist = controller.pos.x - cps[i].x;
                if (dist >= 2.8 && dist <= 7.2) {
                  cp = cps[i];
                  break;
                }
              }
              if (trainerRef.current) {
                const stats = trainerRef.current.recordFloorFall(controller.pos.x, cp);
                setMlStats(stats);
                trainerRef.current.resetPlaybackState();
              }
              physics.rebuild(layoutRef.current);
              controller.reset(layoutRef.current);
              cps.length = 0;
              recoverBannerRef.current = {
                text: 'Caduta a terra (-1200)! Riavvio dall’inizio…',
                timer: 2.0,
              };
              telemetry.demoPhase = recoverBannerRef.current.text;
            } else if (telemetry.swingStalled && layoutRef.current) {
              aiStallRef.current = 0;
              goalPauseRef.current = 0;
              triggerCheckpointRecovery(controller.pos.x, 'Blocco corda: 2 giri (-1200)');
              telemetry.demoPhase = recoverBannerRef.current.text;
            } else if (
              telemetry.speed < Math.max(0.48, cur.params.moveSpeed * 0.22) &&
              !telemetry.swingActive
            ) {
              goalPauseRef.current = 0;
              aiStallRef.current += dt;
              if (aiStallRef.current > 0.72 && layoutRef.current) {
                aiStallRef.current = 0;
                triggerCheckpointRecovery(controller.pos.x, 'Blocco posizione (-1200)');
                telemetry.demoPhase = recoverBannerRef.current.text;
              } else {
                telemetry.demoPhase = 'Analisi punto critico…';
              }
            } else {
              goalPauseRef.current = 0;
              aiStallRef.current = 0;
              if (recoverBannerRef.current.timer > 0) {
                telemetry.demoPhase = recoverBannerRef.current.text;
              } else if (telemetry.swingActive) {
                telemetry.demoPhase = `Su corda (giri: ${telemetry.swingCycles ?? 0}/2)`;
              } else {
                const be = trainerRef.current?.getStats().backend === 'webgpu' ? 'WebGPU' : 'CPU';
                telemetry.demoPhase = `Chaining autonomo AI (${be}) · Checkpoint attivi: ${cps.length}`;
              }
            }
          }

          if (telemetry.frameEvent) {
            sound.play(telemetry.frameEvent);
          }

          const bursts = controller.consumeDustBursts();
          if (studio) {
            if (bursts.length > 0) {
              studio.effects.spawnBursts(bursts);
            }
            studio.updateAndRender(dt, telemetry, cur.showVectors);

            // Optional real-time WebGPU / WebGL2 raytracer pass
            if (
              cur.rendererMode === 'raytracer' &&
              raytracerRef.current &&
              layoutRef.current
            ) {
              const u = buildRaytracerUniforms(
                layoutRef.current,
                telemetry,
                [studio.camera.position.x, studio.camera.position.y, studio.camera.position.z],
                [studio.controls.target.x, studio.controls.target.y, studio.controls.target.z],
                studio.camera.fov,
                totalTime
              );
              raytracerRef.current.render(u);
            }
          } else if (fallback2d) {
            if (bursts.length > 0) {
              fallback2d.spawnBursts(bursts);
            }
            fallback2d.updateAndRender(dt, telemetry, cur.showVectors);
          }

          // Throttled HUD updates (~8Hz) so React stays silky smooth
          hudTimer += dt;
          if (hudTimer >= 0.12) {
            hudTimer = 0;
            setHud({
              speed: telemetry.speed,
              stateLabel: telemetry.stateLabel,
              grounded: telemetry.grounded,
              jumpChain: telemetry.jumpChain,
              slopeDeg: Math.round((telemetry.pitch * 180) / Math.PI),
              coyoteMs: Math.round(telemetry.coyoteTimer * 1000),
              analogPct: Math.round(telemetry.analogMag * 100),
              demoPhase: telemetry.demoPhase,
              activeMode: cur.activeMode,
              lastEvent: controller.lastEvent,
            });
          }

          if (studio?.isSoftwareGl) afterDraw(tick);
          else frameId = requestAnimationFrame(tick);
        };

        if (studio?.isSoftwareGl) frameId = window.setTimeout(tick, 16);
        else frameId = requestAnimationFrame(tick);
      })
      .catch((err) => {
        console.error('Failed to initialize Rapier physics:', err);
        if (!disposed) {
          setInitError('Impossibile inizializzare il motore fisico Rapier 3D.');
        }
      });

    return () => {
      disposed = true;
      trainingCancelRef.current = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      removeResize?.();
      raytracerRef.current?.dispose();
      raytracerRef.current = null;
      studioRef.current?.dispose();
      studioRef.current = null;
      fallback2dRef.current?.dispose();
      fallback2dRef.current = null;
      physicsRef.current?.dispose();
      physicsRef.current = null;
      sound.dispose();
    };
  }, []);

  const currentMeta = MECHANIC_BY_ID[activeMechanic];

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#eceef1]">
      {/* Dedicated isolated WebGL canvas container (Three.js PBR) */}
      <div
        ref={canvasMountRef}
        className="absolute inset-0 z-0 h-full w-full"
      />

      {/* Optional Raytracer overlay canvas (WebGPU WGSL / WebGL2 SDF fallback) */}
      <div
        ref={raytracerMountRef}
        className={`absolute inset-0 z-[1] h-full w-full pointer-events-none transition-opacity duration-200 ${
          rendererMode === 'raytracer' ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Minimal Top-Left Brand + Active Mechanic Readout (unboxed typography, zero pills!) */}
      <header className="pointer-events-none fixed top-5 left-6 z-10 max-w-md">
        <div className="flex items-baseline gap-2.5 text-xs font-medium text-[#576171]">
          <span className="font-semibold tracking-tight text-[#14171c] text-sm">
            Kinetic Lab
          </span>
          <span aria-hidden="true">·</span>
          <span>Rapier 3D</span>
          <span aria-hidden="true">·</span>
          <span>{currentMeta.titleIt}</span>
        </div>
        <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[#14171c] leading-tight">
          {currentMeta.title}
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-[#4a5362] leading-snug max-w-sm">
          {currentMeta.summary}
        </p>

        {/* Quiet live telemetry line (tabular numerals, zero pill boxes, zero pulsing dots) */}
        <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[11px] tabular-nums text-[#3f4756]">
          <span>{hud.speed.toFixed(1)} m/s</span>
          <span className="text-[#a6aebc]" aria-hidden="true">·</span>
          <span>{hud.stateLabel}</span>
          <span className="text-[#a6aebc]" aria-hidden="true">·</span>
          <span>{hud.grounded ? 'A terra' : 'In aria'}</span>
          {hud.jumpChain > 1 && (
            <>
              <span className="text-[#a6aebc]" aria-hidden="true">·</span>
              <span className="text-[#9e3e12] font-medium">
                Chain ×{hud.jumpChain}
              </span>
            </>
          )}
          {hud.coyoteMs > 0 && !hud.grounded && (
            <>
              <span className="text-[#a6aebc]" aria-hidden="true">·</span>
              <span className="text-[#9e3e12]">Coyote {hud.coyoteMs}ms</span>
            </>
          )}
        </div>
        {hud.demoPhase && activeMode === 'demo' && (
          <div className="mt-1 text-[11px] text-[#6d7686]">
            {hud.demoPhase}
          </div>
        )}
        {activeMode === 'manual' && (
          <div className="mt-1 text-[11px] text-[#9e3e12] font-medium">
            {currentMeta.keyHint}
          </div>
        )}
      </header>

      {/* Minimal Top-Right Utility Buttons (no backdrop-blur over WebGL) */}
      <div className="fixed top-5 right-6 z-20 flex items-center gap-2">
        <button
          onClick={() => setRefModalOpen(true)}
          className="flex items-center gap-1.5 rounded-lg border border-[#d1d6de] bg-[#fffffff0] px-3 py-1.5 text-xs font-medium text-[#14171c] hover:bg-white shadow-[0_2px_10px_rgba(20,23,28,0.06)] transition-colors cursor-pointer whitespace-nowrap"
        >
          <LayoutGrid className="h-3.5 w-3.5" />
          <span>Tavola</span>
        </button>

        <button
          onClick={() => setGuideOpen(true)}
          className="flex items-center gap-1.5 rounded-lg border border-[#d1d6de] bg-[#fffffff0] px-3 py-1.5 text-xs font-medium text-[#14171c] hover:bg-white shadow-[0_2px_10px_rgba(20,23,28,0.06)] transition-colors cursor-pointer whitespace-nowrap"
        >
          <BookOpen className="h-3.5 w-3.5" />
          <span>Guida</span>
        </button>

        <button
          onClick={handleToggleAudio}
          className={`flex items-center justify-center rounded-lg border p-1.5 shadow-[0_2px_10px_rgba(20,23,28,0.06)] transition-colors cursor-pointer ${
            audioEnabled
              ? 'border-[#14171c] bg-[#14171c] text-white'
              : 'border-[#d1d6de] bg-[#fffffff0] text-[#3a4250] hover:bg-white'
          }`}
          title={audioEnabled ? 'Disattiva audio procedurale' : 'Attiva audio procedurale'}
          aria-label="Audio"
        >
          {audioEnabled ? (
            <Volume2 className="h-4 w-4" />
          ) : (
            <VolumeX className="h-4 w-4" />
          )}
        </button>
      </div>

      {/* Loading / error indicator */}
      {!ready && !initError && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#eceef1] text-sm font-medium text-[#4a5362]">
          Caricamento motore fisico Rapier 3D…
        </div>
      )}
      {initError && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#eceef1] p-6 text-sm font-medium text-[#9e3e12]">
          {initError}
        </div>
      )}

      {/* Unified Collapsible Bottom Control Dock */}
      <ControlDock
        activeMechanic={activeMechanic}
        onSelectMechanic={applyMechanic}
        activeMode={activeMode}
        onToggleMode={(mode) => {
          if (mode === 'manual') setAiActive(false);
          setActiveMode(mode);
        }}
        onReset={handleReset}
        rendererMode={rendererMode}
        onChangeRenderer={setRendererMode}
        raytracerBackend={raytracerBackend}
        showVectors={showVectors}
        onToggleVectors={() => setShowVectors((v) => !v)}
        showEdges={showEdges}
        onToggleEdges={handleToggleEdges}
        cameraMode={cameraMode}
        onChangeCamera={handleChangeCamera}
        params={params}
        onChangeParams={setParams}
        onResetParams={() => setParams(DEFAULT_PHYSICS_PARAMS)}
        collapsed={dockCollapsed}
        onToggleCollapsed={() => setDockCollapsed((v) => !v)}
        coursePreset={coursePreset}
        onChangeCoursePreset={setCoursePreset}
        onGenerateCourse={handleGenerateCourse}
        mlStats={mlStats}
        onStartTraining={handleStartTraining}
        onStopTraining={handleStopTraining}
        onResetBrain={handleResetBrain}
        aiActive={aiActive}
        onToggleAI={handleToggleAI}
        courseSeed={courseSeed}
        targetCompletions={targetCompletions}
        onChangeTargetCompletions={handleChangeTargetCompletions}
      />

      {/* Interactive Explanatory Guide */}
      <GuideDrawer
        open={guideOpen}
        mechanic={currentMeta}
        onClose={() => setGuideOpen(false)}
      />

      {/* Original Diagram Reference Modal */}
      <ReferenceModal
        open={refModalOpen}
        activeMechanic={activeMechanic}
        onSelect={applyMechanic}
        onClose={() => setRefModalOpen(false)}
      />
    </div>
  );
}
