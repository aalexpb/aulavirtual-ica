import type { AdditionalReactionKey, LiveReactionEvent } from '../types/classroom';
import {
  AdditionalReactionGlyph,
  getAdditionalReactionMeta,
  getEffectReactionMeta,
  getStandardReactionMeta,
} from './ReactionsMenu';

interface ClassroomReactionsOverlayProps {
  reactions: LiveReactionEvent[];
}

const FLOAT_LEFT_SLOTS = [
  'left-[10%]',
  'left-[24%]',
  'left-[38%]',
  'left-[54%]',
  'left-[68%]',
  'left-[80%]',
];

const PARTICLE_LEFT_CLASSES = [
  'left-[6%]',
  'left-[14%]',
  'left-[22%]',
  'left-[30%]',
  'left-[38%]',
  'left-[46%]',
  'left-[54%]',
  'left-[62%]',
  'left-[70%]',
  'left-[78%]',
  'left-[86%]',
  'left-[92%]',
];

const PARTICLE_DELAY_CLASSES = [
  '[animation-delay:0ms]',
  '[animation-delay:110ms]',
  '[animation-delay:220ms]',
  '[animation-delay:340ms]',
  '[animation-delay:460ms]',
  '[animation-delay:580ms]',
  '[animation-delay:700ms]',
  '[animation-delay:820ms]',
  '[animation-delay:160ms]',
  '[animation-delay:280ms]',
  '[animation-delay:400ms]',
  '[animation-delay:520ms]',
];

const PARTICLE_SIZE_CLASSES = [
  'text-3xl',
  'text-4xl',
  'text-5xl',
  'text-3xl',
  'text-4xl',
  'text-5xl',
  'text-4xl',
  'text-3xl',
  'text-5xl',
  'text-4xl',
  'text-3xl',
  'text-4xl',
];

const CONFETTI_COLORS = [
  'bg-[#e7c77f]',
  'bg-sky-400',
  'bg-rose-400',
  'bg-emerald-400',
  'bg-[#f8fafc]',
  'bg-amber-300',
];

const CONFETTI_SHAPES = [
  'w-2.5 h-5 rounded-xs',
  'w-3 h-3 rounded-full',
  'w-2 h-4 rounded-xs',
  'w-3.5 h-2 rounded-xs',
];

const BALLOON_EMOJIS = ['🎈', '🎈', '🎈', '🎈', '🎈', '🎈', '🎈', '🎈', '🎈', '🎈', '🎈', '🎈'];

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function EffectBurst({ event }: { event: LiveReactionEvent }) {
  const meta = getEffectReactionMeta(event.key);
  if (!meta) return null;

  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none">
      {/* Effect caption banner */}
      <div className="absolute bottom-6 left-1/2 animate-ica-effect-banner inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#0a1a30]/92 border border-[#e7c77f]/60 shadow-xl text-xs font-semibold text-[#f8fafc] whitespace-nowrap">
        <span className="text-base" aria-hidden="true">
          {meta.emoji}
        </span>
        <span className="text-[#e7c77f]">{event.senderName}</span>
        <span className="text-[#b4c5dc]">envió {meta.label.toLowerCase()}</span>
      </div>

      {/* Confetti shower */}
      {event.key === 'confetti' &&
        Array.from({ length: 24 }).map((_, idx) => {
          const leftClass = PARTICLE_LEFT_CLASSES[idx % PARTICLE_LEFT_CLASSES.length];
          const delayClass = PARTICLE_DELAY_CLASSES[idx % PARTICLE_DELAY_CLASSES.length];
          const colorClass = CONFETTI_COLORS[idx % CONFETTI_COLORS.length];
          const shapeClass = CONFETTI_SHAPES[idx % CONFETTI_SHAPES.length];
          return (
            <span
              key={idx}
              className={`absolute top-0 ${leftClass} ${delayClass} ${colorClass} ${shapeClass} animate-ica-effect-confetti opacity-0`}
            />
          );
        })}

      {/* Balloons rising */}
      {event.key === 'balloon' &&
        BALLOON_EMOJIS.map((emoji, idx) => (
          <span
            key={idx}
            className={`absolute bottom-0 ${PARTICLE_LEFT_CLASSES[idx]} ${PARTICLE_DELAY_CLASSES[idx]} ${PARTICLE_SIZE_CLASSES[idx]} animate-ica-effect-balloon opacity-0 drop-shadow-md`}
            aria-hidden="true"
          >
            {emoji}
          </span>
        ))}

      {/* Rockets launching diagonally upward */}
      {event.key === 'rocket' &&
        [1, 3, 5, 7, 9].map((slotIdx, i) => (
          <span
            key={i}
            className={`absolute bottom-0 ${PARTICLE_LEFT_CLASSES[slotIdx]} ${PARTICLE_DELAY_CLASSES[i * 2]} text-5xl animate-ica-effect-rocket opacity-0 drop-shadow-lg`}
            aria-hidden="true"
          >
            🚀
          </span>
        ))}

      {/* Thumbs up, Laugh, Heart buoyant rising clouds */}
      {(event.key === 'thumbs_up' || event.key === 'laugh' || event.key === 'heart') &&
        Array.from({ length: 12 }).map((_, idx) => (
          <span
            key={idx}
            className={`absolute bottom-0 ${PARTICLE_LEFT_CLASSES[idx]} ${PARTICLE_DELAY_CLASSES[idx]} ${PARTICLE_SIZE_CLASSES[idx]} animate-ica-effect-rise-sway opacity-0 drop-shadow-md`}
            aria-hidden="true"
          >
            {meta.emoji}
          </span>
        ))}
    </div>
  );
}

export function ClassroomReactionsOverlay({ reactions }: ClassroomReactionsOverlayProps) {
  if (reactions.length === 0) return null;

  const effectEvents = reactions.filter((r) => r.category === 'effect');
  const floatingEvents = reactions.filter((r) => r.category !== 'effect');

  return (
    <div
      aria-live="polite"
      className="absolute inset-0 z-30 pointer-events-none overflow-hidden select-none"
    >
      {/* Full-stage "Enviar con efectos" animations */}
      {effectEvents.map((ev) => (
        <EffectBurst key={ev.id} event={ev} />
      ))}

      {/* Floating standard & additional reactions */}
      {floatingEvents.map((ev) => {
        const slot = FLOAT_LEFT_SLOTS[hashString(ev.id) % FLOAT_LEFT_SLOTS.length];
        const stdMeta = ev.category === 'reaction' ? getStandardReactionMeta(ev.key) : null;
        const addMeta = ev.category === 'additional' ? getAdditionalReactionMeta(ev.key) : null;

        if (!stdMeta && !addMeta) return null;

        return (
          <div
            key={ev.id}
            className={`absolute bottom-8 ${slot} -translate-x-1/2 animate-ica-reaction-float flex flex-col items-center gap-1`}
          >
            <div className="px-3 py-1.5 rounded-2xl bg-[#0a1a30]/92 border border-[#1c3556] shadow-xl flex items-center gap-2">
              {stdMeta ? (
                <span className="text-2xl leading-none" aria-hidden="true">
                  {stdMeta.emoji}
                </span>
              ) : (
                <AdditionalReactionGlyph kind={ev.key as AdditionalReactionKey} size="md" />
              )}
              <div className="text-left leading-tight">
                <p className="text-[11px] font-semibold text-[#f8fafc] whitespace-nowrap">
                  {ev.senderName}
                </p>
                <p className="text-[10px] font-medium text-[#e7c77f] whitespace-nowrap">
                  {stdMeta ? stdMeta.label : addMeta?.label}
                </p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
