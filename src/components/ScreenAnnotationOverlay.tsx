import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Circle,
  Eraser,
  GripVertical,
  Hand,
  Highlighter,
  Minus,
  MousePointer2,
  Pen,
  RotateCw,
  Square,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react';
import type {
  AnnotationItem,
  AnnotationShape,
  AnnotationShapeKind,
  AnnotationStroke,
  AnnotationText,
  AnnotationTool,
  LaserPointerState,
  WhiteboardPoint,
} from '../types/classroom';

export const ANNOTATION_COLORS = [
  { hex: '#ef4444', label: 'Rojo' },
  { hex: '#e7c77f', label: 'Dorado ICA' },
  { hex: '#38bdf8', label: 'Azul' },
  { hex: '#22c55e', label: 'Verde' },
  { hex: '#facc15', label: 'Amarillo' },
  { hex: '#f8fafc', label: 'Blanco' },
  { hex: '#0f172a', label: 'Negro' },
] as const;

export interface AnnotationToolbarProps {
  tool: AnnotationTool;
  color: string;
  strokeSize: number;
  canUndo: boolean;
  canClear: boolean;
  navigateMode?: boolean;
  onToggleNavigateMode?: (navigate: boolean) => void;
  onSelectTool: (tool: AnnotationTool) => void;
  onSelectColor: (color: string) => void;
  onSelectStrokeSize: (size: number) => void;
  onUndo: () => void;
  onClear: () => void;
  draggable?: boolean;
  compact?: boolean;
  defaultOrientation?: 'vertical' | 'horizontal';
  initialOffset?: { x: number; y: number };
}

export function AnnotationToolbar({
  tool,
  color,
  strokeSize,
  canUndo,
  canClear,
  navigateMode = false,
  onToggleNavigateMode,
  onSelectTool,
  onSelectColor,
  onSelectStrokeSize,
  onUndo,
  onClear,
  draggable = false,
  compact = false,
  defaultOrientation = 'horizontal',
  initialOffset = { x: 14, y: 14 },
}: AnnotationToolbarProps) {
  const [orientation, setOrientation] = useState<'vertical' | 'horizontal'>(defaultOrientation);
  const [collapsed, setCollapsed] = useState<boolean>(false);
  const [pos, setPos] = useState<{ x: number; y: number }>(initialOffset);

  const barRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggable) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: pos.x,
      originY: pos.y,
    };
  };

  const handleDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const parent = barRef.current?.offsetParent as HTMLElement | null;
    const barRect = barRef.current?.getBoundingClientRect();
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;

    let nextX = drag.originX + dx;
    let nextY = drag.originY + dy;

    if (parent && barRect) {
      const maxX = Math.max(8, parent.clientWidth - barRect.width - 8);
      const maxY = Math.max(8, parent.clientHeight - barRect.height - 8);
      nextX = Math.min(Math.max(8, nextX), maxX);
      nextY = Math.min(Math.max(8, nextY), maxY);
    } else {
      nextX = Math.max(8, nextX);
      nextY = Math.max(8, nextY);
    }

    setPos({ x: Math.round(nextX), y: Math.round(nextY) });
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
    }
  };

  const toolButtons: Array<{ id: AnnotationTool; label: string; icon: React.ReactNode }> = [
    { id: 'pointer', label: 'Puntero láser', icon: <MousePointer2 className="w-3.5 h-3.5" /> },
    { id: 'pen', label: 'Dibujar', icon: <Pen className="w-3.5 h-3.5" /> },
    { id: 'highlighter', label: 'Subrayar', icon: <Highlighter className="w-3.5 h-3.5" /> },
    { id: 'text', label: 'Texto', icon: <Type className="w-3.5 h-3.5" /> },
    { id: 'rect', label: 'Rectángulo', icon: <Square className="w-3.5 h-3.5" /> },
    { id: 'ellipse', label: 'Círculo', icon: <Circle className="w-3.5 h-3.5" /> },
    { id: 'arrow', label: 'Flecha', icon: <ArrowUpRight className="w-3.5 h-3.5" /> },
    { id: 'line', label: 'Línea', icon: <Minus className="w-3.5 h-3.5" /> },
    { id: 'eraser', label: 'Borrador', icon: <Eraser className="w-3.5 h-3.5" /> },
  ];

  const isVertical = draggable && orientation === 'vertical';
  const btnSize = compact ? 'h-7 w-7' : 'h-8 w-8';

  const toolbarContent = (
    <div
      ref={barRef}
      style={draggable ? { left: `${pos.x}px`, top: `${pos.y}px` } : undefined}
      className={`${
        draggable
          ? 'absolute z-30 shadow-2xl border border-[#1c3556] bg-[#061121]/95 backdrop-blur-sm rounded-xl'
          : 'w-full bg-[#09172b] border-b border-[#172d4a]'
      } ${
        isVertical
          ? 'flex flex-col items-center gap-1.5 p-1.5 max-h-[calc(100%-24px)] overflow-y-auto'
          : compact
            ? 'flex flex-wrap items-center justify-center gap-1 px-2 py-1.5'
            : 'flex flex-wrap items-center gap-1.5 px-2.5 py-1.5'
      } select-none`}
    >
      {/* Drag handle + orient/collapse controls (Zoom-style movable toolbar!) */}
      {draggable && (
        <div
          onPointerDown={handleDragStart}
          onPointerMove={handleDragMove}
          onPointerUp={handleDragEnd}
          onPointerCancel={handleDragEnd}
          title="Arrastra para mover la barra a cualquier lugar"
          className={`flex items-center justify-between gap-1 cursor-grab active:cursor-grabbing text-[#9db2cb] hover:text-[#e7c77f] touch-none ${
            isVertical
              ? 'w-full border-b border-[#172d4a] pb-1 flex-col'
              : 'border-r border-[#172d4a] pr-1.5'
          }`}
        >
          <div className="flex items-center gap-0.5">
            <GripVertical className="w-4 h-4" />
            {!isVertical && <span className="text-[10px] font-semibold uppercase tracking-wide">Mover</span>}
          </div>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onPointerDown={(ev) => ev.stopPropagation()}
              onClick={() => setOrientation((prev) => (prev === 'vertical' ? 'horizontal' : 'vertical'))}
              title={isVertical ? 'Cambiar a barra horizontal' : 'Cambiar a barra vertical'}
              className="h-6 w-6 rounded flex items-center justify-center text-[#9db2cb] hover:bg-[#0d1f38] hover:text-[#f8fafc] cursor-pointer"
            >
              <RotateCw className="w-3 h-3" />
            </button>
            <button
              type="button"
              onPointerDown={(ev) => ev.stopPropagation()}
              onClick={() => setCollapsed((v) => !v)}
              title={collapsed ? 'Mostrar herramientas' : 'Minimizar barra'}
              className="h-6 w-6 rounded flex items-center justify-center text-[#9db2cb] hover:bg-[#0d1f38] hover:text-[#f8fafc] cursor-pointer"
            >
              {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      )}

      {!collapsed && (
        <>
          {/* Optional Navigate / Scroll cursor tool (just like Zoom's Select mouse button) */}
          {onToggleNavigateMode && (
            <button
              type="button"
              onClick={() => onToggleNavigateMode(true)}
              title="Cursor / Desplazar documento"
              aria-label="Cursor para desplazar documento"
              className={`flex items-center justify-center rounded-lg transition-colors cursor-pointer ${btnSize} ${
                navigateMode
                  ? 'bg-[#e7c77f] text-[#061121]'
                  : 'text-[#b4c5dc] hover:bg-[#0d1f38] hover:text-[#f8fafc]'
              }`}
            >
              <Hand className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Drawing tools */}
          <div className={`flex items-center gap-0.5 ${isVertical ? 'flex-col' : 'flex-wrap'}`}>
            {toolButtons.map((btn) => {
              const selected = !navigateMode && tool === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => {
                    onToggleNavigateMode?.(false);
                    onSelectTool(btn.id);
                  }}
                  title={btn.label}
                  aria-label={btn.label}
                  className={`flex items-center justify-center rounded-lg transition-colors cursor-pointer ${btnSize} ${
                    selected
                      ? 'bg-[#e7c77f] text-[#061121]'
                      : 'text-[#b4c5dc] hover:bg-[#0d1f38] hover:text-[#f8fafc]'
                  }`}
                >
                  {btn.icon}
                </button>
              );
            })}
          </div>

          <div
            className={isVertical ? 'w-6 h-px bg-[#1c3556]' : 'h-5 w-px bg-[#1c3556] mx-0.5'}
            aria-hidden="true"
          />

          {/* Color swatches */}
          <div
            className={`flex items-center gap-1 ${
              isVertical ? 'grid grid-cols-2 gap-1.5 py-0.5' : 'flex-wrap'
            }`}
          >
            {ANNOTATION_COLORS.map((swatch) => (
              <button
                key={swatch.hex}
                type="button"
                onClick={() => {
                  onToggleNavigateMode?.(false);
                  onSelectColor(swatch.hex);
                }}
                title={swatch.label}
                aria-label={`Color ${swatch.label}`}
                className={`rounded-full transition-transform cursor-pointer ${
                  compact ? 'w-4 h-4' : 'w-4.5 h-4.5'
                } ${
                  color === swatch.hex
                    ? 'ring-2 ring-[#e7c77f] ring-offset-1 ring-offset-[#061121] scale-110'
                    : 'border border-white/25 hover:scale-105'
                }`}
                style={{ backgroundColor: swatch.hex }}
              />
            ))}
          </div>

          {!compact && (
            <>
              <div
                className={isVertical ? 'w-6 h-px bg-[#1c3556]' : 'h-5 w-px bg-[#1c3556] mx-0.5'}
                aria-hidden="true"
              />
              {/* Stroke width */}
              <div className={`flex items-center gap-0.5 ${isVertical ? 'flex-col' : ''}`}>
                {[
                  { size: 2.5, label: 'Fino', dot: 'w-1.5 h-1.5' },
                  { size: 4, label: 'Medio', dot: 'w-2 h-2' },
                  { size: 6.5, label: 'Grueso', dot: 'w-2.5 h-2.5' },
                ].map((opt) => (
                  <button
                    key={opt.size}
                    type="button"
                    onClick={() => onSelectStrokeSize(opt.size)}
                    title={`Grosor ${opt.label}`}
                    aria-label={`Grosor ${opt.label}`}
                    className={`h-7 w-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                      strokeSize === opt.size
                        ? 'bg-[#0d1f38] border border-[#e7c77f]/60'
                        : 'hover:bg-[#0d1f38]'
                    }`}
                  >
                    <span className={`rounded-full bg-[#f8fafc] ${opt.dot}`} />
                  </button>
                ))}
              </div>
            </>
          )}

          <div
            className={isVertical ? 'w-6 h-px bg-[#1c3556]' : 'h-5 w-px bg-[#1c3556] mx-0.5'}
            aria-hidden="true"
          />

          {/* Undo & Clear */}
          <div className={`flex items-center gap-0.5 ${isVertical ? 'flex-col' : ''}`}>
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              title="Deshacer última anotación"
              aria-label="Deshacer"
              className={`flex items-center justify-center rounded-lg transition-colors ${btnSize} ${
                canUndo
                  ? 'text-[#f8fafc] hover:bg-[#0d1f38] cursor-pointer'
                  : 'text-[#9db2cb]/40 cursor-not-allowed'
              }`}
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              disabled={!canClear}
              onClick={onClear}
              title="Limpiar todas las anotaciones"
              aria-label="Limpiar anotaciones"
              className={`flex items-center justify-center rounded-lg transition-colors ${btnSize} ${
                canClear
                  ? 'text-rose-300 hover:bg-rose-950/70 cursor-pointer'
                  : 'text-[#9db2cb]/40 cursor-not-allowed'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </>
      )}
    </div>
  );

  return toolbarContent;
}

interface ScreenAnnotationOverlayProps {
  items: AnnotationItem[];
  remotePointers: Record<string, LaserPointerState>;
  selfId: string;
  isHost: boolean;
  interactive: boolean;
  pageNumber?: number;
  compact?: boolean;
  showToolbar?: boolean;
  tool?: AnnotationTool;
  color?: string;
  strokeSize?: number;
  onToolChange?: (tool: AnnotationTool) => void;
  onColorChange?: (color: string) => void;
  onStrokeSizeChange?: (size: number) => void;
  onAddItem: (item: AnnotationItem) => void;
  onRemoveItem: (itemId: string) => void;
  onClearAll: () => void;
  onPointerMove: (x: number, y: number, active: boolean, page?: number) => void;
}

const SHAPE_TOOLS: ReadonlySet<AnnotationTool> = new Set(['rect', 'ellipse', 'arrow', 'line']);

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  strokeWidth: number,
) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLength = Math.max(12, strokeWidth * 4);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(
    x2 - headLength * Math.cos(angle - Math.PI / 6),
    y2 - headLength * Math.sin(angle - Math.PI / 6),
  );
  ctx.moveTo(x2, y2);
  ctx.lineTo(
    x2 - headLength * Math.cos(angle + Math.PI / 6),
    y2 - headLength * Math.sin(angle + Math.PI / 6),
  );
  ctx.stroke();
}

function renderAnnotationItem(
  ctx: CanvasRenderingContext2D,
  item: AnnotationItem,
  width: number,
  height: number,
) {
  const scaleFactor = Math.max(0.45, Math.min(1.4, width / 960));

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (item.kind === 'stroke') {
    if (item.points.length === 0) {
      ctx.restore();
      return;
    }
    ctx.globalAlpha = item.opacity;
    ctx.strokeStyle = item.color;
    ctx.fillStyle = item.color;
    ctx.lineWidth = Math.max(1.5, item.size * scaleFactor);

    if (item.points.length === 1) {
      const pt = item.points[0];
      ctx.beginPath();
      ctx.arc(pt.x * width, pt.y * height, Math.max(2, (item.size * scaleFactor) / 2), 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(item.points[0].x * width, item.points[0].y * height);
      for (let i = 1; i < item.points.length; i += 1) {
        const prev = item.points[i - 1];
        const curr = item.points[i];
        const midX = ((prev.x + curr.x) / 2) * width;
        const midY = ((prev.y + curr.y) / 2) * height;
        ctx.quadraticCurveTo(prev.x * width, prev.y * height, midX, midY);
      }
      const last = item.points[item.points.length - 1];
      ctx.lineTo(last.x * width, last.y * height);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (item.kind === 'shape') {
    const x1 = item.x1 * width;
    const y1 = item.y1 * height;
    const x2 = item.x2 * width;
    const y2 = item.y2 * height;
    const lineW = Math.max(1.75, item.size * scaleFactor);

    ctx.strokeStyle = item.color;
    ctx.lineWidth = lineW;

    if (item.shape === 'rect') {
      ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    } else if (item.shape === 'ellipse') {
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const rx = Math.abs(x2 - x1) / 2;
      const ry = Math.abs(y2 - y1) / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(rx, 1), Math.max(ry, 1), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (item.shape === 'line') {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    } else if (item.shape === 'arrow') {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      drawArrowHead(ctx, x1, y1, x2, y2, lineW);
    }
    ctx.restore();
    return;
  }

  if (item.kind === 'text') {
    const fontPx = Math.max(11, Math.round(item.fontSize * scaleFactor));
    ctx.font = `600 ${fontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textBaseline = 'top';
    const tx = item.x * width;
    const ty = item.y * height;
    const metrics = ctx.measureText(item.text);
    const padX = Math.max(4, Math.round(6 * scaleFactor));
    const padY = Math.max(2, Math.round(3 * scaleFactor));
    const boxW = metrics.width + padX * 2;
    const boxH = fontPx * 1.25 + padY * 2;

    ctx.fillStyle = item.color === '#0f172a' ? 'rgba(248, 250, 252, 0.9)' : 'rgba(6, 17, 33, 0.82)';
    ctx.beginPath();
    ctx.roundRect(tx - padX, ty - padY, boxW, boxH, Math.max(4, 6 * scaleFactor));
    ctx.fill();

    ctx.fillStyle = item.color;
    ctx.fillText(item.text, tx, ty);
    ctx.restore();
  }
}

function pointToSegmentDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function hitTestAnnotation(item: AnnotationItem, x: number, y: number): boolean {
  const threshold = 0.028;

  if (item.kind === 'stroke') {
    const pts = item.points;
    if (pts.length === 1) {
      return Math.hypot(x - pts[0].x, y - pts[0].y) <= threshold;
    }
    for (let i = 1; i < pts.length; i += 1) {
      if (pointToSegmentDistance(x, y, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= threshold) {
        return true;
      }
    }
    return false;
  }

  if (item.kind === 'shape') {
    const minX = Math.min(item.x1, item.x2);
    const maxX = Math.max(item.x1, item.x2);
    const minY = Math.min(item.y1, item.y2);
    const maxY = Math.max(item.y1, item.y2);

    if (item.shape === 'line' || item.shape === 'arrow') {
      return pointToSegmentDistance(x, y, item.x1, item.y1, item.x2, item.y2) <= threshold;
    }
    if (item.shape === 'rect') {
      const onLeft = pointToSegmentDistance(x, y, minX, minY, minX, maxY) <= threshold;
      const onRight = pointToSegmentDistance(x, y, maxX, minY, maxX, maxY) <= threshold;
      const onTop = pointToSegmentDistance(x, y, minX, minY, maxX, minY) <= threshold;
      const onBottom = pointToSegmentDistance(x, y, minX, maxY, maxX, maxY) <= threshold;
      return onLeft || onRight || onTop || onBottom;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const rx = Math.max((maxX - minX) / 2, 0.01);
    const ry = Math.max((maxY - minY) / 2, 0.01);
    const norm = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
    return norm >= 0.55 && norm <= 1.45;
  }

  if (item.kind === 'text') {
    const approxWidth = Math.min(0.45, Math.max(0.08, item.text.length * 0.012));
    const approxHeight = 0.055;
    return (
      x >= item.x - 0.015 &&
      x <= item.x + approxWidth + 0.015 &&
      y >= item.y - 0.015 &&
      y <= item.y + approxHeight + 0.015
    );
  }

  return false;
}

export function ScreenAnnotationOverlay({
  items,
  remotePointers,
  selfId,
  isHost,
  interactive,
  pageNumber,
  compact = false,
  showToolbar = false,
  tool: controlledTool,
  color: controlledColor,
  strokeSize: controlledStrokeSize,
  onToolChange,
  onColorChange,
  onStrokeSizeChange,
  onAddItem,
  onRemoveItem,
  onClearAll,
  onPointerMove,
}: ScreenAnnotationOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [internalTool, setInternalTool] = useState<AnnotationTool>('pen');
  const [internalColor, setInternalColor] = useState<string>('#ef4444');
  const [internalStrokeSize, setInternalStrokeSize] = useState<number>(3.5);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [localLaser, setLocalLaser] = useState<{ x: number; y: number } | null>(null);

  const [textDraft, setTextDraft] = useState<{ x: number; y: number; value: string } | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);

  const drawingRef = useRef<boolean>(false);
  const draftItemRef = useRef<AnnotationItem | null>(null);
  const lastLaserEmitRef = useRef<number>(0);

  const tool = controlledTool ?? internalTool;
  const color = controlledColor ?? internalColor;
  const strokeSize = controlledStrokeSize ?? internalStrokeSize;

  const setTool = useCallback(
    (next: AnnotationTool) => {
      setInternalTool(next);
      onToolChange?.(next);
      setTextDraft(null);
    },
    [onToolChange],
  );

  const setColor = useCallback(
    (next: string) => {
      setInternalColor(next);
      onColorChange?.(next);
    },
    [onColorChange],
  );

  const setStrokeSize = useCallback(
    (next: number) => {
      setInternalStrokeSize(next);
      onStrokeSizeChange?.(next);
    },
    [onStrokeSizeChange],
  );

  // Filter annotations for the active page (or untagged screen-share annotations)
  const visibleItems = useMemo(() => {
    if (typeof pageNumber === 'number') {
      return items.filter((it) => it.page === pageNumber);
    }
    return items.filter((it) => typeof it.page !== 'number');
  }, [items, pageNumber]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      setCanvasSize({ w: Math.max(1, Math.round(rect.width)), h: Math.max(1, Math.round(rect.height)) });
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || canvasSize.w <= 0 || canvasSize.h <= 0) return;

    const docView = canvas.ownerDocument.defaultView ?? window;
    const dpr = Math.min(docView.devicePixelRatio || 1, 2);
    const targetW = Math.round(canvasSize.w * dpr);
    const targetH = Math.round(canvasSize.h * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvasSize.w, canvasSize.h);

    for (const item of visibleItems) {
      renderAnnotationItem(ctx, item, canvasSize.w, canvasSize.h);
    }

    if (draftItemRef.current) {
      renderAnnotationItem(ctx, draftItemRef.current, canvasSize.w, canvasSize.h);
    }
  }, [canvasSize.h, canvasSize.w, visibleItems]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  useEffect(() => {
    if (textDraft) {
      const timer = setTimeout(() => textInputRef.current?.focus(), 20);
      return () => clearTimeout(timer);
    }
  }, [textDraft]);

  useEffect(() => {
    if (!interactive && localLaser) {
      setLocalLaser(null);
      onPointerMove(0.5, 0.5, false, pageNumber);
    }
  }, [interactive, localLaser, onPointerMove, pageNumber]);

  const getNormalizedCoords = useCallback((clientX: number, clientY: number): WhiteboardPoint | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1),
      y: Math.min(Math.max((clientY - rect.top) / rect.height, 0), 1),
    };
  }, []);

  const eraseAtPoint = useCallback(
    (pt: WhiteboardPoint) => {
      for (let i = visibleItems.length - 1; i >= 0; i -= 1) {
        const candidate = visibleItems[i];
        if (!isHost && candidate.authorId !== selfId) continue;
        if (hitTestAnnotation(candidate, pt.x, pt.y)) {
          onRemoveItem(candidate.id);
          return;
        }
      }
    },
    [isHost, onRemoveItem, selfId, visibleItems],
  );

  const emitLaser = useCallback(
    (x: number, y: number, active: boolean) => {
      const now = Date.now();
      if (!active || now - lastLaserEmitRef.current >= 32) {
        lastLaserEmitRef.current = now;
        onPointerMove(x, y, active, pageNumber);
      }
    },
    [onPointerMove, pageNumber],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const pt = getNormalizedCoords(e.clientX, e.clientY);
    if (!pt) return;

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);

    if (tool === 'pointer') {
      drawingRef.current = true;
      setLocalLaser(pt);
      emitLaser(pt.x, pt.y, true);
      return;
    }

    if (tool === 'text') {
      setTextDraft({ x: pt.x, y: pt.y, value: '' });
      return;
    }

    if (tool === 'eraser') {
      drawingRef.current = true;
      eraseAtPoint(pt);
      return;
    }

    drawingRef.current = true;

    if (tool === 'pen' || tool === 'highlighter') {
      const isHighlighter = tool === 'highlighter';
      const stroke: AnnotationStroke = {
        id: crypto.randomUUID(),
        kind: 'stroke',
        authorId: selfId,
        color: isHighlighter && color === '#0f172a' ? '#facc15' : color,
        size: isHighlighter ? Math.max(14, strokeSize * 4.5) : strokeSize,
        opacity: isHighlighter ? 0.36 : 1,
        ...(typeof pageNumber === 'number' ? { page: pageNumber } : {}),
        points: [pt],
      };
      draftItemRef.current = stroke;
      redraw();
      return;
    }

    if (SHAPE_TOOLS.has(tool)) {
      const shape: AnnotationShape = {
        id: crypto.randomUUID(),
        kind: 'shape',
        shape: tool as AnnotationShapeKind,
        authorId: selfId,
        color,
        size: strokeSize,
        ...(typeof pageNumber === 'number' ? { page: pageNumber } : {}),
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
      };
      draftItemRef.current = shape;
      redraw();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive) return;
    const pt = getNormalizedCoords(e.clientX, e.clientY);
    if (!pt) return;

    if (tool === 'pointer') {
      if (drawingRef.current || e.buttons === 1) {
        setLocalLaser(pt);
        emitLaser(pt.x, pt.y, true);
      }
      return;
    }

    if (!drawingRef.current) return;

    if (tool === 'eraser') {
      eraseAtPoint(pt);
      return;
    }

    const draft = draftItemRef.current;
    if (!draft) return;

    if (draft.kind === 'stroke') {
      const last = draft.points[draft.points.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.002) {
        draft.points.push(pt);
        redraw();
      }
    } else if (draft.kind === 'shape') {
      draft.x2 = pt.x;
      draft.y2 = pt.y;
      redraw();
    }
  };

  const finishDrawing = () => {
    if (tool === 'pointer') {
      drawingRef.current = false;
      setLocalLaser(null);
      emitLaser(0.5, 0.5, false);
      return;
    }

    if (!drawingRef.current) return;
    drawingRef.current = false;

    const draft = draftItemRef.current;
    draftItemRef.current = null;

    if (!draft) return;

    if (draft.kind === 'shape') {
      const dist = Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1);
      if (dist < 0.006) {
        redraw();
        return;
      }
    }

    onAddItem(draft);
    redraw();
  };

  const commitTextDraft = () => {
    if (!textDraft) return;
    const trimmed = textDraft.value.trim();
    if (trimmed) {
      const textItem: AnnotationText = {
        id: crypto.randomUUID(),
        kind: 'text',
        authorId: selfId,
        color,
        fontSize: compact ? 18 : 22,
        ...(typeof pageNumber === 'number' ? { page: pageNumber } : {}),
        x: textDraft.x,
        y: textDraft.y,
        text: trimmed.slice(0, 240),
      };
      onAddItem(textItem);
    }
    setTextDraft(null);
  };

  const lastUndoableItem = useMemo(() => {
    for (let i = visibleItems.length - 1; i >= 0; i -= 1) {
      if (isHost || visibleItems[i].authorId === selfId) {
        return visibleItems[i];
      }
    }
    return null;
  }, [isHost, selfId, visibleItems]);

  const activeRemotePointers = useMemo(() => {
    const now = Date.now();
    return Object.values(remotePointers).filter(
      (p) => p.active && p.authorId !== selfId && now - p.updatedAt < 5000,
    );
  }, [remotePointers, selfId]);

  const cursorClass = !interactive
    ? 'pointer-events-none'
    : tool === 'text'
      ? 'cursor-text'
      : 'cursor-crosshair';

  return (
    <div ref={containerRef} className="absolute inset-0 z-10 pointer-events-none select-none overflow-hidden">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrawing}
        onPointerCancel={finishDrawing}
        className={`w-full h-full block touch-none ${interactive ? 'pointer-events-auto' : 'pointer-events-none'} ${cursorClass}`}
      />

      {/* Local laser pointer */}
      {localLaser && (
        <div
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-20"
          style={{ left: `${localLaser.x * 100}%`, top: `${localLaser.y * 100}%` }}
        >
          <div className="w-4 h-4 rounded-full bg-rose-500 border-2 border-white shadow-[0_0_14px_rgba(244,63,94,0.95)]" />
        </div>
      )}

      {/* Remote laser pointers */}
      {activeRemotePointers.map((ptr) => (
        <div
          key={ptr.authorId}
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-20 transition-all duration-75"
          style={{ left: `${ptr.x * 100}%`, top: `${ptr.y * 100}%` }}
        >
          <div className="flex items-center gap-1.5">
            <div className="w-4 h-4 rounded-full bg-rose-500 border-2 border-white shadow-[0_0_14px_rgba(244,63,94,0.95)] shrink-0" />
            <span className="px-1.5 py-0.5 rounded bg-[#061121]/90 border border-[#e7c77f]/50 text-[10px] font-semibold text-[#f8fafc] whitespace-nowrap">
              {ptr.authorName}
            </span>
          </div>
        </div>
      ))}

      {/* Inline text editor */}
      {interactive && textDraft && (
        <div
          className="pointer-events-auto absolute z-30"
          style={{
            left: `${Math.min(textDraft.x * 100, 72)}%`,
            top: `${Math.min(textDraft.y * 100, 82)}%`,
          }}
        >
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              commitTextDraft();
            }}
            className="flex items-center gap-1 rounded-lg bg-[#061121]/95 border border-[#e7c77f] p-1 shadow-xl"
          >
            <input
              ref={textInputRef}
              type="text"
              value={textDraft.value}
              onChange={(ev) =>
                setTextDraft((prev) => (prev ? { ...prev, value: ev.target.value } : null))
              }
              onKeyDown={(ev) => {
                if (ev.key === 'Escape') setTextDraft(null);
              }}
              placeholder="Escribe aquí..."
              maxLength={240}
              className="w-40 sm:w-52 bg-transparent px-2 py-1 text-xs font-medium text-[#f8fafc] placeholder:text-[#9db2cb] focus:outline-none"
            />
            <button
              type="submit"
              className="px-2 py-1 rounded bg-[#e7c77f] text-[#061121] text-[11px] font-semibold hover:bg-[#f1d89b] cursor-pointer"
            >
              OK
            </button>
          </form>
        </div>
      )}

      {/* Optional built-in draggable toolbar */}
      {interactive && showToolbar && (
        <div className="pointer-events-auto">
          <AnnotationToolbar
            tool={tool}
            color={color}
            strokeSize={strokeSize}
            canUndo={Boolean(lastUndoableItem)}
            canClear={visibleItems.length > 0}
            onSelectTool={setTool}
            onSelectColor={setColor}
            onSelectStrokeSize={setStrokeSize}
            onUndo={() => lastUndoableItem && onRemoveItem(lastUndoableItem.id)}
            onClear={onClearAll}
            draggable
            compact={compact}
          />
        </div>
      )}
    </div>
  );
}
