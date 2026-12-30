import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Lock,
  MessageCircle,
  ShieldCheck,
  UserPlus,
  Video,
} from 'lucide-react';
import type { HostPinStatus, RoomPublicInfo, SessionJoinConfig } from '../types/classroom';
import {
  buildRoomShareUrl,
  buildWhatsAppShareUrl,
  extractRoomCodeFromInput,
  ICA_PLATFORM_LINKS,
} from '../utils/classroomHelpers';
import { IcaLogo } from './IcaLogo';
import { PWAInstallButton } from './PWAInstallButton';

interface LandingViewProps {
  initialRoomCode: string;
  notice?: string | null;
  onEnterPreJoin: (config: SessionJoinConfig) => void;
}

type AccessMode = 'student' | 'teacher';

interface CreatedRoomSummary {
  room: RoomPublicInfo;
  hostToken: string;
  hostName: string;
  shareUrl: string;
}

export function LandingView({ initialRoomCode, notice, onEnterPreJoin }: LandingViewProps) {
  const [mode, setMode] = useState<AccessMode>(initialRoomCode ? 'student' : 'student');

  // Student form state
  const [roomInput, setRoomInput] = useState(initialRoomCode);
  const [studentName, setStudentName] = useState('');
  const [studentLoading, setStudentLoading] = useState(false);
  const [studentError, setStudentError] = useState<string | null>(null);

  // Teacher PIN setup & room creation state
  const [pinStatus, setPinStatus] = useState<HostPinStatus | null>(null);
  const [setupPin, setSetupPin] = useState('');
  const [setupPinConfirm, setSetupPinConfirm] = useState('');
  const [setupLoading, setSetupLoading] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);

  const [hostName, setHostName] = useState('Prof. Alex');
  const [courseName, setCourseName] = useState('');
  const [hostPin, setHostPin] = useState('');
  const [waitingRoomEnabled, setWaitingRoomEnabled] = useState(true);
  const [teacherLoading, setTeacherLoading] = useState(false);
  const [teacherError, setTeacherError] = useState<string | null>(null);
  const [createdRoom, setCreatedRoom] = useState<CreatedRoomSummary | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/host-status')
      .then((res) => res.json())
      .then((data: HostPinStatus) => {
        if (active) setPinStatus(data);
      })
      .catch(() => {
        if (active) setPinStatus({ configured: false, source: 'unconfigured' });
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (initialRoomCode) {
      setRoomInput(initialRoomCode);
      setMode('student');
    }
  }, [initialRoomCode]);

  async function handleStudentJoin(event: FormEvent) {
    event.preventDefault();
    setStudentError(null);

    const code = extractRoomCodeFromInput(roomInput);
    const cleanName = studentName.trim();

    if (!code) {
      setStudentError('Ingresa el código de aula o pega el enlace compartido por tu docente.');
      return;
    }
    if (cleanName.length < 2) {
      setStudentError('Escribe tu nombre para identificarte en la clase.');
      return;
    }

    setStudentLoading(true);
    try {
      const response = await fetch(`/api/rooms/${encodeURIComponent(code)}`);
      const data = (await response.json()) as { room?: RoomPublicInfo; error?: string };
      if (!response.ok || !data.room) {
        setStudentError(data.error ?? 'No se encontró un aula activa con ese código.');
        return;
      }

      onEnterPreJoin({
        roomCode: data.room.code,
        courseName: data.room.courseName,
        displayName: cleanName,
        role: 'student',
        waitingRoomEnabled: data.room.waitingRoomEnabled,
      });
    } catch {
      setStudentError('No fue posible conectar con el servidor. Intenta nuevamente.');
    } finally {
      setStudentLoading(false);
    }
  }

  async function handleSetupHostPin(event: FormEvent) {
    event.preventDefault();
    setSetupError(null);

    if (setupPin.trim().length < 4) {
      setSetupError('El PIN debe tener al menos 4 caracteres.');
      return;
    }
    if (setupPin.trim() !== setupPinConfirm.trim()) {
      setSetupError('Los PIN ingresados no coinciden.');
      return;
    }

    setSetupLoading(true);
    try {
      const response = await fetch('/api/host-setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: setupPin.trim() }),
      });
      const data = (await response.json()) as HostPinStatus & { error?: string };
      if (!response.ok) {
        setSetupError(data.error ?? 'No se pudo configurar el PIN.');
        return;
      }

      setPinStatus({ configured: true, source: data.source ?? 'claimed' });
      setHostPin(setupPin.trim());
      setSetupPin('');
      setSetupPinConfirm('');
    } catch {
      setSetupError('Error de conexión al guardar el PIN.');
    } finally {
      setSetupLoading(false);
    }
  }

  async function handleCreateRoom(event: FormEvent) {
    event.preventDefault();
    setTeacherError(null);

    const cleanCourse = courseName.trim();
    const cleanHost = hostName.trim() || 'Docente ICA';
    const cleanPin = hostPin.trim();

    if (cleanCourse.length < 2) {
      setTeacherError('Indica el nombre del curso (por ejemplo: Italiano A1).');
      return;
    }
    if (!cleanPin) {
      setTeacherError('Ingresa tu PIN de docente para abrir un aula.');
      return;
    }

    setTeacherLoading(true);
    try {
      const response = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courseName: cleanCourse,
          hostName: cleanHost,
          hostPin: cleanPin,
          waitingRoomEnabled,
        }),
      });
      const data = (await response.json()) as {
        room?: RoomPublicInfo;
        hostToken?: string;
        error?: string;
      };
      if (!response.ok || !data.room || !data.hostToken) {
        setTeacherError(data.error ?? 'No se pudo crear el aula.');
        return;
      }

      const shareUrl = buildRoomShareUrl(data.room.code);
      setCreatedRoom({
        room: data.room,
        hostToken: data.hostToken,
        hostName: cleanHost,
        shareUrl,
      });
    } catch {
      setTeacherError('Error de conexión con el servidor. Intenta nuevamente.');
    } finally {
      setTeacherLoading(false);
    }
  }

  async function handleCopyShareLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2400);
    } catch {
      setCopiedLink(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-[#061121] via-[#071426] to-[#09172b] text-[#f8fafc]">
      {/* Clean 3-zone top bar */}
      <header className="w-full border-b border-[#172d4a] bg-[#061121]/95 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 h-18 flex items-center justify-between gap-6">
          <a
            href={window.location.pathname}
            className="flex items-center gap-3.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#e7c77f] rounded-md"
          >
            <IcaLogo className="h-10 w-auto" />
            <span className="font-display text-lg sm:text-xl font-semibold tracking-tight text-[#f8fafc]">
              Aula Virtual ICA
            </span>
          </a>

          <nav
            aria-label="Plataformas de Idiomas con Alex"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#b4c5dc]"
          >
            {ICA_PLATFORM_LINKS.map((link) => (
              <a
                key={link.label}
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 hover:text-[#e7c77f] transition-colors whitespace-nowrap shrink-0 py-1 border-b border-transparent hover:border-[#e7c77f]/60"
              >
                <span>{link.label}</span>
                <ExternalLink className="w-3.5 h-3.5 opacity-70" aria-hidden="true" />
              </a>
            ))}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => {
                setCreatedRoom(null);
                setMode((prev) => (prev === 'student' ? 'teacher' : 'student'));
              }}
              className="px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg border border-[#1c3556] bg-[#0a1a30] text-[#e7c77f] hover:bg-[#0d1f38] hover:border-[#e7c77f]/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {mode === 'student' ? 'Acceso docente' : 'Acceso estudiante'}
            </button>
          </div>
        </div>
      </header>

      {/* Main split content */}
      <main className="flex-1 flex items-center">
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-10 sm:py-16">
          {notice && (
            <div
              role="status"
              className="mb-8 px-5 py-3.5 rounded-xl bg-[#0d1f38] border border-[#1c3556] text-sm text-[#e7c77f] flex items-center justify-between gap-4"
            >
              <span>{notice}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
            {/* Editorial left column */}
            <section className="lg:col-span-6 space-y-8 pt-2">
              <div className="space-y-4">
                <p className="text-sm font-medium text-[#e7c77f] tracking-wide">
                  Idiomas con Alex · Clases en vivo
                </p>
                <h1 className="font-display text-3xl sm:text-5xl font-semibold leading-[1.15] tracking-tight text-[#f8fafc]">
                  Tu aula virtual académica, sin límites de tiempo.
                </h1>
                <p className="text-base sm:text-lg leading-relaxed text-[#b4c5dc] max-w-xl">
                  Diseñada especialmente para grupos reducidos. Video fluido, audio compartido para
                  comprensión auditiva, pizarra colaborativa y grabación directa desde tu navegador.
                </p>
              </div>

              <div className="border-t border-[#172d4a] pt-7 grid grid-cols-1 sm:grid-cols-3 gap-6">
                <div className="space-y-1.5">
                  <p className="font-display text-xl font-semibold text-[#f8fafc] tabular-nums">
                    1 + 6
                  </p>
                  <p className="text-sm text-[#9db2cb] leading-snug">
                    Docente y hasta 6 estudiantes en conexión directa de baja latencia.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <p className="font-display text-xl font-semibold text-[#f8fafc]">
                    Sin cortes
                  </p>
                  <p className="text-sm text-[#9db2cb] leading-snug">
                    Múltiples aulas simultáneas sin restricciones de duración ni licencias.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <p className="font-display text-xl font-semibold text-[#f8fafc]">
                    Cámara opcional
                  </p>
                  <p className="text-sm text-[#9db2cb] leading-snug">
                    Recomendada para conversar con naturalidad, nunca obligatoria.
                  </p>
                </div>
              </div>

              <div className="pt-1">
                <PWAInstallButton />
              </div>

              {/* Mobile external links */}
              <div className="flex md:hidden items-center gap-6 pt-2 text-sm text-[#b4c5dc]">
                {ICA_PLATFORM_LINKS.map((link) => (
                  <a
                    key={link.label}
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 hover:text-[#e7c77f] transition-colors"
                  >
                    <span>{link.label}</span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-70" aria-hidden="true" />
                  </a>
                ))}
              </div>
            </section>

            {/* Interactive Access Card */}
            <section className="lg:col-span-6">
              <div className="rounded-2xl bg-[#0a1a30] border border-[#172d4a] p-6 sm:p-8 shadow-2xl shadow-black/30">
                {/* Mode segmented switch */}
                <div
                  role="tablist"
                  aria-label="Tipo de acceso al aula"
                  className="grid grid-cols-2 gap-1.5 p-1.5 rounded-xl bg-[#061121] border border-[#172d4a] mb-7"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'student'}
                    onClick={() => {
                      setMode('student');
                      setStudentError(null);
                    }}
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      mode === 'student'
                        ? 'bg-[#0d1f38] text-[#f8fafc] border border-[#1c3556]'
                        : 'text-[#9db2cb] hover:text-[#f8fafc] border border-transparent'
                    }`}
                  >
                    <UserPlus className="w-4 h-4 shrink-0 text-[#e7c77f]" aria-hidden="true" />
                    <span>Unirse a clase</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'teacher'}
                    onClick={() => {
                      setMode('teacher');
                      setTeacherError(null);
                    }}
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      mode === 'teacher'
                        ? 'bg-[#0d1f38] text-[#f8fafc] border border-[#1c3556]'
                        : 'text-[#9db2cb] hover:text-[#f8fafc] border border-transparent'
                    }`}
                  >
                    <Video className="w-4 h-4 shrink-0 text-[#e7c77f]" aria-hidden="true" />
                    <span>Crear aula (Docente)</span>
                  </button>
                </div>

                {/* STUDENT JOIN FLOW */}
                {mode === 'student' && (
                  <form onSubmit={handleStudentJoin} className="space-y-5">
                    <div className="space-y-1">
                      <h2 className="font-display text-2xl font-semibold text-[#f8fafc]">
                        Unirse a una clase
                      </h2>
                      <p className="text-sm text-[#9db2cb]">
                        Ingresa con el código o el enlace directo que te envió tu docente.
                      </p>
                    </div>

                    <div className="space-y-4">
                      <div>
                        <label
                          htmlFor="student-room-code"
                          className="block text-sm font-medium text-[#b4c5dc] mb-1.5"
                        >
                          Código de aula o enlace directo
                        </label>
                        <input
                          id="student-room-code"
                          type="text"
                          value={roomInput}
                          onChange={(e) => setRoomInput(e.target.value)}
                          placeholder="Ej. ICA-4K9P2M o pega el enlace"
                          autoComplete="off"
                          className="w-full rounded-xl bg-[#061121] border border-[#1c3556] px-4 py-3 text-sm text-[#f8fafc] placeholder:text-[#9db2cb]/50 focus:outline-none focus:border-[#e7c77f] transition-colors"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="student-name"
                          className="block text-sm font-medium text-[#b4c5dc] mb-1.5"
                        >
                          Tu nombre
                        </label>
                        <input
                          id="student-name"
                          type="text"
                          value={studentName}
                          onChange={(e) => setStudentName(e.target.value)}
                          placeholder="Ej. Sofía Martínez"
                          maxLength={60}
                          autoComplete="name"
                          className="w-full rounded-xl bg-[#061121] border border-[#1c3556] px-4 py-3 text-sm text-[#f8fafc] placeholder:text-[#9db2cb]/50 focus:outline-none focus:border-[#e7c77f] transition-colors"
                        />
                      </div>
                    </div>

                    {studentError && (
                      <p
                        role="alert"
                        className="text-sm text-rose-300 bg-rose-950/40 border border-rose-800/60 rounded-xl px-4 py-2.5"
                      >
                        {studentError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={studentLoading}
                      className="w-full py-3.5 px-5 rounded-xl bg-[#e7c77f] hover:bg-[#f1d89b] disabled:opacity-60 text-[#061121] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <span>{studentLoading ? 'Verificando aula...' : 'Continuar a sala de preparación'}</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </form>
                )}

                {/* TEACHER FLOW */}
                {mode === 'teacher' && (
                  <div>
                    {/* First-run host PIN setup if server env HOST_PIN is not configured yet */}
                    {pinStatus && !pinStatus.configured && (
                      <form onSubmit={handleSetupHostPin} className="space-y-5">
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2 text-[#e7c77f]">
                            <KeyRound className="w-4 h-4" aria-hidden="true" />
                            <span className="text-xs font-semibold tracking-wide">
                              Configuración inicial del docente
                            </span>
                          </div>
                          <h2 className="font-display text-2xl font-semibold text-[#f8fafc]">
                            Define tu PIN de anfitrión
                          </h2>
                          <p className="text-sm text-[#9db2cb] leading-relaxed">
                            Para proteger la creación de aulas, crea un PIN personal de docente. En
                            producción también puedes fijarlo con la variable{' '}
                            <code className="text-[#e7c77f] text-xs">HOST_PIN</code>.
                          </p>
                        </div>

                        <div className="space-y-4">
                          <div>
                            <label
                              htmlFor="setup-pin"
                              className="block text-sm font-medium text-[#b4c5dc] mb-1.5"
                            >
                              Nuevo PIN de docente (mínimo 4 caracteres)
                            </label>
                            <input
                              id="setup-pin"
                              type="password"
                              value={setupPin}
                              onChange={(e) => setSetupPin(e.target.value)}
                              placeholder="Ingresa tu PIN privado"
                              autoComplete="new-password"
                              className="w-full rounded-xl bg-[#061121] border border-[#1c3556] px-4 py-3 text-sm text-[#f8fafc] placeholder:text-[#9db2cb]/50 focus:outline-none focus:border-[#e7c77f]"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="setup-pin-confirm"
                              className="block text-sm font-medium text-[#b4c5dc] mb-1.5"
                            >
                              Confirmar PIN
                            </label>
                            <input
                              id="setup-pin-confirm"
                              type="password"
                              value={setupPinConfirm}
                              onChange={(e) => setSetupPinConfirm(e.target.value)}
                              placeholder="Repite el PIN"
                              autoComplete="new-password"
                              className="w-full rounded-xl bg-[#061121] border border-[#1c3556] px-4 py-3 text-sm text-[#f8fafc] placeholder:text-[#9db2cb]/50 focus:outline-none focus:border-[#e7c77f]"
                            />
                          </div>
                        </div>

                        {setupError && (
                          <p
                            role="alert"
                            className="text-sm text-rose-300 bg-rose-950/40 border border-rose-800/60 rounded-xl px-4 py-2.5"
                          >
                            {setupError}
                          </p>
                        )}

                        <button
                          type="submit"
                          disabled={setupLoading}
                          className="w-full py-3.5 px-5 rounded-xl bg-[#e7c77f] hover:bg-[#f1d89b] disabled:opacity-60 text-[#061121] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                        >
                          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                          <span>{setupLoading ? 'Guardando PIN...' : 'Guardar PIN y continuar'}</span>
                        </button>
                      </form>
                    )}

                    {/* Room creation form */}
                    {(!pinStatus || pinStatus.configured) && !createdRoom && (
                      <form onSubmit={handleCreateRoom} className="space-y-5">
                        <div className="space-y-1">
                          <h2 className="font-display text-2xl font-semibold text-[#f8fafc]">
                            Crear aula en vivo
                          </h2>
                          <p className="text-sm text-[#9db2cb]">
                            Genera un enlace exclusivo para tu curso y compártelo por WhatsApp.
                          </p>
                        </div>

                        <div className="space-y-4">
                          <div>
                            <label
                              htmlFor="course-name"
                              className="block text-sm font-medium text-[#b4c5dc] mb-1.5"
                            >
                              Nombre del curso
                            </label>
                            <input
                              id="course-name"
                              type="text"
                              value={courseName}
                              onChange={(e) => setCourseName(e.target.value)}
                              placeholder="Ej. Italiano A1 — Grupo Martes"
                              maxLength={80}
                              className="w-full rounded-xl bg-[#061121] border border-[#1c3556] px-4 py-3 text-sm text-[#f8fafc] placeholder:text-[#9db2cb]/50 focus:outline-none focus:border-[#e7c77f]"
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                              <label
                                htmlFor="host-name"
                                className="block text-sm font-medium text-[#b4c5dc] mb-1.5"
                              >
                                Nombre del docente
                              </label>
                              <input
                                id="host-name"
                                type="text"
                                value={hostName}
                                onChange={(e) => setHostName(e.target.value)}
                                placeholder="Prof. Alex"
                                maxLength={60}
                                className="w-full rounded-xl bg-[#061121] border border-[#1c3556] px-4 py-3 text-sm text-[#f8fafc] placeholder:text-[#9db2cb]/50 focus:outline-none focus:border-[#e7c77f]"
                              />
                            </div>

                            <div>
                              <label
                                htmlFor="host-pin"
                                className="block text-sm font-medium text-[#b4c5dc] mb-1.5"
                              >
                                PIN de docente
                              </label>
                              <div className="relative">
                                <input
                                  id="host-pin"
                                  type="password"
                                  value={hostPin}
                                  onChange={(e) => setHostPin(e.target.value)}
                                  placeholder="••••••••"
                                  autoComplete="current-password"
                                  className="w-full rounded-xl bg-[#061121] border border-[#1c3556] pl-4 pr-10 py-3 text-sm text-[#f8fafc] placeholder:text-[#9db2cb]/50 focus:outline-none focus:border-[#e7c77f]"
                                />
                                <Lock
                                  className="w-4 h-4 text-[#9db2cb]/60 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                                  aria-hidden="true"
                                />
                              </div>
                            </div>
                          </div>

                          <label className="flex items-start gap-3 pt-1 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={waitingRoomEnabled}
                              onChange={(e) => setWaitingRoomEnabled(e.target.checked)}
                              className="mt-0.5 h-4 w-4 rounded border-[#1c3556] bg-[#061121] accent-[#e7c77f] cursor-pointer"
                            />
                            <span className="text-sm text-[#b4c5dc] leading-snug">
                              Activar sala de espera para admitir estudiantes uno por uno
                            </span>
                          </label>
                        </div>

                        {teacherError && (
                          <p
                            role="alert"
                            className="text-sm text-rose-300 bg-rose-950/40 border border-rose-800/60 rounded-xl px-4 py-2.5"
                          >
                            {teacherError}
                          </p>
                        )}

                        <button
                          type="submit"
                          disabled={teacherLoading}
                          className="w-full py-3.5 px-5 rounded-xl bg-[#e7c77f] hover:bg-[#f1d89b] disabled:opacity-60 text-[#061121] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                        >
                          <span>{teacherLoading ? 'Generando aula...' : 'Generar aula y enlace'}</span>
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </form>
                    )}

                    {/* Created room summary with direct WhatsApp share */}
                    {createdRoom && (
                      <div className="space-y-6">
                        <div className="space-y-1.5">
                          <p className="text-xs font-semibold text-[#e7c77f]">Aula creada</p>
                          <h2 className="font-display text-2xl font-semibold text-[#f8fafc]">
                            {createdRoom.room.courseName}
                          </h2>
                          <p className="text-sm text-[#9db2cb]">
                            Código:{' '}
                            <span className="font-mono font-semibold text-[#f8fafc] tabular-nums">
                              {createdRoom.room.code}
                            </span>
                            <span aria-hidden="true"> · </span>
                            <span>
                              {createdRoom.room.waitingRoomEnabled
                                ? 'Sala de espera activada'
                                : 'Ingreso directo'}
                            </span>
                          </p>
                        </div>

                        <div className="rounded-xl bg-[#061121] border border-[#172d4a] p-4 space-y-3">
                          <p className="text-xs text-[#9db2cb]">Enlace directo para estudiantes</p>
                          <p className="text-xs font-mono text-[#f8fafc] break-all select-all">
                            {createdRoom.shareUrl}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                            <button
                              type="button"
                              onClick={() => handleCopyShareLink(createdRoom.shareUrl)}
                              className="py-2.5 px-4 rounded-lg bg-[#0d1f38] hover:bg-[#142a4a] border border-[#1c3556] text-xs font-semibold text-[#f8fafc] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                            >
                              {copiedLink ? (
                                <>
                                  <Check className="w-4 h-4 text-[#e7c77f]" aria-hidden="true" />
                                  <span>Enlace copiado</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-4 h-4 text-[#e7c77f]" aria-hidden="true" />
                                  <span>Copiar enlace</span>
                                </>
                              )}
                            </button>

                            <a
                              href={buildWhatsAppShareUrl(
                                createdRoom.room.courseName,
                                createdRoom.room.code,
                                createdRoom.shareUrl,
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="py-2.5 px-4 rounded-lg bg-[#0d1f38] hover:bg-[#142a4a] border border-[#1c3556] text-xs font-semibold text-[#f8fafc] flex items-center justify-center gap-2 transition-colors"
                            >
                              <MessageCircle className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                              <span>Compartir por WhatsApp</span>
                            </a>
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-3">
                          <button
                            type="button"
                            onClick={() =>
                              onEnterPreJoin({
                                roomCode: createdRoom.room.code,
                                courseName: createdRoom.room.courseName,
                                displayName: createdRoom.hostName,
                                role: 'host',
                                hostToken: createdRoom.hostToken,
                                waitingRoomEnabled: createdRoom.room.waitingRoomEnabled,
                              })
                            }
                            className="flex-1 py-3.5 px-5 rounded-xl bg-[#e7c77f] hover:bg-[#f1d89b] text-[#061121] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                          >
                            <span>Entrar a la sala de preparación</span>
                            <ArrowRight className="w-4 h-4" aria-hidden="true" />
                          </button>

                          <button
                            type="button"
                            onClick={() => setCreatedRoom(null)}
                            className="py-3.5 px-4 rounded-xl border border-[#1c3556] text-sm font-medium text-[#b4c5dc] hover:text-[#f8fafc] hover:bg-[#0d1f38] transition-colors cursor-pointer"
                          >
                            Crear otra
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      </main>

      <footer className="border-t border-[#172d4a] py-5 px-4 sm:px-8">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#9db2cb]">
          <span>Idiomas con Alex · Aula Virtual ICA</span>
          <span>Aulas privadas en vivo para grupos reducidos</span>
        </div>
      </footer>
    </div>
  );
}
