import { useEffect, useRef } from 'react';
import { Hand, Hourglass, Mic, MicOff, MonitorUp, Pin, PinOff } from 'lucide-react';
import type { ParticipantInfo } from '../types/classroom';
import { getInitials } from '../utils/classroomHelpers';
import { AdditionalReactionGlyph, getAdditionalReactionMeta } from './ReactionsMenu';

interface VideoTileProps {
  participant: ParticipantInfo;
  stream: MediaStream | null;
  isLocal: boolean;
  isPinned: boolean;
  isFeatured?: boolean;
  canHostControl: boolean;
  audioOutputId?: string;
  onTogglePin: (peerId: string) => void;
  onHostMute?: (peerId: string) => void;
  onHostLowerHand?: (peerId: string) => void;
}

export function VideoTile({
  participant,
  stream,
  isLocal,
  isPinned,
  isFeatured = false,
  canHostControl,
  audioOutputId,
  onTogglePin,
  onHostMute,
  onHostLowerHand,
}: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    if (stream) {
      el.play().catch(() => {
        // Autoplay fallback handled by user interaction
      });
    }
  }, [stream]);

  useEffect(() => {
    const el = videoRef.current as (HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!el || isLocal || !audioOutputId || typeof el.setSinkId !== 'function') return;
    el.setSinkId(audioOutputId).catch(() => {
      // Ignore unsupported sink errors
    });
  }, [audioOutputId, isLocal]);

  const hasLiveVideo =
    Boolean(stream) &&
    stream!.getVideoTracks().some((track) => track.readyState === 'live' && track.enabled) &&
    participant.camEnabled;

  const shouldMirror = isLocal;

  return (
    <div
      className={`group relative w-full h-full min-h-[150px] rounded-xl overflow-hidden bg-[#0a1a30] border transition-colors ${
        participant.handRaised
          ? 'border-[#e7c77f]'
          : isPinned
            ? 'border-[#e7c77f]/70'
            : 'border-[#172d4a]'
      }`}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={isLocal}
        className={`w-full h-full object-cover ${shouldMirror ? 'scale-x-[-1]' : ''} ${
          hasLiveVideo ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Camera-off avatar view */}
      {!hasLiveVideo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#09172b] p-4">
          <div
            className={`${
              isFeatured ? 'w-24 h-24 text-3xl' : 'w-16 h-16 text-xl'
            } rounded-full bg-[#0d1f38] border border-[#1c3556] flex items-center justify-center font-display font-semibold text-[#e7c77f] select-none`}
          >
            {getInitials(participant.name)}
          </div>
          <p className="text-xs text-[#9db2cb] text-center truncate max-w-[80%]">
            {participant.name}
          </p>
        </div>
      )}

      {/* Temporary absence overlay ("Vuelvo enseguida") */}
      {participant.away && (
        <div className="absolute inset-0 bg-[#061121]/65 backdrop-blur-[2px] flex items-center justify-center p-3 pointer-events-none">
          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#0a1a30]/95 border border-[#e7c77f]/65 shadow-lg text-xs font-semibold text-[#e7c77f]">
            <Hourglass className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Vuelvo enseguida</span>
          </div>
        </div>
      )}

      {/* Top-left: Hand raised, additional status reaction, or screen sharing alert */}
      <div className="absolute top-3 left-3 flex flex-wrap items-center gap-2 pointer-events-none">
        {participant.handRaised && (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#e7c77f] text-[#061121] text-xs font-semibold shadow-sm">
            <Hand className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Mano levantada</span>
          </div>
        )}
        {participant.statusReaction &&
          (() => {
            const meta = getAdditionalReactionMeta(participant.statusReaction);
            if (!meta) return null;
            return (
              <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#061121]/92 border border-[#1c3556] text-[#f8fafc] text-xs font-semibold shadow-sm">
                <AdditionalReactionGlyph kind={participant.statusReaction} size="sm" />
                <span>{meta.label}</span>
              </div>
            );
          })()}
        {participant.screenSharing && (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#061121]/90 border border-[#1c3556] text-[#e7c77f] text-xs font-medium">
            <MonitorUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Compartiendo pantalla</span>
          </div>
        )}
      </div>

      {/* Top-right: Hover / focus interactive controls */}
      <div className="absolute top-3 right-3 flex items-center gap-1.5 opacity-95 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
        <button
          type="button"
          onClick={() => onTogglePin(participant.id)}
          title={isPinned ? 'Quitar fijado' : 'Fijar en pantalla'}
          aria-label={isPinned ? `Quitar fijado de ${participant.name}` : `Fijar a ${participant.name}`}
          className="h-8 w-8 rounded-lg bg-[#061121]/85 hover:bg-[#0d1f38] border border-[#1c3556] text-[#f8fafc] flex items-center justify-center transition-colors cursor-pointer"
        >
          {isPinned ? (
            <PinOff className="w-3.5 h-3.5 text-[#e7c77f]" aria-hidden="true" />
          ) : (
            <Pin className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </button>

        {canHostControl && participant.role !== 'host' && participant.micEnabled && onHostMute && (
          <button
            type="button"
            onClick={() => onHostMute(participant.id)}
            title="Silenciar micrófono del estudiante"
            aria-label={`Silenciar a ${participant.name}`}
            className="h-8 w-8 rounded-lg bg-[#061121]/85 hover:bg-rose-950 border border-[#1c3556] hover:border-rose-700 text-rose-300 flex items-center justify-center transition-colors cursor-pointer"
          >
            <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}

        {canHostControl && participant.handRaised && onHostLowerHand && (
          <button
            type="button"
            onClick={() => onHostLowerHand(participant.id)}
            title="Bajar mano"
            aria-label={`Bajar mano de ${participant.name}`}
            className="h-8 px-2 rounded-lg bg-[#061121]/85 hover:bg-[#0d1f38] border border-[#e7c77f]/60 text-[#e7c77f] text-[11px] font-semibold flex items-center justify-center transition-colors cursor-pointer"
          >
            Bajar
          </button>
        )}
      </div>

      {/* Bottom measured contrast scrim */}
      <div className="absolute inset-x-0 bottom-0 px-3.5 py-2.5 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-2 text-xs">
          <span className="font-semibold text-[#f8fafc] truncate">
            {participant.name}
            {isLocal ? ' (Tú)' : ''}
          </span>
          {participant.role === 'host' && (
            <>
              <span className="text-[#9db2cb]" aria-hidden="true">
                ·
              </span>
              <span className="text-[#e7c77f] font-medium whitespace-nowrap">Docente</span>
            </>
          )}
        </div>

        <div
          className="shrink-0 flex items-center gap-1"
          aria-label={participant.micEnabled ? 'Micrófono activo' : 'Micrófono silenciado'}
        >
          {participant.micEnabled ? (
            <Mic className="w-3.5 h-3.5 text-[#b4c5dc]" aria-hidden="true" />
          ) : (
            <MicOff className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
          )}
        </div>
      </div>
    </div>
  );
}
