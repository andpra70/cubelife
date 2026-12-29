import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Play,
  Gamepad2,
  RotateCcw,
  SlidersHorizontal,
  Compass,
  Grid,
  Cpu,
  Camera,
  Sparkles,
  Shuffle,
  Square,
  BrainCircuit,
  BarChart3,
  Trash2,
} from 'lucide-react';
import { MECHANICS, MECHANIC_CATEGORIES } from '../data/mechanics';
import { CourseLengthPreset } from '../physics/levelGenerator';
import {
  CameraMode,
  MechanicCategory,
  MechanicId,
  MLTrainingStats,
  PhysicsParams,
  RaytracerBackend,
  RendererMode,
} from '../physics/types';

interface ControlDockProps {
  activeMechanic: MechanicId;
  onSelectMechanic: (id: MechanicId) => void;
  activeMode: 'demo' | 'manual';
  onToggleMode: (mode: 'demo' | 'manual') => void;
  onReset: () => void;
  rendererMode: RendererMode;
  onChangeRenderer: (mode: RendererMode) => void;
  raytracerBackend: RaytracerBackend;
  showVectors: boolean;
  onToggleVectors: () => void;
  showEdges: boolean;
  onToggleEdges: () => void;
  cameraMode: CameraMode;
  onChangeCamera: (mode: CameraMode) => void;
  params: PhysicsParams;
  onChangeParams: (next: PhysicsParams) => void;
  onResetParams: () => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  coursePreset: CourseLengthPreset;
  onChangeCoursePreset: (preset: CourseLengthPreset) => void;
  onGenerateCourse: (preset?: CourseLengthPreset) => void;
  mlStats: MLTrainingStats;
  onStartTraining: () => void;
  onStopTraining: () => void;
  onResetBrain: () => void;
  aiActive: boolean;
  onToggleAI: () => void;
  courseSeed: number | null;
  targetCompletions: number;
  onChangeTargetCompletions: (next: number) => void;
}

export function ControlDock({
  activeMechanic,
  onSelectMechanic,
  activeMode,
  onToggleMode,
  onReset,
  rendererMode,
  onChangeRenderer,
  raytracerBackend,
  showVectors,
  onToggleVectors,
  showEdges,
  onToggleEdges,
  cameraMode,
  onChangeCamera,
  params,
  onChangeParams,
  onResetParams,
  collapsed,
  onToggleCollapsed,
  coursePreset,
  onChangeCoursePreset,
  onGenerateCourse,
  mlStats,
  onStartTraining,
  onStopTraining,
  onResetBrain,
  aiActive,
  onToggleAI,
  courseSeed,
  targetCompletions,
  onChangeTargetCompletions,
}: ControlDockProps) {
  const [selectedCat, setSelectedCat] = useState<MechanicCategory | 'generator'>('combo');
  const [showTuning, setShowTuning] = useState(false);
  const [showMlDetails, setShowMlDetails] = useState(true);

  const baseMechanics = MECHANICS.filter((m) => m.id !== 'generated_course');
  const currentMeta = MECHANICS.find((m) => m.id === activeMechanic);

  useEffect(() => {
    if (activeMechanic === 'generated_course') {
      setSelectedCat('generator');
    } else if (currentMeta) {
      setSelectedCat(currentMeta.category);
    }
  }, [activeMechanic, currentMeta?.category]);

  const isGeneratorTab = selectedCat === 'generator';
  const effectiveCat: MechanicCategory =
    selectedCat !== 'generator' && baseMechanics.some((m) => m.category === selectedCat)
      ? selectedCat
      : currentMeta && currentMeta.id !== 'generated_course'
        ? currentMeta.category
        : 'combo';

  const visibleMechanics = baseMechanics.filter((m) => m.category === effectiveCat);

  const cycleCamera = () => {
    const order: CameraMode[] = ['follow', 'side', 'orbit'];
    const idx = order.indexOf(cameraMode);
    onChangeCamera(order[(idx + 1) % order.length]);
  };

  const cameraLabel =
    cameraMode === 'follow'
      ? 'Segui'
      : cameraMode === 'side'
        ? 'Profilo'
        : 'Orbita';

  const rtBadge =
    rendererMode === 'raytracer'
      ? raytracerBackend === 'webgpu'
        ? 'WebGPU WGSL'
        : raytracerBackend === 'webgl2-sdf'
          ? 'Raymarch GL2'
          : 'Raytracer'
      : 'Three.js PBR';

  return (
    <div
      className="fixed left-1/2 bottom-4 z-20 flex flex-col items-center transition-transform duration-200 ease-out"
      style={{
        transform: collapsed
          ? 'translate(-50%, calc(100% - 34px))'
          : 'translate(-50%, 0)',
        width: 'min(1060px, 95vw)',
      }}
    >
      {/* Inline expandable physics parameters tray above the dock */}
      {showTuning && !collapsed && (
        <div className="mb-2 w-full rounded-xl border border-[#d1d6de] bg-[#ffffffeb] px-5 py-3.5 shadow-[0_8px_28px_rgba(20,23,28,0.08)]">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-xs font-semibold text-[#14171c]">
              Parametri fisici Rapier e game feel
            </span>
            <button
              onClick={onResetParams}
              className="text-xs font-medium text-[#555e6d] hover:text-[#14171c] transition-colors cursor-pointer"
            >
              Ripristina default
            </button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 text-xs">
            <label className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[#4c5563]">
                <span>Gravità</span>
                <span className="font-mono tabular-nums text-[#14171c]">
                  {params.gravity.toFixed(0)}
                </span>
              </div>
              <input
                type="range"
                className="lab-slider"
                min={14}
                max={34}
                step={1}
                value={params.gravity}
                onChange={(e) =>
                  onChangeParams({ ...params, gravity: Number(e.target.value) })
                }
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[#4c5563]">
                <span>Velocità</span>
                <span className="font-mono tabular-nums text-[#14171c]">
                  {params.moveSpeed.toFixed(1)}
                </span>
              </div>
              <input
                type="range"
                className="lab-slider"
                min={5}
                max={14}
                step={0.2}
                value={params.moveSpeed}
                onChange={(e) =>
                  onChangeParams({ ...params, moveSpeed: Number(e.target.value) })
                }
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[#4c5563]">
                <span>Air steering</span>
                <span className="font-mono tabular-nums text-[#14171c]">
                  {Math.round(params.airSteering * 100)}%
                </span>
              </div>
              <input
                type="range"
                className="lab-slider"
                min={0.1}
                max={1.4}
                step={0.05}
                value={params.airSteering}
                onChange={(e) =>
                  onChangeParams({ ...params, airSteering: Number(e.target.value) })
                }
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[#4c5563]">
                <span>Hold jump</span>
                <span className="font-mono tabular-nums text-[#14171c]">
                  {params.holdJumpBoost.toFixed(2)}×
                </span>
              </div>
              <input
                type="range"
                className="lab-slider"
                min={0.4}
                max={1.5}
                step={0.05}
                value={params.holdJumpBoost}
                onChange={(e) =>
                  onChangeParams({ ...params, holdJumpBoost: Number(e.target.value) })
                }
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[#4c5563]">
                <span>Rail coyote</span>
                <span className="font-mono tabular-nums text-[#14171c]">
                  {Math.round(params.railCoyoteTime * 1000)}ms
                </span>
              </div>
              <input
                type="range"
                className="lab-slider"
                min={0.05}
                max={0.45}
                step={0.01}
                value={params.railCoyoteTime}
                onChange={(e) =>
                  onChangeParams({
                    ...params,
                    railCoyoteTime: Number(e.target.value),
                  })
                }
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[#4c5563]">
                <span>Soglia walk</span>
                <span className="font-mono tabular-nums text-[#14171c]">
                  {Math.round(params.analogWalkRatio * 100)}%
                </span>
              </div>
              <input
                type="range"
                className="lab-slider"
                min={0.18}
                max={0.6}
                step={0.02}
                value={params.analogWalkRatio}
                onChange={(e) =>
                  onChangeParams({
                    ...params,
                    analogWalkRatio: Number(e.target.value),
                  })
                }
              />
            </label>
          </div>
        </div>
      )}

      {/* Expandable ML & Reinforcement Learning Telemetry Panel above the dock */}
      {isGeneratorTab && showMlDetails && !collapsed && (
        <div className="mb-2 w-full rounded-xl border border-[#d1d6de] bg-[#ffffffeb] px-4 py-3 shadow-[0_8px_28px_rgba(20,23,28,0.08)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e8ecf2] pb-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="font-semibold text-[#14171c]">
                Telemetria ML · Rinforzo & Generalizzazione
              </span>
              <span className="font-mono text-[11px] tabular-nums text-[#555e6d]">
                {mlStats.backend === 'webgpu' ? 'WebGPU WGSL' : 'CPU Float32'} · Curriculum {mlStats.coursesPerGen}× percorsi/gen
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
              <span className="text-[#14653f]">
                +{mlStats.bestReward} rinforzo
              </span>
              <span className="text-[#9e3e12]">
                -{mlStats.bestPenalty} penalità
              </span>
              <span className="text-[#4a5362]">
                Chain {mlStats.bestChainScore}
              </span>
              <span className="text-[#4a5362]">
                CP {mlStats.checkpointRecoveries}{mlStats.lastCriticalElement ? ` (${mlStats.lastCriticalElement})` : ''}
              </span>
              <span
                className={
                  mlStats.courseCompletions >= mlStats.targetCompletions
                    ? 'text-[#14653f] font-semibold'
                    : 'text-[#4a5362]'
                }
              >
                Arrivi {mlStats.courseCompletions}/{mlStats.targetCompletions}
              </span>
              {mlStats.liveFloorFalls > 0 && (
                <span className="text-[#9e3e12]">
                  Cadute {mlStats.liveFloorFalls}
                </span>
              )}
              <span className="text-[#4a5362]">
                Livelli {mlStats.levelsCleared}
              </span>
              <span className="text-[#14171c] font-semibold">
                Netto {mlStats.bestFitness}
              </span>
            </div>
          </div>

          <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-x-4 gap-y-2 text-[11px]">
            <div>
              <div className="text-[#677181]">Tentativi totali</div>
              <div className="font-mono tabular-nums text-sm font-semibold text-[#14171c]">
                {mlStats.attempts.toLocaleString('it-IT')}
              </div>
              <div className="font-mono tabular-nums text-[10px] text-[#677181]">
                {mlStats.attemptsPerSec > 0 ? `${mlStats.attemptsPerSec} ep/s` : 'pronto'}
              </div>
            </div>

            <div>
              <div className="text-[#677181]">Generazione</div>
              <div className="font-mono tabular-nums text-sm font-semibold text-[#14171c]">
                {mlStats.generation}
              </div>
              <div className="font-mono tabular-nums text-[10px] text-[#677181]">
                pop. {mlStats.populationSize}×{mlStats.coursesPerGen}
              </div>
            </div>

            <div>
              <div className="text-[#677181]">Rinforzo medio</div>
              <div className="font-mono tabular-nums text-sm font-semibold text-[#14653f]">
                +{mlStats.lastAvgReward}
              </div>
              <div className="font-mono tabular-nums text-[10px] text-[#677181]">
                best +{mlStats.bestReward}
              </div>
            </div>

            <div>
              <div className="text-[#677181]">Penalità media</div>
              <div className="font-mono tabular-nums text-sm font-semibold text-[#9e3e12]">
                -{mlStats.lastAvgPenalty}
              </div>
              <div className="font-mono tabular-nums text-[10px] text-[#677181]">
                best -{mlStats.bestPenalty}
              </div>
            </div>

            <div>
              <div className="text-[#677181]">Stalli & riavvii</div>
              <div className="font-mono tabular-nums text-sm font-semibold text-[#14171c]">
                {mlStats.totalStalls.toLocaleString('it-IT')}
              </div>
              <div className="font-mono tabular-nums text-[10px] text-[#9e3e12]">
                ult. gen: {mlStats.lastGenStalls}
              </div>
            </div>

            <div>
              <div className="text-[#677181]">Generalizzazione</div>
              <div className={`font-mono tabular-nums text-sm font-semibold ${mlStats.generalizationPct >= 80 ? 'text-[#14653f]' : 'text-[#14171c]'}`}>
                {mlStats.generalizationPct}%
              </div>
              <div className="font-mono tabular-nums text-[10px] text-[#677181]">
                su percorsi inediti
              </div>
            </div>
          </div>

          {/* Per-element chaining mastery bars */}
          <div className="mt-2.5 grid grid-cols-3 sm:grid-cols-5 gap-x-2.5 gap-y-1.5 border-t border-[#e8ecf2] pt-2">
            {(
              [
                ['belt', 'Nastro'],
                ['slope_ribbon', 'Onda'],
                ['vault', 'Vault'],
                ['quick_turn', 'Q-Turn'],
                ['ramp', 'Rampa'],
                ['overhang', 'Trave'],
                ['air_steer', 'Air-S'],
                ['bridge', 'Ponte'],
                ['jump_chain', 'Salti'],
                ['rail', 'Rail'],
                ['lift', 'Lift'],
                ['wall_run', 'Wall'],
                ['swing', 'Swing'],
                ['acrobatics', 'Combo'],
                ['carve', 'Carve'],
              ] as const
            ).map(([key, label]) => {
              const pct = mlStats.elementMastery[key] ?? 0;
              return (
                <div key={key} className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-[#4a5362] truncate">{label}</span>
                    <span className="font-mono tabular-nums text-[#14171c]">
                      {pct}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#e6eaf0]">
                    <div
                      className="h-full rounded-full transition-all duration-200"
                      style={{
                        width: `${pct}%`,
                        backgroundColor:
                          pct >= 80 ? '#1e8e5a' : pct >= 40 ? '#d95d24' : '#8b95a5',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Collapse / Expand tab handle attached to top edge of dock */}
      <button
        onClick={onToggleCollapsed}
        title="Mostra o nascondi controlli (H)"
        className="flex items-center gap-1.5 rounded-t-lg border border-b-0 border-[#d1d6de] bg-[#fffffff0] px-3.5 py-1 text-[11px] font-medium text-[#434c5a] hover:text-[#14171c] transition-colors cursor-pointer"
      >
        {collapsed ? (
          <>
            <ChevronUp className="h-3.5 w-3.5" />
            <span>Comandi</span>
          </>
        ) : (
          <>
            <ChevronDown className="h-3.5 w-3.5" />
            <span>Nascondi</span>
          </>
        )}
      </button>

      {/* Main unified bottom dock container */}
      <div className="w-full rounded-xl border border-[#d1d6de] bg-[#fffffff0] px-3 py-2.5 shadow-[0_12px_36px_rgba(20,23,28,0.1)]">
        {/* Row 1: Category tabs + Generatore AI tab + mechanic buttons / ML panel */}
        <div className="flex flex-col gap-2 border-b border-[#e5e8ee] pb-2.5">
          <div className="flex items-center justify-between gap-2 overflow-x-auto thin-scroll">
            <div className="flex items-center gap-1 shrink-0">
              {MECHANIC_CATEGORIES.map((cat) => {
                const isActive = !isGeneratorTab && cat.id === effectiveCat;
                return (
                  <button
                    key={cat.id}
                    onClick={() => {
                      setSelectedCat(cat.id);
                      const first = baseMechanics.find((m) => m.category === cat.id);
                      if (first && (activeMechanic === 'generated_course' || currentMeta?.category !== cat.id)) {
                        onSelectMechanic(first.id);
                      }
                    }}
                    className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#14171c] text-white'
                        : 'text-[#525b6b] hover:bg-[#edf0f4] hover:text-[#14171c]'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}

              <button
                onClick={() => {
                  setSelectedCat('generator');
                  if (activeMechanic !== 'generated_course') {
                    onGenerateCourse(coursePreset);
                  }
                }}
                className={`flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  isGeneratorTab
                    ? 'bg-[#d95d24] text-white'
                    : 'text-[#9e3e12] bg-[#fdf3ee] hover:bg-[#f9e4d8]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Generatore AI</span>
              </button>
            </div>
            <span className="hidden sm:inline text-[11px] font-mono tabular-nums text-[#677181] whitespace-nowrap shrink-0">
              {isGeneratorTab
                ? `Seed #${courseSeed ?? '----'}`
                : currentMeta
                  ? `${String(currentMeta.index).padStart(2, '0')} / ${baseMechanics.length}`
                  : ''}
            </span>
          </div>

          {!isGeneratorTab ? (
            <div className="flex items-center gap-1.5 overflow-x-auto thin-scroll pb-0.5">
              {visibleMechanics.map((m) => {
                const active = m.id === activeMechanic;
                return (
                  <button
                    key={m.id}
                    onClick={() => onSelectMechanic(m.id)}
                    className={`whitespace-nowrap shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-[#d95d24] bg-[#fdf3ee] text-[#9e3e12]'
                        : 'border-[#dfe3ea] bg-white text-[#2f3642] hover:border-[#b7bec9] hover:bg-[#f7f8fa]'
                    }`}
                  >
                    <span className="font-mono text-[10px] mr-1 opacity-65 tabular-nums">
                      {String(m.index).padStart(2, '0')}
                    </span>
                    {m.title}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5 text-xs">
              {/* Left actions: length selector + generate + train + run */}
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center rounded-md border border-[#d6dbe3] bg-[#f4f6f9] p-0.5">
                  {(['medium', 'long', 'epic'] as CourseLengthPreset[]).map((p) => (
                    <button
                      key={p}
                      onClick={() => {
                        onChangeCoursePreset(p);
                      }}
                      className={`whitespace-nowrap rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        coursePreset === p
                          ? 'bg-white text-[#14171c] shadow-xs'
                          : 'text-[#5b6472] hover:text-[#14171c]'
                      }`}
                    >
                      {p === 'medium' ? 'Medio' : p === 'long' ? 'Lungo' : 'Epico'}
                    </button>
                  ))}
                </div>

                <button
                  onClick={() => onGenerateCourse(coursePreset)}
                  className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#14171c] bg-[#14171c] px-2.5 py-1.5 font-medium text-white hover:bg-[#2a303a] transition-colors cursor-pointer"
                >
                  <Shuffle className="h-3.5 w-3.5" />
                  <span>Genera percorso</span>
                </button>

                {/* Target clean completions X required before auto-stopping training */}
                <div
                  className="flex items-center rounded-md border border-[#d6dbe3] bg-[#f4f6f9] p-0.5"
                  title="Numero minimo di completamenti puliti (X) prima di terminare l’addestramento"
                >
                  {[1, 3, 5, 10].map((x) => (
                    <button
                      key={x}
                      onClick={() => onChangeTargetCompletions(x)}
                      className={`whitespace-nowrap rounded px-1.5 py-1 font-mono text-[10px] font-medium transition-colors cursor-pointer ${
                        targetCompletions === x
                          ? 'bg-white text-[#14171c] shadow-xs'
                          : 'text-[#5b6472] hover:text-[#14171c]'
                      }`}
                    >
                      {x}×
                    </button>
                  ))}
                </div>

                {mlStats.isTraining ? (
                  <button
                    onClick={onStopTraining}
                    className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#b43c1e] bg-[#fdf3ee] px-2.5 py-1.5 font-medium text-[#9e3e12] hover:bg-[#f8dfd3] transition-colors cursor-pointer"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    <span>Ferma ({mlStats.courseCompletions}/{targetCompletions})</span>
                  </button>
                ) : (
                  <button
                    onClick={onStartTraining}
                    className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#d95d24] bg-[#fdf3ee] px-2.5 py-1.5 font-medium text-[#9e3e12] hover:bg-[#f8e2d6] transition-colors cursor-pointer"
                  >
                    <BrainCircuit className="h-3.5 w-3.5" />
                    <span>{mlStats.policyReady ? 'Rinforza AI' : 'Auto-addestra AI'}</span>
                  </button>
                )}

                <button
                  onClick={onToggleAI}
                  disabled={!mlStats.policyReady && !mlStats.isTraining}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1.5 font-medium transition-colors ${
                    aiActive
                      ? 'border-[#1e8e5a] bg-[#eaf7f0] text-[#14653f] cursor-pointer'
                      : mlStats.policyReady
                        ? 'border-[#d6dbe3] bg-white text-[#2f3642] hover:bg-[#f4f6f9] cursor-pointer'
                        : 'border-[#e2e6ec] bg-[#f7f8fa] text-[#9aa3b2] cursor-not-allowed'
                  }`}
                >
                  <Play className="h-3 w-3" />
                  <span>{aiActive ? 'AI attiva' : 'Esegui AI'}</span>
                </button>

                <button
                  onClick={() => setShowMlDetails((v) => !v)}
                  className={`flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1.5 font-medium transition-colors cursor-pointer ${
                    showMlDetails
                      ? 'border-[#14171c] bg-[#14171c] text-white'
                      : 'border-[#d6dbe3] bg-white text-[#2f3642] hover:bg-[#f4f6f9]'
                  }`}
                  title="Mostra o nascondi metriche di rinforzo, penalità e generalizzazione"
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Dati ML</span>
                </button>

                <button
                  onClick={onResetBrain}
                  className="flex items-center justify-center rounded-md border border-[#d6dbe3] bg-white p-1.5 text-[#5b6472] hover:border-[#b43c1e] hover:text-[#9e3e12] transition-colors cursor-pointer"
                  title="Azzera i pesi della rete neurale"
                  aria-label="Azzera rete"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Right quiet ML telemetry + dual inline SVG learning curve */}
              <div className="flex items-center gap-2.5 font-mono text-[11px] tabular-nums text-[#3f4756]">
                <span>#{mlStats.attempts.toLocaleString('it-IT')}</span>
                <span className="text-[#a6aebc]" aria-hidden="true">·</span>
                <span className="text-[#14653f]">+{mlStats.bestReward}</span>
                <span className="text-[#9e3e12]">-{mlStats.bestPenalty}</span>
                <span className="hidden md:inline text-[#a6aebc]" aria-hidden="true">·</span>
                <span className={`hidden md:inline ${mlStats.solved ? 'text-[#14653f] font-semibold' : ''}`}>
                  Gen. {mlStats.generalizationPct}%
                </span>

                {/* Compact inline SVG sparkline: Reward (green), Penalty (terracotta), Net Fitness (dark) */}
                <svg
                  width="92"
                  height="24"
                  viewBox="0 0 92 24"
                  className="hidden sm:block shrink-0"
                  aria-label="Curva rinforzo, penalità e fitness netto"
                >
                  <line x1="0" y1="22" x2="92" y2="22" stroke="#d9dde5" strokeWidth="1" />
                  {mlStats.fitnessHistory.length > 1 && (() => {
                    const fHist = mlStats.fitnessHistory;
                    const rHist = mlStats.rewardHistory;
                    const pHist = mlStats.penaltyHistory;
                    const all = [...fHist, ...rHist, ...pHist];
                    const minV = Math.min(...all);
                    const maxV = Math.max(...all);
                    const span = Math.max(20, maxV - minV);
                    const toPts = (arr: number[]) =>
                      arr
                        .map((v, i) => {
                          const px = (i / Math.max(1, arr.length - 1)) * 90 + 1;
                          const py = 21 - ((v - minV) / span) * 19;
                          return `${px.toFixed(1)},${py.toFixed(1)}`;
                        })
                        .join(' ');
                    return (
                      <>
                        <polyline
                          fill="none"
                          stroke="#d95d24"
                          strokeWidth="1.2"
                          strokeDasharray="2 2"
                          points={toPts(pHist)}
                        />
                        <polyline
                          fill="none"
                          stroke="#1e8e5a"
                          strokeWidth="1.4"
                          points={toPts(rHist)}
                        />
                        <polyline
                          fill="none"
                          stroke="#14171c"
                          strokeWidth="1.8"
                          strokeLinejoin="round"
                          strokeLinecap="round"
                          points={toPts(fHist)}
                        />
                      </>
                    );
                  })()}
                </svg>
              </div>
            </div>
          )}
        </div>

        {/* Row 2: Transport, Renderer switch, Visual helpers, Tuning */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            {/* Auto-demo vs Manual control segmented switch */}
            <div className="flex items-center rounded-md border border-[#d6dbe3] bg-[#f4f6f9] p-0.5">
              <button
                onClick={() => onToggleMode('demo')}
                className={`flex items-center gap-1 whitespace-nowrap rounded px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                  activeMode === 'demo'
                    ? 'bg-white text-[#14171c] shadow-xs'
                    : 'text-[#5b6472] hover:text-[#14171c]'
                }`}
              >
                <Play className="h-3 w-3" />
                <span>Auto-demo</span>
              </button>
              <button
                onClick={() => onToggleMode('manual')}
                className={`flex items-center gap-1 whitespace-nowrap rounded px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                  activeMode === 'manual'
                    ? 'bg-white text-[#14171c] shadow-xs'
                    : 'text-[#5b6472] hover:text-[#14171c]'
                }`}
              >
                <Gamepad2 className="h-3 w-3" />
                <span>Manuale</span>
              </button>
            </div>

            <button
              onClick={onReset}
              className="flex items-center gap-1 whitespace-nowrap rounded-md border border-[#d6dbe3] bg-white px-2.5 py-1.5 font-medium text-[#2f3642] hover:bg-[#f4f6f9] transition-colors cursor-pointer"
              title="Riavvia stazione (R)"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Reset</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Renderer backend switch: Three.js PBR vs Raytracer WebGPU / GL2 */}
            <button
              onClick={() =>
                onChangeRenderer(rendererMode === 'webgl' ? 'raytracer' : 'webgl')
              }
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
                rendererMode === 'raytracer'
                  ? 'border-[#d95d24] bg-[#fdf3ee] text-[#9e3e12]'
                  : 'border-[#d6dbe3] bg-white text-[#2f3642] hover:bg-[#f4f6f9]'
              }`}
              title="Alterna fra Three.js PBR e Raytracer WebGPU (fallback WebGL2)"
            >
              <Cpu className="h-3.5 w-3.5" />
              <span>{rtBadge}</span>
            </button>

            <button
              onClick={onToggleVectors}
              className={`flex items-center gap-1 whitespace-nowrap rounded-md border px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
                showVectors
                  ? 'border-[#14171c] bg-[#14171c] text-white'
                  : 'border-[#d6dbe3] bg-white text-[#2f3642] hover:bg-[#f4f6f9]'
              }`}
              title="Mostra raycast suolo, vettore velocità e normali muro"
            >
              <Compass className="h-3.5 w-3.5" />
              <span>Vettori</span>
            </button>

            <button
              onClick={onToggleEdges}
              className={`flex items-center gap-1 whitespace-nowrap rounded-md border px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
                showEdges
                  ? 'border-[#14171c] bg-[#14171c] text-white'
                  : 'border-[#d6dbe3] bg-white text-[#2f3642] hover:bg-[#f4f6f9]'
              }`}
              title="Mostra contorni architettonici degli ostacoli"
            >
              <Grid className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Bordi</span>
            </button>

            <button
              onClick={cycleCamera}
              className="flex items-center gap-1 whitespace-nowrap rounded-md border border-[#d6dbe3] bg-white px-2.5 py-1.5 font-medium text-[#2f3642] hover:bg-[#f4f6f9] transition-colors cursor-pointer"
              title="Cambia modalità telecamera"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>{cameraLabel}</span>
            </button>

            <button
              onClick={() => setShowTuning((v) => !v)}
              className={`flex items-center gap-1 whitespace-nowrap rounded-md border px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
                showTuning
                  ? 'border-[#14171c] bg-[#14171c] text-white'
                  : 'border-[#d6dbe3] bg-white text-[#2f3642] hover:bg-[#f4f6f9]'
              }`}
              title="Apri parametri fisici regolabili"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Parametri</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
