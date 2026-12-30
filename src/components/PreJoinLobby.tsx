import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  MessageCircle,
  Mic,
  MicOff,
  Settings2,
  Video,
  VideoOff,
} from 'lucide-react';
import type { MediaPreferences, SessionJoinConfig } from '../types/classroom';
import {
  buildRoomShareUrl,
  buildWhatsAppShareUrl,
  getInitials,
} from '../utils/classroomHelpers';
import { IcaLogo } from './IcaLogo';

interface PreJoinLobbyProps {
  config: SessionJoinConfig;
  onBack: () => void;
  onJoinClassroom: (prefs: MediaPreferences, initialStream: MediaStream | null) => void;
}

export function PreJoinLobby({ config, onBack, onJoinClassroom }: PreJoinLobbyProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const joiningRef = useRef(false);

  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [videoInputs, setVideoInputs] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioIn, setSelectedAudioIn] = useState('');
  const [selectedVideoIn, setSelectedVideoIn] = useState('');
  const [selectedAudioOut, setSelectedAudioOut] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const shareUrl = buildRoomShareUrl(config.roomCode);

  // Acquire and refresh preview stream when device selections change
  useEffect(() => {
    let cancelled = false;
    let audioCtx: AudioContext | null = null;
    let rafId = 0;

    async function initMedia() {
      setMediaNotice(null);

      // Stop previous tracks cleanly
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaNotice(
          'Tu navegador no permite acceso directo a cámara o micrófono en este contexto. Puedes entrar en modo escucha.',
        );
        setMicEnabled(false);
        setCamEnabled(false);
        return;
      }

      let stream: MediaStream | null = null;
      const audioConstraint: MediaTrackConstraints | boolean = selectedAudioIn
        ? { deviceId: { exact: selectedAudioIn }, echoCancellation: true, noiseSuppression: true }
        : { echoCancellation: true, noiseSuppression: true };
      const videoConstraint: MediaTrackConstraints | boolean = selectedVideoIn
        ? { deviceId: { exact: selectedVideoIn }, width: { ideal: 1280 }, height: { ideal: 720 } }
        : { width: { ideal: 1280 }, height: { ideal: 720 } };

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraint,
          video: videoConstraint,
        });
      } catch {
        // Fallback: audio only (very common when students don't have a webcam)
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: audioConstraint,
            video: false,
          });
          setCamEnabled(false);
          setMediaNotice(
            'No detectamos cámara disponible. Puedes entrar con cámara apagada y micrófono activo.',
          );
        } catch {
          setMicEnabled(false);
          setCamEnabled(false);
          setMediaNotice(
            'No se concedió acceso al micrófono ni a la cámara. Puedes entrar igualmente y activarlos luego.',
          );
        }
      }

      if (cancelled) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;

      if (stream) {
        stream.getAudioTracks().forEach((t) => {
          t.enabled = micEnabled;
        });
        stream.getVideoTracks().forEach((t) => {
          t.enabled = camEnabled;
        });

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }

        // Real-time microphone level meter
        if (stream.getAudioTracks().length > 0) {
          try {
            audioCtx = new AudioContext();
            const source = audioCtx.createMediaStreamSource(stream);
            const analyser = audioCtx.createAnalyser();
            analyser.fftSize = 256;
            source.connect(analyser);
            const data = new Uint8Array(analyser.frequencyBinCount);

            const sampleLevel = () => {
              if (cancelled) return;
              const audioTrack = stream?.getAudioTracks()[0];
              if (!audioTrack || !audioTrack.enabled) {
                setMicLevel(0);
              } else {
                analyser.getByteFrequencyData(data);
                let sum = 0;
                for (let i = 0; i < data.length; i += 1) sum += data[i];
                const avg = sum / data.length;
                setMicLevel(Math.min(100, Math.round((avg / 90) * 100)));
              }
              rafId = window.requestAnimationFrame(sampleLevel);
            };
            sampleLevel();
          } catch {
            // AudioContext might be suspended until user gesture
          }
        }
      }

      // Enumerate available audio/video devices
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (cancelled) return;
        const mics = devices.filter((d) => d.kind === 'audioinput');
        const cams = devices.filter((d) => d.kind === 'videoinput');
        const speakers = devices.filter((d) => d.kind === 'audiooutput');
        setAudioInputs(mics);
        setVideoInputs(cams);
        setAudioOutputs(speakers);
        if (!selectedAudioIn && mics[0]?.deviceId) setSelectedAudioIn(mics[0].deviceId);
        if (!selectedVideoIn && cams[0]?.deviceId) setSelectedVideoIn(cams[0].deviceId);
        if (!selectedAudioOut && speakers[0]?.deviceId) setSelectedAudioOut(speakers[0].deviceId);
      } catch {
        // Ignore device enumeration errors
      }
    }

    initMedia();

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (audioCtx) {
        audioCtx.close().catch(() => {});
      }
      // Only stop preview tracks if we are NOT handing them over to the live classroom
      if (!joiningRef.current && streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [selectedAudioIn, selectedVideoIn]);

  // Toggle mic/cam track states cleanly without re-acquiring devices
  function handleToggleMic() {
    const next = !micEnabled;
    setMicEnabled(next);
    streamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
  }

  function handleToggleCam() {
    const next = !camEnabled;
    setCamEnabled(next);
    streamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
  }

  function handleProceed(forceCamOff?: boolean) {
    const finalCam = forceCamOff ? false : camEnabled;
    if (forceCamOff && streamRef.current) {
      streamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = false;
      });
    }
    joiningRef.current = true;
    onJoinClassroom(
      {
        micEnabled,
        camEnabled: finalCam,
        audioInputId: selectedAudioIn,
        videoInputId: selectedVideoIn,
        audioOutputId: selectedAudioOut,
      },
      streamRef.current,
    );
  }

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  }

  const hasVideoTrack = Boolean(streamRef.current?.getVideoTracks().length);

  return (
    <div className="min-h-screen flex flex-col bg-[#061121] text-[#f8fafc]">
      {/* Header with official ICA logo */}
      <header className="border-b border-[#172d4a] bg-[#061121]/95">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 h-18 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <IcaLogo className="h-9 w-auto" />
            <div className="min-w-0">
              <p className="font-display text-base sm:text-lg font-semibold text-[#f8fafc] truncate">
                {config.courseName}
              </p>
              <p className="text-xs text-[#9db2cb] truncate">
                Sala de preparación · Código <span className="font-mono text-[#e7c77f]">{config.roomCode}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#1c3556] bg-[#0a1a30] hover:bg-[#0d1f38] text-xs sm:text-sm font-medium text-[#b4c5dc] hover:text-[#f8fafc] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Volver</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center">
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-8 sm:py-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
            {/* Left: Camera & Mic preview */}
            <div className="lg:col-span-7 space-y-5">
              <div className="relative aspect-video w-full rounded-2xl overflow-hidden bg-[#0a1a30] border border-[#172d4a]">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover scale-x-[-1] transition-opacity duration-200 ${
                    camEnabled && hasVideoTrack ? 'opacity-100' : 'opacity-0'
                  }`}
                />

                {(!camEnabled || !hasVideoTrack) && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[#09172b] px-6 text-center">
                    <div className="w-20 h-20 rounded-full bg-[#0d1f38] border border-[#1c3556] flex items-center justify-center font-display text-2xl font-semibold text-[#e7c77f]">
                      {getInitials(config.displayName)}
                    </div>
                    <div className="space-y-1">
                      <p className="text-base font-semibold text-[#f8fafc]">Cámara apagada</p>
                      <p className="text-xs text-[#9db2cb] max-w-sm">
                        En Idiomas con Alex la cámara es recomendable para practicar con cercanía,
                        pero nunca es obligatoria.
                      </p>
                    </div>
                  </div>
                )}

                {/* Bottom preview scrim with name & quick toggles */}
                <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#f8fafc] truncate">
                      {config.displayName}
                    </p>
                    <p className="text-xs text-[#b4c5dc]">
                      {config.role === 'host' ? 'Docente anfitrión' : 'Estudiante'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleToggleMic}
                      aria-label={micEnabled ? 'Silenciar micrófono' : 'Activar micrófono'}
                      className={`h-11 px-4 rounded-xl text-xs font-semibold flex items-center gap-2 border transition-colors cursor-pointer ${
                        micEnabled
                          ? 'bg-[#0d1f38]/95 border-[#1c3556] text-[#f8fafc] hover:border-[#e7c77f]/60'
                          : 'bg-rose-950/90 border-rose-700/80 text-rose-200 hover:bg-rose-900'
                      }`}
                    >
                      {micEnabled ? (
                        <Mic className="w-4 h-4 text-[#e7c77f]" aria-hidden="true" />
                      ) : (
                        <MicOff className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span className="hidden sm:inline">{micEnabled ? 'Micrófono' : 'Silenciado'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleCam}
                      aria-label={camEnabled ? 'Apagar cámara' : 'Encender cámara'}
                      className={`h-11 px-4 rounded-xl text-xs font-semibold flex items-center gap-2 border transition-colors cursor-pointer ${
                        camEnabled && hasVideoTrack
                          ? 'bg-[#0d1f38]/95 border-[#1c3556] text-[#f8fafc] hover:border-[#e7c77f]/60'
                          : 'bg-rose-950/90 border-rose-700/80 text-rose-200 hover:bg-rose-900'
                      }`}
                    >
                      {camEnabled && hasVideoTrack ? (
                        <Video className="w-4 h-4 text-[#e7c77f]" aria-hidden="true" />
                      ) : (
                        <VideoOff className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span className="hidden sm:inline">
                        {camEnabled && hasVideoTrack ? 'Cámara' : 'Apagada'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Microphone test meter */}
              <div className="rounded-xl bg-[#0a1a30] border border-[#172d4a] px-4 py-3.5 flex items-center gap-4">
                <span className="text-xs font-medium text-[#b4c5dc] whitespace-nowrap">
                  Prueba de micrófono
                </span>
                <div className="flex-1 h-2 rounded-full bg-[#061121] overflow-hidden border border-[#172d4a]">
                  <div
                    className="h-full bg-[#e7c77f] transition-all duration-75"
                    style={{ width: `${micLevel}%` }}
                  />
                </div>
                <span className="text-xs text-[#9db2cb] tabular-nums w-20 text-right whitespace-nowrap">
                  {micEnabled ? (micLevel > 6 ? 'Detectado' : 'En silencio') : 'Desactivado'}
                </span>
              </div>

              {mediaNotice && (
                <p className="text-xs text-[#b4c5dc] bg-[#0a1a30] border border-[#172d4a] rounded-xl px-4 py-3">
                  {mediaNotice}
                </p>
              )}
            </div>

            {/* Right: Device settings & join actions */}
            <div className="lg:col-span-5 rounded-2xl bg-[#0a1a30] border border-[#172d4a] p-6 sm:p-7 space-y-6">
              <div className="space-y-1.5">
                <h1 className="font-display text-2xl font-semibold text-[#f8fafc]">
                  ¿Todo listo para entrar?
                </h1>
                <p className="text-sm text-[#9db2cb]">
                  {config.role === 'host'
                    ? 'Verifica tu audio y video antes de recibir a tus estudiantes.'
                    : config.waitingRoomEnabled
                      ? 'Esta clase tiene sala de espera activa; el docente te dará acceso en breve.'
                      : 'Verifica tu audio y video antes de ingresar a la videollamada.'}
                </p>
              </div>

              {/* Device selectors */}
              <div className="space-y-4 border-t border-[#172d4a] pt-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#e7c77f]">
                  <Settings2 className="w-4 h-4" aria-hidden="true" />
                  <span>Dispositivos de audio y video</span>
                </div>

                <div className="space-y-3">
                  <div>
                    <label htmlFor="prejoin-mic" className="block text-xs text-[#9db2cb] mb-1">
                      Micrófono
                    </label>
                    <select
                      id="prejoin-mic"
                      value={selectedAudioIn}
                      onChange={(e) => setSelectedAudioIn(e.target.value)}
                      className="w-full rounded-lg bg-[#061121] border border-[#1c3556] px-3 py-2.5 text-sm text-[#f8fafc] focus:outline-none focus:border-[#e7c77f]"
                    >
                      {audioInputs.length === 0 ? (
                        <option value="">Micrófono predeterminado</option>
                      ) : (
                        audioInputs.map((d, idx) => (
                          <option key={d.deviceId || idx} value={d.deviceId}>
                            {d.label || `Micrófono ${idx + 1}`}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="prejoin-cam" className="block text-xs text-[#9db2cb] mb-1">
                      Cámara
                    </label>
                    <select
                      id="prejoin-cam"
                      value={selectedVideoIn}
                      onChange={(e) => setSelectedVideoIn(e.target.value)}
                      className="w-full rounded-lg bg-[#061121] border border-[#1c3556] px-3 py-2.5 text-sm text-[#f8fafc] focus:outline-none focus:border-[#e7c77f]"
                    >
                      {videoInputs.length === 0 ? (
                        <option value="">Cámara predeterminada</option>
                      ) : (
                        videoInputs.map((d, idx) => (
                          <option key={d.deviceId || idx} value={d.deviceId}>
                            {d.label || `Cámara ${idx + 1}`}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  {audioOutputs.length > 0 && (
                    <div>
                      <label htmlFor="prejoin-speaker" className="block text-xs text-[#9db2cb] mb-1">
                        Altavoces / Audífonos
                      </label>
                      <select
                        id="prejoin-speaker"
                        value={selectedAudioOut}
                        onChange={(e) => setSelectedAudioOut(e.target.value)}
                        className="w-full rounded-lg bg-[#061121] border border-[#1c3556] px-3 py-2.5 text-sm text-[#f8fafc] focus:outline-none focus:border-[#e7c77f]"
                      >
                        {audioOutputs.map((d, idx) => (
                          <option key={d.deviceId || idx} value={d.deviceId}>
                            {d.label || `Salida de audio ${idx + 1}`}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>

              {/* Primary & camera-off join CTAs */}
              <div className="space-y-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => handleProceed(false)}
                  className="w-full py-3.5 px-5 rounded-xl bg-[#e7c77f] hover:bg-[#f1d89b] text-[#061121] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <span>
                    {config.role === 'student' && config.waitingRoomEnabled
                      ? 'Solicitar ingreso al aula'
                      : 'Entrar al aula ahora'}
                  </span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>

                {camEnabled && (
                  <button
                    type="button"
                    onClick={() => handleProceed(true)}
                    className="w-full py-2.5 px-4 rounded-xl border border-[#1c3556] bg-[#061121] hover:bg-[#0d1f38] text-xs font-semibold text-[#b4c5dc] hover:text-[#f8fafc] transition-colors cursor-pointer"
                  >
                    Entrar con cámara apagada
                  </button>
                )}
              </div>

              {/* Teacher quick invite share */}
              {config.role === 'host' && (
                <div className="border-t border-[#172d4a] pt-4 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="flex-1 py-2 px-3 rounded-lg bg-[#0d1f38] hover:bg-[#142a4a] border border-[#1c3556] text-xs font-medium text-[#f8fafc] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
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
                    href={buildWhatsAppShareUrl(config.courseName, config.roomCode, shareUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 py-2 px-3 rounded-lg bg-[#0d1f38] hover:bg-[#142a4a] border border-[#1c3556] text-xs font-medium text-[#f8fafc] flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    <span>WhatsApp</span>
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
