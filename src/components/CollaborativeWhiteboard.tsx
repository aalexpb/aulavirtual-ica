import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import {
  Eraser,
  Moon,
  Pen,
  Sun,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import type { WhiteboardItem, WhiteboardPoint, WhiteboardStroke } from '../types/classroom';

interface CollaborativeWhiteboardProps {
  items: WhiteboardItem[];
  selfId: string;
  isHost: boolean;
  onAddItem: (item: WhiteboardItem) => void;
  onUndoItem: (itemId: string) => void;
  onClearBoard: () => void;
  onCloseBoard: () => void;
}

type ToolMode = 'pen' | 'text' | 'eraser';

const BOARD_COLORS = [
  { label: 'Marfil', value: '#f8fafc' },
  { label: 'Dorado ICA', value: '#e7c77f' },
  { label: 'Celeste', value: '#60a5fa' },
  { label: 'Coral', value: '#f87171' },
  { label: 'Verde salvia', value: '#4ade80' },
  { label: 'Tinta oscura', value: '#0f172a' },
] as const;

const STROKE_SIZES = [
  { label: 'Fino', value: 2.5 },
  { label: 'Medio', value: 5 },
  { label: 'Grueso', value: 9 },
] as const;

export function CollaborativeWhiteboard({
  items,
  selfId,
  isHost,
  onAddItem,
  onUndoItem,
  onClearBoard,
  onCloseBoard,
}: CollaborativeWhiteboardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activePointsRef = useRef<WhiteboardPoint[]>([]);
  const isDrawingRef = useRef(false);

  const [tool, setTool] = useState<ToolMode>('pen');
  const [color, setColor] = useState<string>('#e7c77f');
  const [strokeSize, setStrokeSize] = useState<number>(5);
  const [lightSurface, setLightSurface] = useState<boolean>(false);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 540,
  });

  // Inline quick text editor state
  const [textDraft, setTextDraft] = useState<{
    x: number;
    y: number;
    px: number;
    py: number;
    value: string;
  } | null>(null);

  const boardBg = lightSurface ? '#f8fafc' : '#09172b';

  // Resize observer so canvas stays razor-sharp at devicePixelRatio
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setCanvasSize({
          width: Math.floor(rect.width),
          height: Math.floor(rect.height),
        });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const drawStroke = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      stroke: Pick<WhiteboardStroke, 'color' | 'size' | 'isEraser' | 'points'>,
      width: number,
      height: number,
    ) => {
      if (stroke.points.length === 0) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = stroke.isEraser ? boardBg : stroke.color;
      ctx.lineWidth = stroke.isEraser ? stroke.size * 3.4 : stroke.size;

      ctx.beginPath();
      const first = stroke.points[0];
      ctx.moveTo(first.x * width, first.y * height);

      if (stroke.points.length === 1) {
        ctx.lineTo(first.x * width + 0.5, first.y * height + 0.5);
      } else {
        for (let i = 1; i < stroke.points.length; i += 1) {
          const prev = stroke.points[i - 1];
          const curr = stroke.points[i];
          const midX = ((prev.x + curr.x) / 2) * width;
          const midY = ((prev.y + curr.y) / 2) * height;
          ctx.quadraticCurveTo(prev.x * width, prev.y * height, midX, midY);
        }
        const last = stroke.points[stroke.points.length - 1];
        ctx.lineTo(last.x * width, last.y * height);
      }
      ctx.stroke();
      ctx.restore();
    },
    [boardBg],
  );

  const redrawBoard = useCallback(
    (livePoints?: WhiteboardPoint[]) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const { width, height } = canvasSize;
      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = boardBg;
      ctx.fillRect(0, 0, width, height);

      // Subtle academic dot grid
      ctx.fillStyle = lightSurface ? 'rgba(15, 23, 42, 0.08)' : 'rgba(180, 197, 220, 0.09)';
      const step = 28;
      for (let gx = step; gx < width; gx += step) {
        for (let gy = step; gy < height; gy += step) {
          ctx.fillRect(gx, gy, 1.5, 1.5);
        }
      }

      for (const item of items) {
        if (item.kind === 'stroke') {
          drawStroke(ctx, item, width, height);
        } else if (item.kind === 'text') {
          ctx.save();
          ctx.fillStyle = item.color;
          ctx.font = `600 ${item.fontSize}px "Plus Jakarta Sans", sans-serif`;
          ctx.textBaseline = 'top';
          ctx.fillText(item.text, item.x * width, item.y * height);
          ctx.restore();
        }
      }

      if (livePoints && livePoints.length > 0) {
        drawStroke(
          ctx,
          {
            color,
            size: strokeSize,
            isEraser: tool === 'eraser',
            points: livePoints,
          },
          width,
          height,
        );
      }
    },
    [boardBg, canvasSize, color, drawStroke, items, lightSurface, strokeSize, tool],
  );

  useEffect(() => {
    redrawBoard();
  }, [redrawBoard]);

  function getNormalizedPointer(event: PointerEvent<HTMLCanvasElement>): {
    nx: number;
    ny: number;
    px: number;
    py: number;
  } {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const px = Math.min(Math.max(event.clientX - rect.left, 0), rect.width);
    const py = Math.min(Math.max(event.clientY - rect.top, 0), rect.height);
    return {
      nx: rect.width > 0 ? px / rect.width : 0,
      ny: rect.height > 0 ? py / rect.height : 0,
      px,
      py,
    };
  }

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (tool === 'text') {
      const { nx, ny, px, py } = getNormalizedPointer(event);
      setTextDraft({
        x: nx,
        y: ny,
        px: Math.min(px, Math.max(16, canvasSize.width - 220)),
        py: Math.min(py, Math.max(16, canvasSize.height - 56)),
        value: '',
      });
      return;
    }

    event.currentTarget.setPointerCapture(event.pointerId);
    const { nx, ny } = getNormalizedPointer(event);
    isDrawingRef.current = true;
    activePointsRef.current = [{ x: nx, y: ny }];
    redrawBoard(activePointsRef.current);
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (!isDrawingRef.current) return;
    const { nx, ny } = getNormalizedPointer(event);
    const pts = activePointsRef.current;
    const prev = pts[pts.length - 1];
    if (prev && Math.hypot(nx - prev.x, ny - prev.y) < 0.0025) {
      return;
    }
    if (pts.length < 1100) {
      pts.push({ x: nx, y: ny });
      redrawBoard(pts);
    }
  }

  function finalizeStroke() {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    const pts = activePointsRef.current;
    activePointsRef.current = [];

    if (pts.length === 0) return;

    const stroke: WhiteboardStroke = {
      id: crypto.randomUUID(),
      kind: 'stroke',
      authorId: selfId,
      color,
      size: strokeSize,
      isEraser: tool === 'eraser',
      points: pts,
    };
    onAddItem(stroke);
  }

  function handleCommitText() {
    if (!textDraft) return;
    const clean = textDraft.value.trim();
    if (clean) {
      onAddItem({
        id: crypto.randomUUID(),
        kind: 'text',
        authorId: selfId,
        color,
        fontSize: strokeSize <= 3 ? 18 : strokeSize <= 6 ? 22 : 28,
        x: textDraft.x,
        y: textDraft.y,
        text: clean.slice(0, 240),
      });
    }
    setTextDraft(null);
  }

  function handleUndo() {
    for (let i = items.length - 1; i >= 0; i -= 1) {
      if (isHost || items[i].authorId === selfId) {
        onUndoItem(items[i].id);
        return;
      }
    }
  }

  const canUndo = items.some((item) => isHost || item.authorId === selfId);

  return (
    <div className="flex flex-col w-full h-full rounded-xl overflow-hidden bg-[#0a1a30] border border-[#172d4a]">
      {/* Whiteboard toolbar */}
      <div className="px-3 sm:px-4 py-2.5 border-b border-[#172d4a] bg-[#0a1a30] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Tools */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#061121] border border-[#172d4a]">
            <button
              type="button"
              onClick={() => {
                setTool('pen');
                setTextDraft(null);
              }}
              className={`h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                tool === 'pen'
                  ? 'bg-[#e7c77f] text-[#061121]'
                  : 'text-[#b4c5dc] hover:text-[#f8fafc]'
              }`}
            >
              <Pen className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Lápiz</span>
            </button>
            <button
              type="button"
              onClick={() => setTool('text')}
              className={`h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                tool === 'text'
                  ? 'bg-[#e7c77f] text-[#061121]'
                  : 'text-[#b4c5dc] hover:text-[#f8fafc]'
              }`}
            >
              <Type className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Texto</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTool('eraser');
                setTextDraft(null);
              }}
              className={`h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                tool === 'eraser'
                  ? 'bg-[#e7c77f] text-[#061121]'
                  : 'text-[#b4c5dc] hover:text-[#f8fafc]'
              }`}
            >
              <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Borrador</span>
            </button>
          </div>

          {/* Colors */}
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#061121] border border-[#172d4a]">
            {BOARD_COLORS.map((swatch) => (
              <button
                key={swatch.value}
                type="button"
                title={swatch.label}
                aria-label={`Color ${swatch.label}`}
                onClick={() => {
                  setColor(swatch.value);
                  if (tool === 'eraser') setTool('pen');
                }}
                className={`w-5 h-5 rounded-full border transition-transform cursor-pointer ${
                  color === swatch.value && tool !== 'eraser'
                    ? 'scale-115 border-[#e7c77f] ring-2 ring-[#e7c77f]/40'
                    : 'border-[#1c3556]'
                }`}
                style={{ backgroundColor: swatch.value }}
              />
            ))}
          </div>

          {/* Stroke size */}
          <div className="hidden md:flex items-center gap-1 p-1 rounded-lg bg-[#061121] border border-[#172d4a]">
            {STROKE_SIZES.map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => setStrokeSize(s.value)}
                className={`h-7 px-2 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  strokeSize === s.value
                    ? 'bg-[#0d1f38] text-[#e7c77f]'
                    : 'text-[#9db2cb] hover:text-[#f8fafc]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* Board actions */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const nextLight = !lightSurface;
              setLightSurface(nextLight);
              if (nextLight && color === '#f8fafc') setColor('#0f172a');
              if (!nextLight && color === '#0f172a') setColor('#f8fafc');
            }}
            title={lightSurface ? 'Cambiar a pizarra oscura' : 'Cambiar a pizarra clara'}
            aria-label={lightSurface ? 'Cambiar a pizarra oscura' : 'Cambiar a pizarra clara'}
            className="h-8 w-8 rounded-lg bg-[#061121] hover:bg-[#0d1f38] border border-[#172d4a] text-[#b4c5dc] hover:text-[#f8fafc] flex items-center justify-center transition-colors cursor-pointer"
          >
            {lightSurface ? (
              <Moon className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Sun className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={handleUndo}
            disabled={!canUndo}
            title="Deshacer último trazo"
            aria-label="Deshacer"
            className="h-8 px-2.5 rounded-lg bg-[#061121] hover:bg-[#0d1f38] disabled:opacity-40 border border-[#172d4a] text-xs text-[#b4c5dc] hover:text-[#f8fafc] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Deshacer</span>
          </button>

          <button
            type="button"
            onClick={onClearBoard}
            title="Limpiar pizarra para todos"
            aria-label="Limpiar pizarra"
            className="h-8 px-2.5 rounded-lg bg-[#061121] hover:bg-rose-950/60 border border-[#172d4a] hover:border-rose-800/70 text-xs text-[#b4c5dc] hover:text-rose-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Limpiar</span>
          </button>

          <button
            type="button"
            onClick={onCloseBoard}
            title="Cerrar pizarra"
            aria-label="Cerrar pizarra"
            className="h-8 w-8 rounded-lg bg-[#061121] hover:bg-[#0d1f38] border border-[#172d4a] text-[#b4c5dc] hover:text-[#f8fafc] flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Canvas stage */}
      <div ref={containerRef} className="relative flex-1 min-h-[260px] touch-none select-none">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finalizeStroke}
          onPointerCancel={finalizeStroke}
          className={`w-full h-full block ${
            tool === 'text' ? 'cursor-text' : 'cursor-crosshair'
          }`}
        />

        {textDraft && (
          <div
            className="absolute z-10 flex items-center gap-1.5 bg-[#061121]/95 border border-[#e7c77f] rounded-lg p-1.5 shadow-lg"
            style={{ left: textDraft.px, top: textDraft.py }}
          >
            <input
              type="text"
              autoFocus
              value={textDraft.value}
              onChange={(e) => setTextDraft({ ...textDraft, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCommitText();
                } else if (e.key === 'Escape') {
                  setTextDraft(null);
                }
              }}
              placeholder="Escribe y pulsa Enter..."
              className="w-48 bg-transparent text-sm text-[#f8fafc] placeholder:text-[#9db2cb]/60 focus:outline-none px-1.5"
            />
            <button
              type="button"
              onClick={handleCommitText}
              className="px-2 py-1 rounded bg-[#e7c77f] text-[#061121] text-xs font-semibold cursor-pointer"
            >
              OK
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
