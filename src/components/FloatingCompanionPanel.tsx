import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Circle,
  Hand,
  Hourglass,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  MonitorOff,
  PenTool,
  PhoneOff,
  RefreshCw,
  Send,
  Square,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { ChatMessage, ParticipantInfo, WaitingPeerInfo } from '../types/classroom';
import {
  formatDuration,
  formatTimeShort,
  getInitials,
  parseSafeTextSegments,
} from '../utils/classroomHelpers';

type CompanionTab = 'cameras' | 'chat' | 'participants';

interface FloatingCompanionPanelProps {
  pipWindow: Window | null;
  courseName: string;
  selfId: string;
  isHost: boolean;
  participants: ParticipantInfo[];
  waitingList: WaitingPeerInfo[];
  messages: ChatMessage[];
  localCameraStream: MediaStream | null;
  remoteCameraStreams: Record<string, MediaStream>;
  micEnabled: boolean;
  camEnabled: boolean;
  hasSharedAudio: boolean;
  sharedAudioEnabled: boolean;
  whiteboardOpen: boolean;
  isRecording: boolean;
  recordingSeconds: number;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onToggleSharedAudio: () => void;
  onToggleWhiteboard: () => void;
  onToggleRecording: () => void;
  onSwitchSource: () => void;
  onStopSharing: () => void;
  onEndClass: () => void;
  onSendMessage: (text: string) => void;
  onAdmitWaiting: (waitingId: string) => void;
  onRejectWaiting: (waitingId: string) => void;
  onMutePeer: (peerId: string) => void;
  onMuteAll: () => void;
  onFocusMainWindow: () => void;
  onFocusAndAnnotate: () => void;
  onClose: () => void;
}

function MiniCameraCard({
  participant,
  stream,
  isLocal,
}: {
  participant: ParticipantInfo;
  stream: MediaStream | null;
  isLocal: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hasVideo = Boolean(
    participant.camEnabled &&
      stream &&
      stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled),
  );

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!stream) {
      video.srcObject = null;
      return;
    }
    video.srcObject = stream;
    video.play().catch(() => {});
  }, [stream, hasVideo]);

  return (
    <div
      className={`relative rounded-lg bg-[#0a1a30] border overflow-hidden shrink-0 w-full aspect-video ${
        participant.handRaised ? 'border-[#e7c77f]' : 'border-[#172d4a]'
      }`}
    >
      {hasVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-cover ${isLocal ? '-scale-x-100' : ''}`}
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-[#081529]">
          <div className="w-12 h-12 rounded-full bg-[#0d1f38] border border-[#1c3556] flex items-center justify-center font-display text-base font-semibold text-[#e7c77f]">
            {getInitials(participant.name)}
          </div>
        </div>
      )}

      {participant.away && (
        <div className="absolute inset-0 bg-[#061121]/65 flex items-center justify-center pointer-events-none">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0a1a30]/95 border border-[#e7c77f]/60 text-[10px] font-semibold text-[#e7c77f]">
            <Hourglass className="w-3 h-3" />
            Vuelvo enseguida
          </span>
        </div>
      )}

      <div className="absolute bottom-1 left-1.5 right-1.5 flex items-center justify-between gap-1 px-1.5 py-0.5 rounded bg-[#061121]/85 text-[10px] text-[#f8fafc]">
        <span className="truncate font-medium">
          {participant.name}
          {isLocal ? ' (Tú)' : ''}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {participant.handRaised && <Hand className="w-3 h-3 text-[#e7c77f]" />}
          {participant.away && <Hourglass className="w-3 h-3 text-amber-300" />}
          {!participant.micEnabled && <MicOff className="w-3 h-3 text-rose-400" />}
        </span>
      </div>
    </div>
  );
}

export function FloatingCompanionPanel({
  pipWindow,
  courseName,
  selfId,
  isHost,
  participants,
  waitingList,
  messages,
  localCameraStream,
  remoteCameraStreams,
  micEnabled,
  camEnabled,
  hasSharedAudio,
  sharedAudioEnabled,
  whiteboardOpen,
  isRecording,
  recordingSeconds,
  onToggleMic,
  onToggleCam,
  onToggleSharedAudio,
  onToggleWhiteboard,
  onToggleRecording,
  onSwitchSource,
  onStopSharing,
  onEndClass,
  onSendMessage,
  onAdmitWaiting,
  onRejectWaiting,
  onMutePeer,
  onMuteAll,
  onFocusMainWindow,
  onFocusAndAnnotate,
  onClose,
}: FloatingCompanionPanelProps) {
  const [mountNode, setMountNode] = useState<HTMLElement | null>(null);
  const [activeTab, setActiveTab] = useState<CompanionTab>('cameras');
  const [expanded, setExpanded] = useState<boolean>(false);
  const [chatInput, setChatInput] = useState<string>('');
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!pipWindow || pipWindow.closed) {
      setMountNode(null);
      return;
    }

    const doc = pipWindow.document;
    doc.title = `Aula Virtual ICA · ${courseName}`;
    doc.documentElement.className = document.documentElement.className;

    doc.head.innerHTML = '';
    const existingNodes = document.querySelectorAll('style, link[rel="stylesheet"]');
    existingNodes.forEach((node) => {
      try {
        if (node.tagName === 'LINK') {
          const linkEl = doc.createElement('link');
          linkEl.rel = 'stylesheet';
          linkEl.href = (node as HTMLLinkElement).href;
          doc.head.appendChild(linkEl);
        } else if (node.tagName === 'STYLE') {
          const styleEl = doc.createElement('style');
          styleEl.textContent = node.textContent;
          doc.head.appendChild(styleEl);
        }
      } catch {
        // Ignore inaccessible stylesheet
      }
    });

    doc.body.className = 'bg-[#061121] text-[#f8fafc] m-0 p-0 overflow-hidden select-none';
    doc.body.innerHTML = '';
    const root = doc.createElement('div');
    root.id = 'ica-pip-root';
    root.className = 'h-screen w-screen flex flex-col bg-[#061121] text-[#f8fafc] overflow-hidden';
    doc.body.appendChild(root);
    setMountNode(root);

    const handleUnload = () => {
      onClose();
    };
    pipWindow.addEventListener('pagehide', handleUnload);
    pipWindow.addEventListener('beforeunload', handleUnload);

    return () => {
      pipWindow.removeEventListener('pagehide', handleUnload);
      pipWindow.removeEventListener('beforeunload', handleUnload);
    };
  }, [courseName, onClose, pipWindow]);

  useEffect(() => {
    if (activeTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeTab, messages.length]);

  const orderedParticipants = useMemo(() => {
    return [...participants].sort((a, b) => {
      if (a.role === 'host' && b.role !== 'host') return -1;
      if (b.role === 'host' && a.role !== 'host') return 1;
      if (a.id === selfId) return -1;
      if (b.id === selfId) return 1;
      return a.joinedAt - b.joinedAt;
    });
  }, [participants, selfId]);

  const handleToggleExpand = () => {
    if (!pipWindow || pipWindow.closed) return;
    const next = !expanded;
    setExpanded(next);
    try {
      if (next) {
        pipWindow.resizeTo(480, 720);
      } else {
        pipWindow.resizeTo(360, 620);
      }
    } catch {
      // Ignore if browser restricts resizeTo
    }
  };

  const handleSubmitChat = (ev: React.FormEvent) => {
    ev.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed) return;
    onSendMessage(trimmed);
    setChatInput('');
  };

  if (!mountNode) return null;

  return createPortal(
    <>
      {/* TOP BAR */}
      <header className="shrink-0 px-2.5 py-2 bg-[#09172b] border-b border-[#172d4a] flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-1.5">
          <span className="font-display text-xs font-semibold text-[#e7c77f] whitespace-nowrap">
            Aula Virtual ICA
          </span>
          <span className="text-[11px] text-[#9db2cb] truncate">· {courseName}</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isRecording && (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono text-rose-300 mr-1">
              <Circle className="w-2 h-2 fill-rose-500 text-rose-500" />
              {formatDuration(recordingSeconds)}
            </span>
          )}

          <button
            type="button"
            onClick={onFocusAndAnnotate}
            title="Abrir el contenido compartido a pantalla completa del aula para subrayar y anotar"
            className="h-7 px-2 rounded-md bg-[#e7c77f] hover:bg-[#f1d89b] text-[#061121] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <PenTool className="w-3 h-3" />
            <span>Anotar</span>
          </button>

          <button
            type="button"
            onClick={handleToggleExpand}
            title={expanded ? 'Tamaño compacto' : 'Ampliar panel'}
            className="h-7 w-7 rounded-md bg-[#0a1a30] hover:bg-[#0d1f38] border border-[#172d4a] text-[#b4c5dc] hover:text-[#f8fafc] inline-flex items-center justify-center cursor-pointer"
          >
            {expanded ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
          </button>

          <button
            type="button"
            onClick={onFocusMainWindow}
            title="Volver a la ventana principal del aula"
            className="h-7 px-2 rounded-md bg-[#0a1a30] hover:bg-[#0d1f38] border border-[#172d4a] text-[11px] font-semibold text-[#e7c77f] cursor-pointer"
          >
            Aula
          </button>
        </div>
      </header>

      {/* CLEAN 3-TAB NAVIGATION (No miniature annotation canvas!) */}
      <nav className="shrink-0 px-2 py-1.5 bg-[#061121] border-b border-[#172d4a] grid grid-cols-3 gap-1">
        <button
          type="button"
          onClick={() => setActiveTab('cameras')}
          className={`h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer ${
            activeTab === 'cameras'
              ? 'bg-[#e7c77f] text-[#061121]'
              : 'bg-[#0a1a30] text-[#b4c5dc] hover:text-[#f8fafc]'
          }`}
        >
          <Video className="w-3.5 h-3.5" />
          <span>Cámaras</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('chat')}
          className={`h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer ${
            activeTab === 'chat'
              ? 'bg-[#e7c77f] text-[#061121]'
              : 'bg-[#0a1a30] text-[#b4c5dc] hover:text-[#f8fafc]'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span>Chat</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('participants')}
          className={`h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer ${
            activeTab === 'participants'
              ? 'bg-[#e7c77f] text-[#061121]'
              : 'bg-[#0a1a30] text-[#b4c5dc] hover:text-[#f8fafc]'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>
            {participants.length}
            {isHost && waitingList.length > 0 ? `+${waitingList.length}` : ''}
          </span>
        </button>
      </nav>

      {/* BODY WORKSPACE */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {activeTab === 'cameras' && (
          <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2.5">
            {orderedParticipants.map((p) => (
              <MiniCameraCard
                key={p.id}
                participant={p}
                stream={p.id === selfId ? localCameraStream : (remoteCameraStreams[p.id] ?? null)}
                isLocal={p.id === selfId}
              />
            ))}
          </div>
        )}

        {activeTab === 'chat' && (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
              {messages.length === 0 ? (
                <p className="text-xs text-[#9db2cb] text-center py-6">
                  No hay mensajes todavía. Escribe aquí sin salir de tu documento.
                </p>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-lg p-2 border text-xs ${
                      m.senderId === selfId
                        ? 'bg-[#0d1f38] border-[#e7c77f]/35'
                        : 'bg-[#0a1a30] border-[#172d4a]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <span className="font-semibold text-[#e7c77f] truncate">{m.senderName}</span>
                      <span className="text-[10px] text-[#9db2cb] tabular-nums">
                        {formatTimeShort(m.timestamp)}
                      </span>
                    </div>
                    <p className="text-[#f8fafc] break-words leading-snug">
                      {parseSafeTextSegments(m.text).map((seg, idx) =>
                        seg.type === 'link' && seg.href ? (
                          <a
                            key={idx}
                            href={seg.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#e7c77f] underline underline-offset-2"
                          >
                            {seg.value}
                          </a>
                        ) : (
                          <span key={idx}>{seg.value}</span>
                        ),
                      )}
                    </p>
                  </div>
                ))
              )}
              <div ref={chatEndRef} />
            </div>

            <form
              onSubmit={handleSubmitChat}
              className="shrink-0 p-2 bg-[#09172b] border-t border-[#172d4a] flex items-center gap-1.5"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Mensaje para la clase..."
                maxLength={1000}
                className="flex-1 min-w-0 h-9 px-2.5 rounded-lg bg-[#061121] border border-[#1c3556] text-xs text-[#f8fafc] placeholder:text-[#9db2cb] focus:outline-none focus:border-[#e7c77f]"
              />
              <button
                type="submit"
                aria-label="Enviar mensaje"
                className="h-9 w-9 rounded-lg bg-[#e7c77f] hover:bg-[#f1d89b] text-[#061121] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        )}

        {activeTab === 'participants' && (
          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
            {isHost && waitingList.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-[#e7c77f]">
                  Sala de espera ({waitingList.length})
                </p>
                {waitingList.map((w) => (
                  <div
                    key={w.id}
                    className="rounded-lg bg-[#0d1f38] border border-[#e7c77f]/45 px-2.5 py-2 flex items-center justify-between gap-2"
                  >
                    <span className="text-xs font-medium text-[#f8fafc] truncate">{w.name}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onAdmitWaiting(w.id)}
                        className="h-7 px-2 rounded bg-[#e7c77f] text-[#061121] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        Admitir
                      </button>
                      <button
                        type="button"
                        onClick={() => onRejectWaiting(w.id)}
                        aria-label="Rechazar"
                        className="h-7 w-7 rounded bg-rose-950 border border-rose-800 text-rose-200 flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold text-[#9db2cb]">
                  En clase ({participants.length})
                </p>
                {isHost && participants.length > 1 && (
                  <button
                    type="button"
                    onClick={onMuteAll}
                    className="text-[11px] font-medium text-[#e7c77f] hover:underline cursor-pointer"
                  >
                    Silenciar a todos
                  </button>
                )}
              </div>

              {orderedParticipants.map((p) => (
                <div
                  key={p.id}
                  className="rounded-lg bg-[#0a1a30] border border-[#172d4a] px-2.5 py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[#f8fafc] truncate">
                      {p.name}
                      {p.id === selfId ? ' (Tú)' : ''}
                    </p>
                    <p className="text-[10px] text-[#9db2cb]">
                      {p.role === 'host' ? 'Docente' : 'Estudiante'}
                      {p.handRaised ? ' · Mano levantada' : ''}
                      {p.away ? ' · Vuelvo enseguida' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isHost && p.role !== 'host' && p.micEnabled && (
                      <button
                        type="button"
                        onClick={() => onMutePeer(p.id)}
                        title="Silenciar estudiante"
                        className="h-7 px-2 rounded bg-[#0d1f38] border border-[#1c3556] text-[10px] text-[#b4c5dc] hover:text-[#f8fafc] cursor-pointer"
                      >
                        Silenciar
                      </button>
                    )}
                    {p.micEnabled ? (
                      <Mic className="w-3.5 h-3.5 text-[#e7c77f]" />
                    ) : (
                      <MicOff className="w-3.5 h-3.5 text-rose-400" />
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* CLEAN ZERO-OVERFLOW BOTTOM CONTROL DOCK */}
      <footer className="shrink-0 px-2 py-2 bg-[#09172b] border-t border-[#172d4a]">
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onToggleMic}
              title={micEnabled ? 'Silenciar micrófono' : 'Activar micrófono'}
              className={`h-8 w-8 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                micEnabled
                  ? 'bg-[#0d1f38] border-[#1c3556] text-[#e7c77f]'
                  : 'bg-rose-950 border-rose-700 text-rose-200'
              }`}
            >
              {micEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={onToggleCam}
              title={camEnabled ? 'Apagar cámara' : 'Encender cámara'}
              className={`h-8 w-8 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                camEnabled
                  ? 'bg-[#0d1f38] border-[#1c3556] text-[#e7c77f]'
                  : 'bg-rose-950 border-rose-700 text-rose-200'
              }`}
            >
              {camEnabled ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
            </button>

            {hasSharedAudio && (
              <button
                type="button"
                onClick={onToggleSharedAudio}
                title={
                  sharedAudioEnabled
                    ? 'Silenciar audio compartido'
                    : 'Activar audio compartido'
                }
                className={`h-8 w-8 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                  sharedAudioEnabled
                    ? 'bg-[#0d1f38] border-[#1c3556] text-[#e7c77f]'
                    : 'bg-rose-950 border-rose-700 text-rose-200'
                }`}
              >
                {sharedAudioEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onToggleWhiteboard}
              title="Pizarra colaborativa"
              className={`h-8 px-2 rounded-lg border text-[11px] font-semibold inline-flex items-center justify-center transition-colors cursor-pointer ${
                whiteboardOpen
                  ? 'bg-[#e7c77f] border-[#e7c77f] text-[#061121]'
                  : 'bg-[#0d1f38] border-[#1c3556] text-[#f8fafc]'
              }`}
            >
              Pizarra
            </button>

            {isHost && (
              <button
                type="button"
                onClick={onToggleRecording}
                title={isRecording ? 'Detener y guardar grabación' : 'Grabar clase (MP4 + M4A)'}
                className={`h-8 w-8 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                  isRecording
                    ? 'bg-rose-950 border-rose-600 text-rose-200'
                    : 'bg-[#0d1f38] border-[#1c3556] text-[#f8fafc]'
                }`}
              >
                {isRecording ? (
                  <Square className="w-3 h-3 fill-rose-400 text-rose-400" />
                ) : (
                  <Circle className="w-3 h-3 fill-rose-500 text-rose-500" />
                )}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onSwitchSource}
              title="Cambiar ventana o pantalla"
              className="h-8 w-8 rounded-lg bg-[#0d1f38] border border-[#1c3556] text-[#e7c77f] flex items-center justify-center cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onStopSharing}
              title="Dejar de compartir"
              className="h-8 px-2 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <MonitorOff className="w-3.5 h-3.5" />
              <span>Parar</span>
            </button>

            {isHost && (
              <button
                type="button"
                onClick={onEndClass}
                title="Finalizar clase"
                className="h-8 w-8 rounded-lg bg-rose-900 hover:bg-rose-800 border border-rose-700 text-white flex items-center justify-center cursor-pointer"
              >
                <PhoneOff className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </footer>
    </>,
    mountNode,
  );
}
