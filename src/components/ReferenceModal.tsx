import { X } from 'lucide-react';
import { MECHANICS } from '../data/mechanics';
import { MechanicId } from '../physics/types';

interface ReferenceModalProps {
  open: boolean;
  activeMechanic: MechanicId;
  onSelect: (id: MechanicId) => void;
  onClose: () => void;
}

/**
 * Interactive Reference Board showing the original diagram attached by the user
 * alongside direct jump buttons to inspect every single panel in live 3D.
 */
export function ReferenceModal({
  open,
  activeMechanic,
  onSelect,
  onClose,
}: ReferenceModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#14171c]/40 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#d1d6de] bg-white shadow-[0_24px_60px_rgba(20,23,28,0.2)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#e8ebf0] px-6 py-4">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-[#14171c]">
              Tavola di riferimento — 23 meccaniche
            </h2>
            <p className="text-xs text-[#5d6776]">
              Confronta lo schema originale con la simulazione 3D e clicca un pannello per caricarlo.
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-[#dce0e7] p-2 text-[#4b5563] hover:bg-[#f4f6f9] hover:text-[#14171c] transition-colors cursor-pointer"
            aria-label="Chiudi tavola"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-6 overflow-y-auto p-6 md:grid-cols-[360px_1fr] thin-scroll">
          {/* Original user-attached diagram */}
          <div className="flex flex-col items-center">
            <div className="w-full overflow-hidden rounded-xl border border-[#dce0e7] bg-[#f8f9fb] p-2">
              <img
                src="/assets/aistudio/image_9c1a9bdd.png"
                alt="Tavola di riferimento dei movimenti 3D"
                className="w-full h-auto rounded-lg object-contain"
              />
            </div>
          </div>

          {/* Clickable 23-mechanic index */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 content-start">
            {MECHANICS.map((m) => {
              const isActive = m.id === activeMechanic;
              return (
                <button
                  key={m.id}
                  onClick={() => {
                    onSelect(m.id);
                    onClose();
                  }}
                  className={`flex flex-col items-start rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                    isActive
                      ? 'border-[#d95d24] bg-[#fdf3ee]'
                      : 'border-[#e4e7ed] bg-[#fafbfc] hover:border-[#b7bec9] hover:bg-white'
                  }`}
                >
                  <div className="flex w-full items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-[#14171c]">
                      {m.title}
                    </span>
                    <span className="font-mono text-[11px] text-[#6d7686] tabular-nums">
                      {String(m.index).padStart(2, '0')}
                    </span>
                  </div>
                  <span className="mt-0.5 text-xs text-[#5d6776]">
                    {m.titleIt}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
