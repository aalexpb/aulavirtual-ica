import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  ClipboardList,
  Copy,
  Download,
  Hand,
  Hourglass,
  MessageCircle,
  MessageSquare,
  Mic,
  MicOff,
  Pin,
  PinOff,
  Send,
  ShieldCheck,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { getAdditionalReactionMeta } from './ReactionsMenu';
import type {
  AttendanceRecord,
  ChatMessage,
  ParticipantInfo,
  WaitingPeerInfo,
} from '../types/classroom';
import {
  buildRoomShareUrl,
  buildWhatsAppShareUrl,
  downloadAttendanceCsv,
  downloadAttendanceTxt,
  formatTimeShort,
  parseSafeTextSegments,
} from '../utils/classroomHelpers';

export type SidePanelTab = 'chat' | 'participants' | 'attendance';

interface ClassroomSidePanelProps {
  activeTab: SidePanelTab;
  onSelectTab: (tab: SidePanelTab) => void;
  onClose: () => void;
  courseName: string;
  roomCode: string;
  selfId: string;
  isHost: boolean;
  waitingRoomEnabled: boolean;
  participants: ParticipantInfo[];
  waitingList: WaitingPeerInfo[];
  messages: ChatMessage[];
  attendance: AttendanceRecord[];
  pinnedPeerId: string | null;
  onSendMessage: (text: string) => void;
  onAdmitWaiting: (waitingId: string) => void;
  onRejectWaiting: (waitingId: string) => void;
  onToggleWaitingRoom: (enabled: boolean) => void;
  onMutePeer: (peerId: string) => void;
  onMuteAll: () => void;
  onLowerHand: (peerId: string) => void;
  onTogglePin: (peerId: string) => void;
}

export function ClassroomSidePanel({
  activeTab,
  onSelectTab,
  onClose,
  courseName,
  roomCode,
  selfId,
  isHost,
  waitingRoomEnabled,
  participants,
  waitingList,
  messages,
  attendance,
  pinnedPeerId,
  onSendMessage,
  onAdmitWaiting,
  onRejectWaiting,
  onToggleWaitingRoom,
  onMutePeer,
  onMuteAll,
  onLowerHand,
  onTogglePin,
}: ClassroomSidePanelProps) {
  const [draft, setDraft] = useState('');
  const [copied, setCopied] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const shareUrl = buildRoomShareUrl(roomCode);

  useEffect(() => {
    if (activeTab === 'chat') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeTab, messages.length]);

  function handleSubmitChat(event: FormEvent) {
    event.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    onSendMessage(clean);
    setDraft('');
  }

  async function handleCopyInvite() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  }

  return (
    <aside className="fixed inset-0 z-40 lg:static lg:z-auto lg:w-[340px] xl:w-[360px] shrink-0 flex flex-col bg-[#0a1a30] border-l border-[#172d4a]">
      {/* Panel header & tab switcher */}
      <div className="px-4 py-3 border-b border-[#172d4a] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#061121] border border-[#172d4a] flex-1 min-w-0">
          <button
            type="button"
            onClick={() => onSelectTab('chat')}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'chat'
                ? 'bg-[#0d1f38] text-[#f8fafc]'
                : 'text-[#9db2cb] hover:text-[#f8fafc]'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Chat</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('participants')}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'participants'
                ? 'bg-[#0d1f38] text-[#f8fafc]'
                : 'text-[#9db2cb] hover:text-[#f8fafc]'
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">Grupo ({participants.length})</span>
            {isHost && waitingList.length > 0 && (
              <span className="text-[#e7c77f] tabular-nums">+{waitingList.length}</span>
            )}
          </button>

          {isHost && (
            <button
              type="button"
              onClick={() => onSelectTab('attendance')}
              className={`flex-1 py-1.5 px-2 rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'attendance'
                  ? 'bg-[#0d1f38] text-[#f8fafc]'
                  : 'text-[#9db2cb] hover:text-[#f8fafc]'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Lista</span>
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar panel lateral"
          className="h-8 w-8 rounded-lg hover:bg-[#0d1f38] text-[#9db2cb] hover:text-[#f8fafc] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* CHAT TAB */}
      {activeTab === 'chat' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-6 py-12 space-y-2">
                <p className="text-sm font-medium text-[#b4c5dc]">Chat de la clase</p>
                <p className="text-xs text-[#9db2cb] leading-relaxed">
                  Comparte vocabulario, correcciones o enlaces de práctica. Los enlaces se abrirán en
                  una pestaña nueva.
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const isOwn = msg.senderId === selfId;
                const segments = parseSafeTextSegments(msg.text);
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'} space-y-1`}
                  >
                    <div className="flex items-center gap-1.5 text-[11px] text-[#9db2cb] px-1">
                      <span className="font-semibold text-[#b4c5dc]">
                        {isOwn ? 'Tú' : msg.senderName}
                      </span>
                      {msg.senderRole === 'host' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#e7c77f]">Docente</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatTimeShort(msg.timestamp)}</span>
                    </div>

                    <div
                      className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed break-words ${
                        isOwn
                          ? 'bg-[#0d1f38] border border-[#e7c77f]/35 text-[#f8fafc]'
                          : 'bg-[#061121] border border-[#172d4a] text-[#f8fafc]'
                      }`}
                    >
                      {segments.map((seg, i) =>
                        seg.type === 'link' && seg.href ? (
                          <a
                            key={i}
                            href={seg.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#e7c77f] underline underline-offset-2 hover:text-[#f1d89b] break-all"
                          >
                            {seg.value}
                          </a>
                        ) : (
                          <span key={i}>{seg.value}</span>
                        ),
                      )}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          <form
            onSubmit={handleSubmitChat}
            className="p-3.5 border-t border-[#172d4a] bg-[#09172b] flex items-center gap-2"
          >
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Escribe un mensaje o pega un enlace..."
              maxLength={1000}
              className="flex-1 rounded-xl bg-[#061121] border border-[#1c3556] px-3.5 py-2.5 text-sm text-[#f8fafc] placeholder:text-[#9db2cb]/55 focus:outline-none focus:border-[#e7c77f]"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              aria-label="Enviar mensaje"
              className="h-10 w-10 rounded-xl bg-[#e7c77f] hover:bg-[#f1d89b] disabled:opacity-40 text-[#061121] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>
        </div>
      )}

      {/* PARTICIPANTS & WAITING ROOM TAB */}
      {activeTab === 'participants' && (
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6">
          {/* Teacher quick invite & room controls */}
          {isHost && (
            <div className="space-y-3 pb-5 border-b border-[#172d4a]">
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2.5 text-xs text-[#b4c5dc] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={waitingRoomEnabled}
                    onChange={(e) => onToggleWaitingRoom(e.target.checked)}
                    className="h-4 w-4 accent-[#e7c77f] rounded cursor-pointer"
                  />
                  <span>Sala de espera activa</span>
                </label>

                <button
                  type="button"
                  onClick={onMuteAll}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0d1f38] hover:bg-[#142a4a] border border-[#1c3556] text-xs font-medium text-[#e7c77f] transition-colors whitespace-nowrap cursor-pointer"
                >
                  Silenciar a todos
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="py-2 px-3 rounded-lg bg-[#061121] hover:bg-[#0d1f38] border border-[#172d4a] text-xs font-medium text-[#f8fafc] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#e7c77f]" aria-hidden="true" />
                      <span>Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-[#e7c77f]" aria-hidden="true" />
                      <span>Copiar enlace</span>
                    </>
                  )}
                </button>

                <a
                  href={buildWhatsAppShareUrl(courseName, roomCode, shareUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2 px-3 rounded-lg bg-[#061121] hover:bg-[#0d1f38] border border-[#172d4a] text-xs font-medium text-[#f8fafc] inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>WhatsApp</span>
                </a>
              </div>
            </div>
          )}

          {/* Waiting room queue (Host only) */}
          {isHost && waitingList.length > 0 && (
            <div className="space-y-2.5 pb-5 border-b border-[#172d4a]">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#e7c77f]">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                <span className="tabular-nums">En sala de espera ({waitingList.length})</span>
              </div>

              <div className="space-y-2">
                {waitingList.map((candidate) => (
                  <div
                    key={candidate.id}
                    className="rounded-xl bg-[#0d1f38] border border-[#e7c77f]/40 px-3.5 py-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#f8fafc] truncate">
                        {candidate.name}
                      </p>
                      <p className="text-[11px] text-[#9db2cb] tabular-nums">
                        Solicitó a las {formatTimeShort(candidate.requestedAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onAdmitWaiting(candidate.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#e7c77f] hover:bg-[#f1d89b] text-[#061121] text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Admitir</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRejectWaiting(candidate.id)}
                        aria-label={`Rechazar a ${candidate.name}`}
                        className="h-8 w-8 rounded-lg bg-[#061121] hover:bg-rose-950 border border-[#1c3556] text-rose-300 flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Active participants list */}
          <div className="space-y-2">
            <p className="text-xs font-medium text-[#9db2cb] tabular-nums">
              Conectados en el aula ({participants.length} / 7)
            </p>
            <div className="divide-y divide-[#172d4a]">
              {participants.map((p) => {
                const isPinned = pinnedPeerId === p.id;
                return (
                  <div key={p.id} className="py-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm">
                        <span className="font-medium text-[#f8fafc] truncate">
                          {p.name}
                          {p.id === selfId ? ' (Tú)' : ''}
                        </span>
                        {p.role === 'host' && (
                          <span className="text-[11px] text-[#e7c77f] whitespace-nowrap">
                            · Docente
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5">
                        {p.handRaised && (
                          <p className="text-[11px] text-[#e7c77f] inline-flex items-center gap-1">
                            <Hand className="w-3 h-3" aria-hidden="true" />
                            <span>Mano levantada</span>
                          </p>
                        )}
                        {p.away && (
                          <p className="text-[11px] text-amber-300 inline-flex items-center gap-1">
                            <Hourglass className="w-3 h-3" aria-hidden="true" />
                            <span>Vuelvo enseguida</span>
                          </p>
                        )}
                        {p.statusReaction &&
                          (() => {
                            const meta = getAdditionalReactionMeta(p.statusReaction);
                            return meta ? (
                              <p className="text-[11px] text-[#b4c5dc]">
                                {meta.emoji} {meta.label}
                              </p>
                            ) : null;
                          })()}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isHost && p.handRaised && (
                        <button
                          type="button"
                          onClick={() => onLowerHand(p.id)}
                          title="Bajar mano"
                          className="px-2 py-1 rounded-md border border-[#e7c77f]/50 text-[11px] text-[#e7c77f] hover:bg-[#0d1f38] cursor-pointer"
                        >
                          Bajar
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onTogglePin(p.id)}
                        title={isPinned ? 'Quitar fijado' : 'Fijar pantalla'}
                        aria-label={isPinned ? `Quitar fijado de ${p.name}` : `Fijar a ${p.name}`}
                        className="h-8 w-8 rounded-lg bg-[#061121] hover:bg-[#0d1f38] border border-[#172d4a] text-[#b4c5dc] flex items-center justify-center cursor-pointer"
                      >
                        {isPinned ? (
                          <PinOff className="w-3.5 h-3.5 text-[#e7c77f]" aria-hidden="true" />
                        ) : (
                          <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>

                      {isHost && p.role !== 'host' ? (
                        <button
                          type="button"
                          onClick={() => p.micEnabled && onMutePeer(p.id)}
                          disabled={!p.micEnabled}
                          title={p.micEnabled ? 'Silenciar estudiante' : 'Ya está silenciado'}
                          aria-label={p.micEnabled ? `Silenciar a ${p.name}` : `${p.name} silenciado`}
                          className={`h-8 w-8 rounded-lg border flex items-center justify-center transition-colors ${
                            p.micEnabled
                              ? 'bg-[#061121] hover:bg-rose-950 border-[#172d4a] text-[#b4c5dc] hover:text-rose-300 cursor-pointer'
                              : 'bg-[#061121]/50 border-[#172d4a] text-rose-400/70 cursor-default'
                          }`}
                        >
                          {p.micEnabled ? (
                            <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </button>
                      ) : (
                        <span className="h-8 w-8 flex items-center justify-center text-[#9db2cb]">
                          {p.micEnabled ? (
                            <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <MicOff className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ATTENDANCE TAB (Host only) */}
      {isHost && activeTab === 'attendance' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-4 border-b border-[#172d4a] space-y-3">
            <div className="space-y-0.5">
              <h3 className="font-display text-lg font-semibold text-[#f8fafc]">
                Registro de asistencia
              </h3>
              <p className="text-xs text-[#9db2cb]">
                Se actualiza automáticamente al ingresar y salir cada participante.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => downloadAttendanceCsv(courseName, roomCode, attendance)}
                className="py-2 px-3 rounded-lg bg-[#e7c77f] hover:bg-[#f1d89b] text-[#061121] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Descargar CSV</span>
              </button>
              <button
                type="button"
                onClick={() => downloadAttendanceTxt(courseName, roomCode, attendance)}
                className="py-2 px-3 rounded-lg bg-[#0d1f38] hover:bg-[#142a4a] border border-[#1c3556] text-[#f8fafc] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#e7c77f]" aria-hidden="true" />
                <span>Descargar TXT</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-3 divide-y divide-[#172d4a]">
            {attendance.map((rec) => (
              <div key={rec.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#f8fafc] truncate">{rec.name}</p>
                  <p className="text-xs text-[#9db2cb] tabular-nums">
                    {rec.role === 'host' ? 'Docente' : 'Estudiante'} · Ingreso{' '}
                    {formatTimeShort(rec.joinedAt)}
                    {rec.leftAt ? ` · Salida ${formatTimeShort(rec.leftAt)}` : ''}
                  </p>
                </div>
                <span
                  className={`text-xs font-medium whitespace-nowrap ${
                    rec.status === 'presente' ? 'text-[#e7c77f]' : 'text-[#9db2cb]'
                  }`}
                >
                  {rec.status === 'presente' ? 'Presente' : 'Salió'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
