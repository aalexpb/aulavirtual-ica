import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  ExternalLink,
  Maximize2,
  Minimize2,
  MonitorOff,
  PenTool,
  RefreshCw,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AnnotationItem,
  AnnotationTool,
  LaserPointerState,
  ParticipantInfo,
} from '../types/classroom';
import { AnnotationToolbar, ScreenAnnotationOverlay } from './ScreenAnnotationOverlay';

interface CaptureControllerLike {
  forwardWheel?: (element: HTMLElement | null) => Promise<void>;
  getSupportedZoomLevels?: () => number[];
  setZoomLevel?: (level: number) => Promise<void>;
  zoomLevel?: number;
}

interface ScreenShareStageProps {
  sharer: ParticipantInfo;
  stream: MediaStream | null;
  isLocalSharer: boolean;
  displaySurface: 'monitor' | 'window' | 'browser' | 'unknown';
  companionOpen: boolean;
  annotationEnabled: boolean;
  expandedViewport: boolean;
  annotations: AnnotationItem[];
  remotePointers: Record<string, LaserPointerState>;
  selfId: string;
  isHost: boolean;
  hasSharedAudio: boolean;
  sharedAudioEnabled: boolean;
  captureController?: CaptureControllerLike | null;
  onToggleAnnotation: () => void;
  onToggleExpandedViewport: () => void;
  onAddAnnotation: (item: AnnotationItem) => void;
  onRemoveAnnotation: (itemId: string) => void;
  onClearAnnotations: () => void;
  onAnnotationPointer: (x: number, y: number, active: boolean, page?: number) => void;
  onOpenCompanion: () => void;
  onSwitchSource: () => void;
  onToggleSharedAudio: () => void;
  onStopSharing: () => void;
}

export function ScreenShareStage({
  sharer,
  stream,
  isLocalSharer,
  displaySurface,
  companionOpen,
  annotationEnabled,
  expandedViewport,
  annotations,
  remotePointers,
  selfId,
  isHost,
  hasSharedAudio,
  sharedAudioEnabled,
  captureController,
  onToggleAnnotation,
  onToggleExpandedViewport,
  onAddAnnotation,
  onRemoveAnnotation,
  onClearAnnotations,
  onAnnotationPointer,
  onOpenCompanion,
  onSwitchSource,
  onToggleSharedAudio,
  onStopSharing,
}: ScreenShareStageProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const wheelBoxRef = useRef<HTMLDivElement | null>(null);

  const [showMonitorPreview, setShowMonitorPreview] = useState<boolean>(false);
  const [videoAspect, setVideoAspect] = useState<number>(16 / 9);
  const [fittedBox, setFittedBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [zoomLevels, setZoomLevels] = useState<number[]>([]);
  const [currentZoom, setCurrentZoom] = useState<number>(100);

  // Freely draggable Zoom-style vertical annotation toolbar (starts on left edge, movable anywhere)
  const [tool, setTool] = useState<AnnotationTool>('pen');
  const [color, setColor] = useState<string>('#ef4444');
  const [strokeSize, setStrokeSize] = useState<number>(3.5);

  const hideForInfiniteMirror =
    isLocalSharer && displaySurface === 'monitor' && !showMonitorPreview;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (hideForInfiniteMirror || !stream) {
      video.srcObject = null;
      return;
    }
    video.srcObject = stream;
    video.play().catch(() => {});
  }, [hideForInfiniteMirror, stream]);

  useEffect(() => {
    if (!expandedViewport) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        onToggleExpandedViewport();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expandedViewport, onToggleExpandedViewport]);

  useEffect(() => {
    const container = stageBoxRef.current;
    if (!container) return;

    const recalc = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const boxAspect = rect.width / rect.height;
      if (boxAspect > videoAspect) {
        const h = rect.height;
        const w = h * videoAspect;
        setFittedBox({ w: Math.round(w), h: Math.round(h) });
      } else {
        const w = rect.width;
        const h = w / videoAspect;
        setFittedBox({ w: Math.round(w), h: Math.round(h) });
      }
    };

    recalc();
    const ro = new ResizeObserver(recalc);
    ro.observe(container);
    return () => ro.disconnect();
  }, [videoAspect, expandedViewport]);

  useEffect(() => {
    if (!isLocalSharer || displaySurface !== 'browser' || !captureController) {
      setZoomLevels([]);
      return;
    }

    if (typeof captureController.getSupportedZoomLevels === 'function') {
      try {
        const levels = captureController.getSupportedZoomLevels();
        if (Array.isArray(levels) && levels.length > 0) {
          setZoomLevels(levels);
          setCurrentZoom(captureController.zoomLevel ?? 100);
        }
      } catch {
        setZoomLevels([]);
      }
    }

    const wheelEl = wheelBoxRef.current;
    if (!annotationEnabled && wheelEl && typeof captureController.forwardWheel === 'function') {
      captureController.forwardWheel(wheelEl).catch(() => {});
      return () => {
        captureController.forwardWheel?.(null).catch(() => {});
      };
    }
  }, [annotationEnabled, captureController, displaySurface, isLocalSharer]);

  const handleAdjustTabZoom = async (direction: 'in' | 'out') => {
    if (!captureController?.setZoomLevel || zoomLevels.length === 0) return;
    const currentIdx = zoomLevels.reduce(
      (bestIdx, lvl, idx) =>
        Math.abs(lvl - currentZoom) < Math.abs(zoomLevels[bestIdx] - currentZoom) ? idx : bestIdx,
      0,
    );
    const nextIdx =
      direction === 'in'
        ? Math.min(zoomLevels.length - 1, currentIdx + 1)
        : Math.max(0, currentIdx - 1);
    const nextLevel = zoomLevels[nextIdx];
    try {
      await captureController.setZoomLevel(nextLevel);
      setCurrentZoom(nextLevel);
    } catch {
      // Ignore unsupported zoom transition
    }
  };

  const screenAnnotations = useMemo(
    () => annotations.filter((it) => typeof it.page !== 'number'),
    [annotations],
  );

  const lastUndoableItem = useMemo(() => {
    for (let i = screenAnnotations.length - 1; i >= 0; i -= 1) {
      if (isHost || screenAnnotations[i].authorId === selfId) {
        return screenAnnotations[i];
      }
    }
    return null;
  }, [isHost, screenAnnotations, selfId]);

  const surfaceLabel =
    displaySurface === 'window'
      ? 'Ventana de aplicación'
      : displaySurface === 'browser'
        ? 'Pestaña del navegador'
        : displaySurface === 'monitor'
          ? 'Pantalla completa'
          : 'Contenido compartido';

  return (
    <div
      className={
        expandedViewport
          ? 'fixed inset-0 z-40 bg-[#040c18] flex flex-col overflow-hidden'
          : 'relative w-full h-full rounded-xl bg-[#071324] border border-[#172d4a] overflow-hidden flex flex-col'
      }
    >
      {/* Compact top toolbar */}
      <div className="shrink-0 px-3 py-2 bg-[#09172b] border-b border-[#172d4a] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-[#e7c77f] truncate">
            {isLocalSharer
              ? `Estás presentando · ${surfaceLabel}`
              : `${sharer.name} está compartiendo pantalla`}
          </span>
          {screenAnnotations.length > 0 && (
            <span className="text-[11px] text-[#9db2cb] whitespace-nowrap">
              · {screenAnnotations.length}{' '}
              {screenAnnotations.length === 1 ? 'anotación' : 'anotaciones'}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isLocalSharer && displaySurface === 'browser' && zoomLevels.length > 0 && (
            <div className="inline-flex items-center gap-0.5 rounded-lg bg-[#0a1a30] border border-[#172d4a] p-0.5">
              <button
                type="button"
                onClick={() => handleAdjustTabZoom('out')}
                title="Reducir zoom de la pestaña compartida"
                className="h-7 w-7 rounded flex items-center justify-center text-[#b4c5dc] hover:text-[#f8fafc] hover:bg-[#0d1f38] cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono tabular-nums text-[#b4c5dc] px-1">
                {currentZoom}%
              </span>
              <button
                type="button"
                onClick={() => handleAdjustTabZoom('in')}
                title="Ampliar zoom de la pestaña compartida"
                className="h-7 w-7 rounded flex items-center justify-center text-[#b4c5dc] hover:text-[#f8fafc] hover:bg-[#0d1f38] cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {isLocalSharer && hasSharedAudio && (
            <button
              type="button"
              onClick={onToggleSharedAudio}
              title={sharedAudioEnabled ? 'Silenciar audio compartido' : 'Activar audio compartido'}
              className={`h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                sharedAudioEnabled
                  ? 'bg-[#0a1a30] border-[#1c3556] text-[#e7c77f] hover:bg-[#0d1f38]'
                  : 'bg-rose-950/80 border-rose-800 text-rose-200 hover:bg-rose-900'
              }`}
            >
              {sharedAudioEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {sharedAudioEnabled ? 'Audio compartido' : 'Audio silenciado'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleAnnotation}
            title="Activar o desactivar la barra de anotaciones sobre el contenido compartido"
            className={`h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              annotationEnabled
                ? 'bg-[#e7c77f] text-[#061121] border-[#e7c77f]'
                : 'bg-[#0a1a30] hover:bg-[#0d1f38] border-[#172d4a] text-[#f8fafc]'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            <span>{annotationEnabled ? 'Anotando' : 'Anotar'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleExpandedViewport}
            title={expandedViewport ? 'Restaurar vista del aula (Esc)' : 'Expandir a pantalla completa del aula'}
            className="h-8 px-2.5 rounded-lg bg-[#0a1a30] hover:bg-[#0d1f38] border border-[#172d4a] text-xs font-medium text-[#f8fafc] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {expandedViewport ? (
              <Minimize2 className="w-3.5 h-3.5 text-[#e7c77f]" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5 text-[#e7c77f]" />
            )}
            <span className="hidden md:inline">
              {expandedViewport ? 'Restaurar' : 'Expandir'}
            </span>
          </button>

          {isLocalSharer && (
            <>
              <button
                type="button"
                onClick={onOpenCompanion}
                title="Panel flotante independiente con cámaras y controles sobre tus aplicaciones"
                className={`h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  companionOpen
                    ? 'bg-[#0d1f38] border-[#e7c77f]/60 text-[#e7c77f]'
                    : 'bg-[#e7c77f] hover:bg-[#f1d89b] border-[#e7c77f] text-[#061121]'
                }`}
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{companionOpen ? 'Panel activo' : 'Panel flotante'}</span>
              </button>

              {displaySurface === 'monitor' && (
                <button
                  type="button"
                  onClick={() => setShowMonitorPreview((v) => !v)}
                  className="h-8 px-2.5 rounded-lg bg-[#0a1a30] hover:bg-[#0d1f38] border border-[#172d4a] text-xs font-medium text-[#b4c5dc] hover:text-[#f8fafc] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {showMonitorPreview ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span className="hidden md:inline">
                    {showMonitorPreview ? 'Ocultar espejo' : 'Vista previa'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={onSwitchSource}
                title="Cambiar ventana, pestaña o pantalla compartida"
                className="h-8 px-2.5 rounded-lg bg-[#0a1a30] hover:bg-[#0d1f38] border border-[#172d4a] text-xs font-medium text-[#f8fafc] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#e7c77f]" />
                <span className="hidden lg:inline">Cambiar fuente</span>
              </button>

              <button
                type="button"
                onClick={onStopSharing}
                className="h-8 px-2.5 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <MonitorOff className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Dejar de compartir</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main full-size shared display area */}
      <div
        ref={stageBoxRef}
        className="flex-1 min-h-0 relative flex items-center justify-center bg-[#040c18] overflow-hidden"
      >
        {/* Freely draggable Zoom-style vertical annotation toolbar (starts on left edge, movable anywhere) */}
        {annotationEnabled && !hideForInfiniteMirror && (
          <AnnotationToolbar
            tool={tool}
            color={color}
            strokeSize={strokeSize}
            canUndo={Boolean(lastUndoableItem)}
            canClear={screenAnnotations.length > 0}
            onSelectTool={setTool}
            onSelectColor={setColor}
            onSelectStrokeSize={setStrokeSize}
            onUndo={() => lastUndoableItem && onRemoveAnnotation(lastUndoableItem.id)}
            onClear={onClearAnnotations}
            draggable
            defaultOrientation="vertical"
            initialOffset={{ x: 12, y: 12 }}
          />
        )}

        {hideForInfiniteMirror ? (
          <div className="max-w-lg mx-auto px-6 py-8 text-center space-y-5">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#e7c77f]">
                Pantalla completa en transmisión
              </p>
              <h2 className="font-display text-2xl font-semibold text-[#f8fafc]">
                Trabaja directamente en tus aplicaciones
              </h2>
              <p className="text-sm text-[#b4c5dc] leading-relaxed">
                Ocultamos la vista previa local para evitar el efecto espejo mientras compartes toda
                tu pantalla. Para subrayar o anotar a tamaño completo, comparte una ventana
                específica o activa la vista previa local.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={onOpenCompanion}
                className="px-4 py-2.5 rounded-xl bg-[#e7c77f] hover:bg-[#f1d89b] text-[#061121] text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Abrir panel flotante</span>
              </button>

              <button
                type="button"
                onClick={onSwitchSource}
                className="px-4 py-2.5 rounded-xl bg-[#0d1f38] hover:bg-[#142a4a] border border-[#1c3556] text-[#f8fafc] text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4 text-[#e7c77f]" />
                <span>Elegir ventana específica</span>
              </button>

              <button
                type="button"
                onClick={() => setShowMonitorPreview(true)}
                className="px-4 py-2.5 rounded-xl bg-[#0a1a30] hover:bg-[#0d1f38] border border-[#172d4a] text-[#b4c5dc] hover:text-[#f8fafc] text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Eye className="w-4 h-4 text-[#e7c77f]" />
                <span>Vista previa local</span>
              </button>
            </div>
          </div>
        ) : (
          <div
            ref={wheelBoxRef}
            className="relative flex items-center justify-center bg-black overflow-hidden"
            style={
              fittedBox.w > 0 && fittedBox.h > 0
                ? { width: `${fittedBox.w}px`, height: `${fittedBox.h}px` }
                : { width: '100%', height: '100%' }
            }
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                if (v.videoWidth > 0 && v.videoHeight > 0) {
                  setVideoAspect(v.videoWidth / v.videoHeight);
                }
              }}
              onResize={(e) => {
                const v = e.currentTarget;
                if (v.videoWidth > 0 && v.videoHeight > 0) {
                  setVideoAspect(v.videoWidth / v.videoHeight);
                }
              }}
              className="w-full h-full object-contain block"
            />

            <ScreenAnnotationOverlay
              items={annotations}
              remotePointers={remotePointers}
              selfId={selfId}
              isHost={isHost}
              interactive={annotationEnabled}
              showToolbar={false}
              tool={tool}
              color={color}
              strokeSize={strokeSize}
              onAddItem={onAddAnnotation}
              onRemoveItem={onRemoveAnnotation}
              onClearAll={onClearAnnotations}
              onPointerMove={onAnnotationPointer}
            />
          </div>
        )}
      </div>
    </div>
  );
}
