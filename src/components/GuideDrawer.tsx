import { X } from 'lucide-react';
import { MechanicMeta } from '../physics/types';

interface GuideDrawerProps {
  open: boolean;
  mechanic: MechanicMeta;
  onClose: () => void;
}

export function GuideDrawer({ open, mechanic, onClose }: GuideDrawerProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#14171c]/35 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl border border-[#d1d6de] bg-white p-6 shadow-[0_24px_60px_rgba(20,23,28,0.18)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#e8ebf0] pb-4">
          <div>
            <div className="text-xs font-mono text-[#687282] tabular-nums">
              Stazione {String(mechanic.index).padStart(2, '0')} · {mechanic.titleIt}
            </div>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#14171c]">
              {mechanic.title}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-[#dce0e7] p-2 text-[#4b5563] hover:bg-[#f4f6f9] hover:text-[#14171c] transition-colors cursor-pointer"
            aria-label="Chiudi guida"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-5 text-sm leading-relaxed text-[#323a46]">
          <section>
            <h3 className="text-xs font-semibold text-[#14171c]">
              Cos’è la meccanica
            </h3>
            <p className="mt-1">{mechanic.summary}</p>
          </section>

          <section>
            <h3 className="text-xs font-semibold text-[#14171c]">
              Perché migliora il game feel
            </h3>
            <p className="mt-1">{mechanic.gameFeel}</p>
          </section>

          <section>
            <h3 className="text-xs font-semibold text-[#14171c]">
              Come funziona nella simulazione (Rapier 3D)
            </h3>
            <p className="mt-1">{mechanic.implementation}</p>
          </section>

          <section className="rounded-xl border border-[#e5e8ee] bg-[#f6f7f9] p-4">
            <h3 className="text-xs font-semibold text-[#14171c]">
              Elementi chiave visualizzati
            </h3>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#4b5563]">
              {mechanic.highlights.map((h, i) => (
                <span key={h} className="whitespace-nowrap">
                  {i > 0 && <span className="mr-3 text-[#b5bcc8]">·</span>}
                  {h}
                </span>
              ))}
            </div>
          </section>

          <section className="border-t border-[#e8ebf0] pt-4 text-xs text-[#576171]">
            <div className="font-semibold text-[#14171c] mb-1.5">
              Comandi manuali (prendi il controllo in qualsiasi momento)
            </div>
            <div className="grid grid-cols-2 gap-y-1.5 gap-x-4">
              <div>
                <kbd className="font-mono text-[#14171c]">WASD / Frecce</kbd> Muovi
              </div>
              <div>
                <kbd className="font-mono text-[#14171c]">Spazio</kbd> Salta / Tieni per altezza
              </div>
              <div>
                <kbd className="font-mono text-[#14171c]">Shift / C</kbd> Slide / Dive in aria
              </div>
              <div>
                <kbd className="font-mono text-[#14171c]">E</kbd> Aggancia pendolo
              </div>
              <div>
                <kbd className="font-mono text-[#14171c]">F</kbd> Blocco mira (Facing)
              </div>
              <div>
                <kbd className="font-mono text-[#14171c]">Ctrl</kbd> Camminata analogica lenta
              </div>
              <div>
                <kbd className="font-mono text-[#14171c]">R</kbd> Reset stazione
              </div>
              <div>
                <kbd className="font-mono text-[#14171c]">H</kbd> Nascondi / mostra dock
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
