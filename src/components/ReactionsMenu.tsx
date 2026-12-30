import { useEffect, useRef } from 'react';
import {
  Check,
  ChevronsLeft,
  ChevronsRight,
  Coffee,
  Hand,
  Hourglass,
  X,
} from 'lucide-react';
import type {
  AdditionalReactionKey,
  EffectReactionKey,
  StandardReactionKey,
} from '../types/classroom';

export interface ReactionOptionMeta<K extends string> {
  key: K;
  label: string;
  emoji: string;
}

export const EFFECT_REACTIONS: ReadonlyArray<ReactionOptionMeta<EffectReactionKey>> = [
  { key: 'balloon', label: 'Globo', emoji: '🎈' },
  { key: 'rocket', label: 'Cohete', emoji: '🚀' },
  { key: 'thumbs_up', label: 'Pulgar arriba', emoji: '👍' },
  { key: 'laugh', label: 'Carcajada', emoji: '😂' },
  { key: 'confetti', label: 'Confeti', emoji: '🎉' },
  { key: 'heart', label: 'Corazón', emoji: '❤️' },
];

export const STANDARD_REACTIONS: ReadonlyArray<ReactionOptionMeta<StandardReactionKey>> = [
  { key: 'clap', label: 'Aplausos', emoji: '👏' },
  { key: 'thumbs_up', label: 'Me gusta', emoji: '👍' },
  { key: 'heart', label: 'Corazón', emoji: '❤️' },
  { key: 'laugh', label: 'Risa', emoji: '😂' },
  { key: 'wow', label: 'Sorpresa', emoji: '😮' },
  { key: 'celebrate', label: 'Celebración', emoji: '🎉' },
];

export const ADDITIONAL_REACTIONS: ReadonlyArray<ReactionOptionMeta<AdditionalReactionKey>> = [
  { key: 'yes', label: 'Sí', emoji: '✓' },
  { key: 'no', label: 'No', emoji: '✕' },
  { key: 'slower', label: 'Más despacio', emoji: '⏪' },
  { key: 'faster', label: 'Más rápido', emoji: '⏩' },
  { key: 'coffee', label: 'Café', emoji: '☕' },
];

export function getStandardReactionMeta(key: string): ReactionOptionMeta<StandardReactionKey> | null {
  return STANDARD_REACTIONS.find((item) => item.key === key) ?? null;
}

export function getEffectReactionMeta(key: string): ReactionOptionMeta<EffectReactionKey> | null {
  return EFFECT_REACTIONS.find((item) => item.key === key) ?? null;
}

export function getAdditionalReactionMeta(
  key: string | null | undefined,
): ReactionOptionMeta<AdditionalReactionKey> | null {
  if (!key) return null;
  return ADDITIONAL_REACTIONS.find((item) => item.key === key) ?? null;
}

export function AdditionalReactionGlyph({
  kind,
  size = 'md',
}: {
  kind: AdditionalReactionKey;
  size?: 'sm' | 'md';
}) {
  const circleClass = size === 'sm' ? 'w-5 h-5' : 'w-6 h-6';
  const iconClass = size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5';

  if (kind === 'yes') {
    return (
      <span
        className={`${circleClass} rounded-full bg-emerald-600 text-white inline-flex items-center justify-center shrink-0`}
      >
        <Check className={`${iconClass} stroke-[2.8]`} aria-hidden="true" />
      </span>
    );
  }
  if (kind === 'no') {
    return (
      <span
        className={`${circleClass} rounded-full bg-rose-600 text-white inline-flex items-center justify-center shrink-0`}
      >
        <X className={`${iconClass} stroke-[2.8]`} aria-hidden="true" />
      </span>
    );
  }
  if (kind === 'slower') {
    return (
      <span
        className={`${circleClass} rounded-full bg-slate-500 text-white inline-flex items-center justify-center shrink-0`}
      >
        <ChevronsLeft className={`${iconClass} stroke-[2.5]`} aria-hidden="true" />
      </span>
    );
  }
  if (kind === 'faster') {
    return (
      <span
        className={`${circleClass} rounded-full bg-sky-500 text-white inline-flex items-center justify-center shrink-0`}
      >
        <ChevronsRight className={`${iconClass} stroke-[2.5]`} aria-hidden="true" />
      </span>
    );
  }
  return (
    <span
      className={`${circleClass} rounded-full bg-amber-800/80 text-amber-100 inline-flex items-center justify-center shrink-0`}
    >
      <Coffee className={iconClass} aria-hidden="true" />
    </span>
  );
}

interface ReactionsMenuProps {
  open: boolean;
  anchorRect: DOMRect | null;
  handRaised: boolean;
  away: boolean;
  activeStatusReaction: AdditionalReactionKey | null;
  onSendEffect: (key: EffectReactionKey) => void;
  onSendReaction: (key: StandardReactionKey) => void;
  onToggleAdditional: (key: AdditionalReactionKey) => void;
  onToggleHand: () => void;
  onToggleAway: () => void;
  onClose: () => void;
}

export function ReactionsMenu({
  open,
  anchorRect,
  handRaised,
  away,
  activeStatusReaction,
  onSendEffect,
  onSendReaction,
  onToggleAdditional,
  onToggleHand,
  onToggleAway,
  onClose,
}: ReactionsMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (menuRef.current && menuRef.current.contains(target)) return;
      const triggerEl = (target as HTMLElement).closest?.('[data-reactions-trigger="true"]');
      if (triggerEl) return;
      onClose();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, open]);

  if (!open) return null;

  // Position cleanly centered above the trigger button while staying safely inside the viewport
  const menuWidth = 324;
  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const centerX = anchorRect ? anchorRect.left + anchorRect.width / 2 : viewportWidth / 2;
  const clampedLeft = Math.max(12, Math.min(viewportWidth - menuWidth - 12, centerX - menuWidth / 2));
  const bottomOffset = anchorRect
    ? Math.max(72, window.innerHeight - anchorRect.top + 10)
    : 76;

  return (
    <div
      ref={menuRef}
      role="dialog"
      aria-label="Panel de reacciones"
      style={{
        left: `${Math.round(clampedLeft)}px`,
        bottom: `${Math.round(bottomOffset)}px`,
        width: `${menuWidth}px`,
      }}
      className="fixed z-50 rounded-2xl bg-[#0a1a30]/98 backdrop-blur-md border border-[#1c3556] shadow-2xl p-3.5 space-y-3 text-[#f8fafc]"
    >
      {/* Enviar con efectos */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold text-[#9db2cb] text-center tracking-wide">
          Enviar con efectos
        </p>
        <div className="grid grid-cols-6 gap-1.5">
          {EFFECT_REACTIONS.map((item) => (
            <button
              key={item.key}
              type="button"
              title={`Enviar efecto: ${item.label}`}
              aria-label={`Enviar efecto ${item.label}`}
              onClick={() => {
                onSendEffect(item.key);
                onClose();
              }}
              className="h-10 rounded-xl bg-[#0d1f38] hover:bg-[#152d4f] border border-[#1c3556] hover:border-[#e7c77f]/60 flex items-center justify-center text-lg transition-transform hover:scale-110 active:scale-95 cursor-pointer"
            >
              <span aria-hidden="true">{item.emoji}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Reacciones */}
      <div className="space-y-1.5 pt-0.5">
        <p className="text-[11px] font-semibold text-[#9db2cb] text-center tracking-wide">
          Reacciones
        </p>
        <div className="grid grid-cols-6 gap-1">
          {STANDARD_REACTIONS.map((item) => (
            <button
              key={item.key}
              type="button"
              title={item.label}
              aria-label={item.label}
              onClick={() => {
                onSendReaction(item.key);
                onClose();
              }}
              className="h-10 rounded-xl hover:bg-[#0d1f38] flex items-center justify-center text-xl transition-transform hover:scale-125 active:scale-95 cursor-pointer"
            >
              <span aria-hidden="true">{item.emoji}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Reacciones adicionales */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold text-[#9db2cb] text-center tracking-wide">
          Reacciones adicionales
        </p>
        <div className="grid grid-cols-5 gap-1.5">
          {ADDITIONAL_REACTIONS.map((item) => {
            const isActive = activeStatusReaction === item.key;
            return (
              <button
                key={item.key}
                type="button"
                title={isActive ? `Quitar «${item.label}»` : item.label}
                aria-label={item.label}
                aria-pressed={isActive}
                onClick={() => {
                  onToggleAdditional(item.key);
                  onClose();
                }}
                className={`h-10 rounded-xl border flex flex-col items-center justify-center transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[#142c4d] border-[#e7c77f] ring-1 ring-[#e7c77f]/50'
                    : 'bg-[#0d1f38] hover:bg-[#152d4f] border-[#1c3556]'
                }`}
              >
                <AdditionalReactionGlyph kind={item.key} size="sm" />
              </button>
            );
          })}
        </div>
      </div>

      <div className="border-t border-[#172d4a] pt-2.5 space-y-2">
        {/* Levantar la mano */}
        <button
          type="button"
          onClick={() => {
            onToggleHand();
            onClose();
          }}
          className={`w-full h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
            handRaised
              ? 'bg-[#e7c77f] hover:bg-[#f1d89b] border-[#e7c77f] text-[#061121]'
              : 'bg-[#0d1f38] hover:bg-[#152d4f] border-[#1c3556] text-[#f8fafc]'
          }`}
        >
          <Hand
            className={`w-4 h-4 ${handRaised ? 'text-[#061121]' : 'text-[#e7c77f]'}`}
            aria-hidden="true"
          />
          <span>{handRaised ? 'Bajar la mano' : 'Levantar la mano'}</span>
        </button>

        {/* Vuelvo enseguida */}
        <button
          type="button"
          onClick={() => {
            onToggleAway();
            onClose();
          }}
          className={`w-full h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
            away
              ? 'bg-amber-500/20 hover:bg-amber-500/30 border-[#e7c77f] text-[#e7c77f]'
              : 'bg-[#0d1f38] hover:bg-[#152d4f] border-[#1c3556] text-[#f8fafc]'
          }`}
        >
          <Hourglass className="w-4 h-4 text-[#e7c77f]" aria-hidden="true" />
          <span>{away ? 'Ya volví (quitar ausencia)' : 'Vuelvo enseguida'}</span>
        </button>
      </div>
    </div>
  );
}
