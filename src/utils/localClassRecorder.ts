import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type {
  AnnotationItem,
  LaserPointerState,
  ParticipantInfo,
  WhiteboardItem,
} from '../types/classroom';
import { getInitials } from './classroomHelpers';

const RECORD_WIDTH = 1280;
const RECORD_HEIGHT = 720;
const RECORD_FPS = 30;
const VIDEO_BITRATE = 2_400_000;
const AUDIO_BITRATE = 128_000;

export const DEFAULT_APP_RECORDINGS_FOLDER = 'Aula Virtual ICA';
export const DEFAULT_SUB_RECORDINGS_FOLDER = 'Grabaciones';
export const DEFAULT_RECORDINGS_DISPLAY_PATH = `Vídeos/${DEFAULT_APP_RECORDINGS_FOLDER}/${DEFAULT_SUB_RECORDINGS_FOLDER}`;

const IDB_NAME = 'ica-recordings-db';
const IDB_STORE = 'handles';
const IDB_KEY = 'videosBaseHandle';

export interface DirectoryHandleLike {
  readonly name: string;
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  getDirectoryHandle: (
    name: string,
    options?: { create?: boolean },
  ) => Promise<DirectoryHandleLike>;
  getFileHandle: (
    name: string,
    options?: { create?: boolean },
  ) => Promise<{
    createWritable: () => Promise<{
      write: (data: Blob | Uint8Array | string) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
}

export type RecordingsAccessStatus =
  | { state: 'unsupported'; reason: string }
  | { state: 'needs-first-setup' }
  | { state: 'needs-reauth'; savedHandle: DirectoryHandleLike; displayPath: string }
  | { state: 'ready'; baseHandle: DirectoryHandleLike; recordingsDir: DirectoryHandleLike; displayPath: string };

export interface RecorderSnapshot {
  courseName: string;
  roomCode: string;
  hostName: string;
  selfId: string;
  participants: ParticipantInfo[];
  localCameraStream: MediaStream | null;
  activeScreenStream: MediaStream | null;
  remoteCameraStreams: Record<string, MediaStream>;
  remoteAudioTracks: MediaStreamTrack[];
  screenAudioTrack: MediaStreamTrack | null;
  sharedAudioEnabled: boolean;
  annotations: AnnotationItem[];
  remotePointers: Record<string, LaserPointerState>;
  whiteboardOpen: boolean;
  whiteboardItems: WhiteboardItem[];
}

export interface RecordingResult {
  folderName: string;
  fullDisplayPath: string;
  videoBytes: number;
  audioBytes: number;
  durationSeconds: number;
  encoderEngine: 'webcodecs-mp4-muxer' | 'mediarecorder-mp4';
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatLocalTimestamp(date: Date): string {
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ` +
    `${pad2(date.getHours())}.${pad2(date.getMinutes())}.${pad2(date.getSeconds())}`
  );
}

/**
 * Formats the Zoom-style local class folder name:
 * `AAAA-MM-DD HH.MM.SS Nombre de la clase`
 */
export function formatZoomFolderName(startedAt: Date, className: string): string {
  const sanitizedName = className
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
    .slice(0, 80);

  return `${formatLocalTimestamp(startedAt)} ${sanitizedName || 'Clase ICA'}`;
}

export function isDirectoryPickerSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { showDirectoryPicker?: unknown };
  return typeof w.showDirectoryPicker === 'function';
}

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getSavedBaseHandle(): Promise<DirectoryHandleLike | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openHandleDb();
    return await new Promise<DirectoryHandleLike | null>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve((req.result as DirectoryHandleLike | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function saveBaseHandle(handle: DirectoryHandleLike): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(handle, IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IndexedDB persistence errors
  }
}

export async function clearSavedBaseHandle(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Resolves the default `Aula Virtual ICA/Grabaciones` directory inside the authorized
 * base folder (typically `Vídeos`), without duplicating folder segments if the teacher
 * selected `Aula Virtual ICA` or `Grabaciones` directly.
 */
export async function resolveDefaultRecordingsDir(
  baseHandle: DirectoryHandleLike,
): Promise<{ recordingsDir: DirectoryHandleLike; displayPath: string }> {
  const lowerName = baseHandle.name.trim().toLowerCase();

  if (lowerName === DEFAULT_SUB_RECORDINGS_FOLDER.toLowerCase()) {
    return {
      recordingsDir: baseHandle,
      displayPath: `${DEFAULT_APP_RECORDINGS_FOLDER}/${DEFAULT_SUB_RECORDINGS_FOLDER}`,
    };
  }

  if (lowerName === DEFAULT_APP_RECORDINGS_FOLDER.toLowerCase()) {
    const subDir = await baseHandle.getDirectoryHandle(DEFAULT_SUB_RECORDINGS_FOLDER, {
      create: true,
    });
    return {
      recordingsDir: subDir,
      displayPath: `${DEFAULT_APP_RECORDINGS_FOLDER}/${DEFAULT_SUB_RECORDINGS_FOLDER}`,
    };
  }

  const appDir = await baseHandle.getDirectoryHandle(DEFAULT_APP_RECORDINGS_FOLDER, {
    create: true,
  });
  const recordingsDir = await appDir.getDirectoryHandle(DEFAULT_SUB_RECORDINGS_FOLDER, {
    create: true,
  });

  return {
    recordingsDir,
    displayPath: `${baseHandle.name}/${DEFAULT_APP_RECORDINGS_FOLDER}/${DEFAULT_SUB_RECORDINGS_FOLDER}`,
  };
}

function buildDisplayPathForBase(baseHandle: DirectoryHandleLike): string {
  const lowerName = baseHandle.name.trim().toLowerCase();
  if (
    lowerName === DEFAULT_SUB_RECORDINGS_FOLDER.toLowerCase() ||
    lowerName === DEFAULT_APP_RECORDINGS_FOLDER.toLowerCase()
  ) {
    return `${DEFAULT_APP_RECORDINGS_FOLDER}/${DEFAULT_SUB_RECORDINGS_FOLDER}`;
  }
  return `${baseHandle.name}/${DEFAULT_APP_RECORDINGS_FOLDER}/${DEFAULT_SUB_RECORDINGS_FOLDER}`;
}

/**
 * Checks whether the teacher already has persisted write permission to
 * `Vídeos/Aula Virtual ICA/Grabaciones` WITHOUT opening any picker.
 */
export async function inspectRecordingsAccess(): Promise<RecordingsAccessStatus> {
  if (!isDirectoryPickerSupported()) {
    return {
      state: 'unsupported',
      reason:
        'Tu navegador no permite guardar grabaciones directamente en la carpeta Vídeos/Aula Virtual ICA/Grabaciones. Abre Aula Virtual ICA en una ventana directa de Google Chrome o Microsoft Edge.',
    };
  }

  const savedHandle = await getSavedBaseHandle();
  if (!savedHandle) {
    return { state: 'needs-first-setup' };
  }

  try {
    if (typeof savedHandle.queryPermission === 'function') {
      const perm = await savedHandle.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted') {
        return {
          state: 'needs-reauth',
          savedHandle,
          displayPath: buildDisplayPathForBase(savedHandle),
        };
      }
    }

    const { recordingsDir, displayPath } = await resolveDefaultRecordingsDir(savedHandle);
    return {
      state: 'ready',
      baseHandle: savedHandle,
      recordingsDir,
      displayPath,
    };
  } catch {
    return {
      state: 'needs-reauth',
      savedHandle,
      displayPath: buildDisplayPathForBase(savedHandle),
    };
  }
}

/**
 * First-time setup: opens the OS folder authorization dialog directly inside
 * the teacher's `Vídeos` folder, creates `Aula Virtual ICA/Grabaciones`, and
 * persists the handle in IndexedDB so future sessions never ask for a location again.
 */
export async function authorizeInitialVideosDirectory(): Promise<{
  status: 'authorized' | 'cancelled' | 'blocked';
  baseHandle?: DirectoryHandleLike;
  recordingsDir?: DirectoryHandleLike;
  displayPath?: string;
  message?: string;
}> {
  if (!isDirectoryPickerSupported()) {
    return {
      status: 'blocked',
      message:
        'Tu navegador no admite el acceso directo a carpetas locales. Usa Google Chrome o Microsoft Edge en una pestaña directa.',
    };
  }

  try {
    const picker = (
      window as unknown as {
        showDirectoryPicker: (options?: {
          id?: string;
          mode?: 'read' | 'readwrite';
          startIn?: string;
        }) => Promise<DirectoryHandleLike>;
      }
    ).showDirectoryPicker;

    const baseHandle = await picker({
      id: 'ica-videos-recordings',
      mode: 'readwrite',
      startIn: 'videos',
    });

    const { recordingsDir, displayPath } = await resolveDefaultRecordingsDir(baseHandle);
    await saveBaseHandle(baseHandle);

    return {
      status: 'authorized',
      baseHandle,
      recordingsDir,
      displayPath,
    };
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'AbortError') {
      return {
        status: 'cancelled',
        message: 'Autorización cancelada. La grabación no se inició.',
      };
    }
    if (name === 'SecurityError') {
      return {
        status: 'blocked',
        message:
          'El navegador bloqueó el acceso a la carpeta local en esta vista incrustada. Abre Aula Virtual ICA en una pestaña propia de Chrome o Edge para autorizar Vídeos/Aula Virtual ICA/Grabaciones.',
      };
    }
    return {
      status: 'blocked',
      message:
        'No se pudo autorizar el acceso a Vídeos/Aula Virtual ICA/Grabaciones. La grabación no se inició.',
    };
  }
}

/**
 * Re-authorizes an ALREADY saved folder handle when the browser did not retain
 * permission across sessions — WITHOUT asking the teacher to pick a location again.
 */
export async function reauthorizeSavedRecordingsDirectory(
  savedHandle: DirectoryHandleLike,
): Promise<{
  status: 'authorized' | 'cancelled' | 'missing-folder';
  recordingsDir?: DirectoryHandleLike;
  displayPath?: string;
  message?: string;
}> {
  try {
    if (typeof savedHandle.requestPermission === 'function') {
      const perm = await savedHandle.requestPermission({ mode: 'readwrite' });
      if (perm !== 'granted') {
        return {
          status: 'cancelled',
          message: 'Permiso no concedido. La grabación no se inició.',
        };
      }
    }

    const { recordingsDir, displayPath } = await resolveDefaultRecordingsDir(savedHandle);
    return {
      status: 'authorized',
      recordingsDir,
      displayPath,
    };
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'AbortError' || name === 'NotAllowedError') {
      return {
        status: 'cancelled',
        message: 'Autorización cancelada. La grabación no se inició.',
      };
    }
    // Saved folder was deleted/moved on disk -> clear stale handle so setup can restore it
    await clearSavedBaseHandle();
    return {
      status: 'missing-folder',
      message:
        'La carpeta autorizada anteriormente ya no está disponible. Autoriza nuevamente Vídeos para recrear Aula Virtual ICA/Grabaciones.',
    };
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawCoverVideo(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  mirror: boolean,
) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (vw <= 0 || vh <= 0) return;

  const videoAspect = vw / vh;
  const boxAspect = dw / dh;
  let sx = 0;
  let sy = 0;
  let sw = vw;
  let sh = vh;

  if (videoAspect > boxAspect) {
    sw = vh * boxAspect;
    sx = (vw - sw) / 2;
  } else {
    sh = vw / boxAspect;
    sy = (vh - sh) / 2;
  }

  ctx.save();
  if (mirror) {
    ctx.translate(dx + dw, dy);
    ctx.scale(-1, 1);
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, dw, dh);
  } else {
    ctx.drawImage(video, sx, sy, sw, sh, dx, dy, dw, dh);
  }
  ctx.restore();
}

function drawAnnotationsInRect(
  ctx: CanvasRenderingContext2D,
  annotations: AnnotationItem[],
  remotePointers: Record<string, LaserPointerState>,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
) {
  const scaleFactor = rw / 960;

  for (const item of annotations) {
    if (typeof item.page === 'number') continue;
    ctx.save();
    if (item.kind === 'stroke') {
      if (item.points.length < 2) {
        ctx.restore();
        continue;
      }
      ctx.globalAlpha = item.opacity;
      ctx.strokeStyle = item.color;
      ctx.lineWidth = Math.max(1.5, item.size * scaleFactor);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(rx + item.points[0].x * rw, ry + item.points[0].y * rh);
      for (let i = 1; i < item.points.length; i += 1) {
        ctx.lineTo(rx + item.points[i].x * rw, ry + item.points[i].y * rh);
      }
      ctx.stroke();
    } else if (item.kind === 'shape') {
      const x1 = rx + item.x1 * rw;
      const y1 = ry + item.y1 * rh;
      const x2 = rx + item.x2 * rw;
      const y2 = ry + item.y2 * rh;
      const lw = Math.max(2, item.size * scaleFactor);
      ctx.strokeStyle = item.color;
      ctx.fillStyle = item.color;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (item.shape === 'rect') {
        ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
      } else if (item.shape === 'ellipse') {
        const cx = (x1 + x2) / 2;
        const cy = (y1 + y2) / 2;
        const radX = Math.max(1, Math.abs(x2 - x1) / 2);
        const radY = Math.max(1, Math.abs(y2 - y1) / 2);
        ctx.beginPath();
        ctx.ellipse(cx, cy, radX, radY, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (item.shape === 'line') {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      } else if (item.shape === 'arrow') {
        const headLen = Math.max(12, lw * 4);
        const angle = Math.atan2(y2 - y1, x2 - x1);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(
          x2 - headLen * Math.cos(angle - Math.PI / 6),
          y2 - headLen * Math.sin(angle - Math.PI / 6),
        );
        ctx.lineTo(
          x2 - headLen * Math.cos(angle + Math.PI / 6),
          y2 - headLen * Math.sin(angle + Math.PI / 6),
        );
        ctx.closePath();
        ctx.fill();
      }
    } else if (item.kind === 'text') {
      const fontSize = Math.max(14, Math.round(item.fontSize * scaleFactor));
      ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.textBaseline = 'top';
      const tx = rx + item.x * rw;
      const ty = ry + item.y * rh;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(6, 17, 33, 0.85)';
      ctx.strokeText(item.text, tx, ty);
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, tx, ty);
    }
    ctx.restore();
  }

  for (const ptr of Object.values(remotePointers)) {
    if (!ptr.active) continue;
    const px = rx + ptr.x * rw;
    const py = ry + ptr.y * rh;
    ctx.save();
    ctx.beginPath();
    ctx.arc(px, py, 10, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(239, 68, 68, 0.25)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(px, py, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#ef4444';
    ctx.fill();
    ctx.restore();
  }
}

function drawWhiteboardInRect(
  ctx: CanvasRenderingContext2D,
  items: WhiteboardItem[],
  rx: number,
  ry: number,
  rw: number,
  rh: number,
) {
  ctx.save();
  drawRoundedRect(ctx, rx, ry, rw, rh, 12);
  ctx.fillStyle = '#0b182c';
  ctx.fill();
  ctx.strokeStyle = '#172d4a';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.clip();

  const scaleFactor = rw / 960;

  for (const item of items) {
    ctx.save();
    if (item.kind === 'stroke') {
      if (item.points.length < 2) {
        ctx.restore();
        continue;
      }
      ctx.strokeStyle = item.isEraser ? '#0b182c' : item.color;
      ctx.lineWidth = Math.max(2, item.size * scaleFactor);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(rx + item.points[0].x * rw, ry + item.points[0].y * rh);
      for (let i = 1; i < item.points.length; i += 1) {
        ctx.lineTo(rx + item.points[i].x * rw, ry + item.points[i].y * rh);
      }
      ctx.stroke();
    } else if (item.kind === 'text') {
      const fontSize = Math.max(14, Math.round(item.fontSize * scaleFactor));
      ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, rx + item.x * rw, ry + item.y * rh);
    }
    ctx.restore();
  }

  ctx.restore();
}

async function detectWebCodecsSupport(sampleRate: number): Promise<{
  supported: boolean;
  videoCodec: string;
}> {
  if (
    typeof VideoEncoder === 'undefined' ||
    typeof AudioEncoder === 'undefined' ||
    typeof VideoFrame === 'undefined' ||
    typeof AudioData === 'undefined'
  ) {
    return { supported: false, videoCodec: '' };
  }

  const candidateVideoCodecs = ['avc1.42001f', 'avc1.4d0028', 'avc1.640028', 'avc1.42E01E'];
  let chosenVideoCodec = '';

  for (const codec of candidateVideoCodecs) {
    try {
      const res = await VideoEncoder.isConfigSupported({
        codec,
        width: RECORD_WIDTH,
        height: RECORD_HEIGHT,
        bitrate: VIDEO_BITRATE,
        framerate: RECORD_FPS,
      });
      if (res.supported) {
        chosenVideoCodec = codec;
        break;
      }
    } catch {
      // Try next H.264 profile
    }
  }

  if (!chosenVideoCodec) {
    return { supported: false, videoCodec: '' };
  }

  try {
    const audioRes = await AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2',
      numberOfChannels: 2,
      sampleRate,
      bitrate: AUDIO_BITRATE,
    });
    if (!audioRes.supported) {
      return { supported: false, videoCodec: '' };
    }
  } catch {
    return { supported: false, videoCodec: '' };
  }

  return { supported: true, videoCodec: chosenVideoCodec };
}

function detectNativeMp4MediaRecorderSupport(): {
  supported: boolean;
  videoMime: string;
  audioMime: string;
} {
  if (typeof MediaRecorder === 'undefined') {
    return { supported: false, videoMime: '', audioMime: '' };
  }
  const videoCandidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
  ];
  const audioCandidates = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4'];

  const videoMime = videoCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
  const audioMime = audioCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';

  return {
    supported: Boolean(videoMime && audioMime),
    videoMime,
    audioMime,
  };
}

export class LocalClassRecorder {
  private getSnapshot: () => RecorderSnapshot;
  private running = false;
  private startedAt: Date | null = null;
  private startPerfMs = 0;
  private folderName = '';
  private courseName = '';
  private roomCode = '';
  private hostName = '';
  private encoderEngine: 'webcodecs-mp4-muxer' | 'mediarecorder-mp4' = 'webcodecs-mp4-muxer';
  private chosenVideoCodec = 'avc1.42001f';
  private sampleRate = 48000;

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private videoElements = new Map<string, { video: HTMLVideoElement; trackId: string }>();
  private seenParticipants = new Map<string, { name: string; role: string }>();

  // Audio mixing graph
  private audioCtx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private silentOsc: OscillatorNode | null = null;
  private connectedAudio = new Map<
    string,
    { track: MediaStreamTrack; source: MediaStreamAudioSourceNode; gain: GainNode }
  >();
  private audioSyncTimer: number | null = null;
  private frameTimer: number | null = null;

  // WebCodecs + mp4-muxer path
  private videoMuxer: Muxer<ArrayBufferTarget> | null = null;
  private audioMuxer: Muxer<ArrayBufferTarget> | null = null;
  private videoEncoder: VideoEncoder | null = null;
  private audioEncoder: AudioEncoder | null = null;
  private scriptProcessor: ScriptProcessorNode | null = null;
  private silentOutputGain: GainNode | null = null;
  private frameCount = 0;
  private audioFramesSent = 0;

  // Native MP4 MediaRecorder fallback path
  private videoMediaRecorder: MediaRecorder | null = null;
  private audioMediaRecorder: MediaRecorder | null = null;
  private videoChunks: Blob[] = [];
  private audioChunks: Blob[] = [];
  private mediaAudioDest: MediaStreamAudioDestinationNode | null = null;
  private canvasStream: MediaStream | null = null;

  constructor(getSnapshot: () => RecorderSnapshot) {
    this.getSnapshot = getSnapshot;
  }

  public isActive(): boolean {
    return this.running;
  }

  public getFolderName(): string {
    return this.folderName;
  }

  public async start(): Promise<{ folderName: string }> {
    if (this.running) {
      return { folderName: this.folderName };
    }

    const initial = this.getSnapshot();
    this.startedAt = new Date();
    this.startPerfMs = performance.now();
    this.courseName = initial.courseName;
    this.roomCode = initial.roomCode;
    this.hostName = initial.hostName;
    this.folderName = formatZoomFolderName(this.startedAt, initial.courseName);
    this.seenParticipants.clear();
    this.trackParticipants(initial.participants);

    // Prepare offscreen 1280x720 compositor canvas
    const canvas = document.createElement('canvas');
    canvas.width = RECORD_WIDTH;
    canvas.height = RECORD_HEIGHT;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('No se pudo inicializar el lienzo de grabación.');
    }
    this.canvas = canvas;
    this.ctx = ctx;

    // Initialize Web Audio mixer (mic + shared system audio + all connected students)
    const audioCtx = new AudioContext({ sampleRate: 48000 });
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume().catch(() => {});
    }
    this.audioCtx = audioCtx;
    this.sampleRate = audioCtx.sampleRate;

    const masterGain = audioCtx.createGain();
    masterGain.gain.value = 1;
    this.masterGain = masterGain;

    // Silent keep-alive oscillator ensures continuous PCM samples even if everyone is muted
    const silentOsc = audioCtx.createOscillator();
    const oscGain = audioCtx.createGain();
    oscGain.gain.value = 0;
    silentOsc.connect(oscGain);
    oscGain.connect(masterGain);
    silentOsc.start();
    this.silentOsc = silentOsc;

    this.reconcileAudioTracks();

    // Detect real MP4/M4A encoding engine (WebCodecs + mp4-muxer primary, native MP4 MediaRecorder fallback)
    const webCodecs = await detectWebCodecsSupport(this.sampleRate);
    if (webCodecs.supported) {
      this.encoderEngine = 'webcodecs-mp4-muxer';
      this.chosenVideoCodec = webCodecs.videoCodec;
      await this.startWebCodecsEngine();
    } else {
      const nativeMp4 = detectNativeMp4MediaRecorderSupport();
      if (!nativeMp4.supported) {
        this.cleanupResources();
        throw new Error(
          'Tu navegador no admite codificación local en MP4/M4A (H.264 + AAC). Usa Google Chrome o Microsoft Edge actualizado.',
        );
      }
      this.encoderEngine = 'mediarecorder-mp4';
      this.chosenVideoCodec = nativeMp4.videoMime;
      this.startNativeMp4RecorderEngine(nativeMp4.videoMime, nativeMp4.audioMime);
    }

    this.running = true;

    // Reconcile dynamically joining students / screen audio tracks every 500ms
    this.audioSyncTimer = window.setInterval(() => {
      if (!this.running) return;
      this.reconcileAudioTracks();
    }, 500);

    return { folderName: this.folderName };
  }

  private async startWebCodecsEngine(): Promise<void> {
    if (!this.audioCtx || !this.masterGain) return;

    const videoTarget = new ArrayBufferTarget();
    const audioTarget = new ArrayBufferTarget();

    this.videoMuxer = new Muxer({
      target: videoTarget,
      video: {
        codec: 'avc',
        width: RECORD_WIDTH,
        height: RECORD_HEIGHT,
        frameRate: RECORD_FPS,
      },
      audio: {
        codec: 'aac',
        numberOfChannels: 2,
        sampleRate: this.sampleRate,
      },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });

    this.audioMuxer = new Muxer({
      target: audioTarget,
      audio: {
        codec: 'aac',
        numberOfChannels: 2,
        sampleRate: this.sampleRate,
      },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });

    this.videoEncoder = new VideoEncoder({
      output: (chunk, meta) => {
        this.videoMuxer?.addVideoChunk(chunk, meta);
      },
      error: () => {
        // Handled cleanly on flush/stop
      },
    });

    this.videoEncoder.configure({
      codec: this.chosenVideoCodec,
      width: RECORD_WIDTH,
      height: RECORD_HEIGHT,
      bitrate: VIDEO_BITRATE,
      framerate: RECORD_FPS,
    });

    this.audioEncoder = new AudioEncoder({
      output: (chunk, meta) => {
        this.videoMuxer?.addAudioChunk(chunk, meta);
        this.audioMuxer?.addAudioChunk(chunk, meta);
      },
      error: () => {
        // Handled cleanly on flush/stop
      },
    });

    this.audioEncoder.configure({
      codec: 'mp4a.40.2',
      numberOfChannels: 2,
      sampleRate: this.sampleRate,
      bitrate: AUDIO_BITRATE,
    });

    // Capture live mixed PCM stereo frames -> WebCodecs AudioEncoder (no speaker echo)
    this.audioFramesSent = 0;
    const processor = this.audioCtx.createScriptProcessor(4096, 2, 2);
    const silentOut = this.audioCtx.createGain();
    silentOut.gain.value = 0;

    processor.onaudioprocess = (ev) => {
      if (!this.running || !this.audioEncoder || this.audioEncoder.state !== 'configured') return;
      if (this.audioEncoder.encodeQueueSize > 8) return;

      const inputBuffer = ev.inputBuffer;
      const frames = inputBuffer.length;
      const left = inputBuffer.getChannelData(0);
      const right =
        inputBuffer.numberOfChannels > 1 ? inputBuffer.getChannelData(1) : inputBuffer.getChannelData(0);

      const planar = new Float32Array(frames * 2);
      planar.set(left, 0);
      planar.set(right, frames);

      const timestampUs = Math.round((this.audioFramesSent / this.sampleRate) * 1_000_000);
      this.audioFramesSent += frames;

      try {
        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate: this.sampleRate,
          numberOfFrames: frames,
          numberOfChannels: 2,
          timestamp: timestampUs,
          data: planar,
        });
        this.audioEncoder.encode(audioData);
        audioData.close();
      } catch {
        // Ignore single dropped audio buffer
      }
    };

    this.masterGain.connect(processor);
    processor.connect(silentOut);
    silentOut.connect(this.audioCtx.destination);
    this.scriptProcessor = processor;
    this.silentOutputGain = silentOut;

    // Render and encode frames on a steady interval (continues even when teacher switches to Word/Edge!)
    this.frameCount = 0;
    this.renderAndEncodeFrame();
    this.frameTimer = window.setInterval(() => {
      this.renderAndEncodeFrame();
    }, Math.round(1000 / RECORD_FPS));
  }

  private renderAndEncodeFrame(): void {
    if (!this.running || !this.canvas || !this.ctx) return;
    this.drawCompositeFrame();

    if (
      this.encoderEngine === 'webcodecs-mp4-muxer' &&
      this.videoEncoder &&
      this.videoEncoder.state === 'configured'
    ) {
      if (this.videoEncoder.encodeQueueSize >= 4) return;
      const elapsedUs = Math.max(
        this.frameCount * Math.round(1_000_000 / RECORD_FPS),
        Math.round((performance.now() - this.startPerfMs) * 1000),
      );
      const keyFrame = this.frameCount % (RECORD_FPS * 2) === 0;
      this.frameCount += 1;

      try {
        const frame = new VideoFrame(this.canvas, {
          timestamp: elapsedUs,
          duration: Math.round(1_000_000 / RECORD_FPS),
        });
        this.videoEncoder.encode(frame, { keyFrame });
        frame.close();
      } catch {
        // Skip single frame if encoder busy
      }
    }
  }

  private startNativeMp4RecorderEngine(videoMime: string, audioMime: string): void {
    if (!this.canvas || !this.audioCtx || !this.masterGain) return;

    const audioDest = this.audioCtx.createMediaStreamDestination();
    this.masterGain.connect(audioDest);
    this.mediaAudioDest = audioDest;

    this.drawCompositeFrame();
    this.frameTimer = window.setInterval(() => {
      if (!this.running) return;
      this.drawCompositeFrame();
    }, Math.round(1000 / RECORD_FPS));

    const canvasStream = this.canvas.captureStream(RECORD_FPS);
    this.canvasStream = canvasStream;
    const mixedAudioTrack = audioDest.stream.getAudioTracks()[0];

    const avStream = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...(mixedAudioTrack ? [mixedAudioTrack] : []),
    ]);

    this.videoChunks = [];
    this.audioChunks = [];

    const vRec = new MediaRecorder(avStream, {
      mimeType: videoMime,
      videoBitsPerSecond: VIDEO_BITRATE,
      audioBitsPerSecond: AUDIO_BITRATE,
    });
    vRec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) this.videoChunks.push(ev.data);
    };

    const aRec = new MediaRecorder(audioDest.stream, {
      mimeType: audioMime,
      audioBitsPerSecond: AUDIO_BITRATE,
    });
    aRec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) this.audioChunks.push(ev.data);
    };

    vRec.start(1000);
    aRec.start(1000);
    this.videoMediaRecorder = vRec;
    this.audioMediaRecorder = aRec;
  }

  private trackParticipants(participants: ParticipantInfo[]): void {
    for (const p of participants) {
      this.seenParticipants.set(p.id, {
        name: p.name,
        role: p.role === 'host' ? 'Docente' : 'Estudiante',
      });
    }
  }

  private getVideoElementForStream(key: string, stream: MediaStream | null): HTMLVideoElement | null {
    if (!stream) return null;
    const liveTrack = stream.getVideoTracks().find((t) => t.readyState === 'live' && t.enabled);
    if (!liveTrack) return null;

    const existing = this.videoElements.get(key);
    if (existing && existing.trackId === liveTrack.id) {
      if (existing.video.paused) {
        existing.video.play().catch(() => {});
      }
      return existing.video;
    }

    const video = existing?.video ?? document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.srcObject = new MediaStream([liveTrack]);
    video.play().catch(() => {});
    this.videoElements.set(key, { video, trackId: liveTrack.id });
    return video;
  }

  private reconcileAudioTracks(): void {
    if (!this.audioCtx || !this.masterGain) return;
    const snap = this.getSnapshot();
    this.trackParticipants(snap.participants);

    const desired = new Map<string, { track: MediaStreamTrack; gain: number }>();

    const localMic = snap.localCameraStream
      ?.getAudioTracks()
      .find((t) => t.readyState === 'live');
    if (localMic) {
      desired.set(`local-mic:${localMic.id}`, { track: localMic, gain: 1 });
    }

    if (snap.screenAudioTrack && snap.screenAudioTrack.readyState === 'live') {
      desired.set(`screen-audio:${snap.screenAudioTrack.id}`, {
        track: snap.screenAudioTrack,
        gain: snap.sharedAudioEnabled ? 1 : 0,
      });
    }

    for (const track of snap.remoteAudioTracks) {
      if (track.readyState === 'live') {
        desired.set(`remote:${track.id}`, { track, gain: 1 });
      }
    }

    // Disconnect ended or removed tracks
    for (const [key, entry] of this.connectedAudio.entries()) {
      if (!desired.has(key) || entry.track.readyState !== 'live') {
        try {
          entry.source.disconnect();
          entry.gain.disconnect();
        } catch {
          // Ignore disconnect error
        }
        this.connectedAudio.delete(key);
      }
    }

    // Connect new tracks or adjust gain (e.g. sharedAudioEnabled toggle)
    for (const [key, info] of desired.entries()) {
      const existing = this.connectedAudio.get(key);
      if (existing) {
        existing.gain.gain.value = info.gain;
        continue;
      }
      try {
        const source = this.audioCtx.createMediaStreamSource(new MediaStream([info.track]));
        const gain = this.audioCtx.createGain();
        gain.gain.value = info.gain;
        source.connect(gain);
        gain.connect(this.masterGain);
        this.connectedAudio.set(key, { track: info.track, source, gain });
      } catch {
        // Ignore unconnectable track
      }
    }
  }

  private drawParticipantTile(
    ctx: CanvasRenderingContext2D,
    participant: ParticipantInfo,
    stream: MediaStream | null,
    isLocal: boolean,
    x: number,
    y: number,
    w: number,
    h: number,
  ) {
    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, 10);
    ctx.fillStyle = '#0a1a30';
    ctx.fill();
    ctx.clip();

    const video = participant.camEnabled
      ? this.getVideoElementForStream(isLocal ? 'local-cam' : `peer:${participant.id}`, stream)
      : null;

    if (video && video.readyState >= 2 && video.videoWidth > 0) {
      drawCoverVideo(ctx, video, x, y, w, h, isLocal);
    } else {
      ctx.fillStyle = '#081529';
      ctx.fillRect(x, y, w, h);
      const radius = Math.min(w, h) * 0.22;
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h / 2 - 4, radius, 0, Math.PI * 2);
      ctx.fillStyle = '#0d1f38';
      ctx.fill();
      ctx.strokeStyle = '#1c3556';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#e7c77f';
      ctx.font = `600 ${Math.max(16, Math.round(radius * 0.82))}px "Playfair Display", Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(getInitials(participant.name), x + w / 2, y + h / 2 - 2);
    }

    // Name tag at bottom-left
    const label = `${participant.name}${participant.role === 'host' ? ' · Docente' : ''}`;
    ctx.font = '600 13px "Plus Jakarta Sans", system-ui, sans-serif';
    const textWidth = Math.min(w - 28, ctx.measureText(label).width);
    const pillW = textWidth + 20;
    const pillH = 24;
    drawRoundedRect(ctx, x + 8, y + h - pillH - 8, pillW, pillH, 6);
    ctx.fillStyle = 'rgba(6, 17, 33, 0.82)';
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + 18, y + h - pillH / 2 - 8, w - 34);

    ctx.restore();

    // Crisp outer border
    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, 10);
    ctx.strokeStyle = participant.role === 'host' ? 'rgba(231, 199, 127, 0.45)' : '#172d4a';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  private drawCompositeFrame(): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const snap = this.getSnapshot();
    this.trackParticipants(snap.participants);

    // Background (ICA deep navy)
    ctx.fillStyle = '#061121';
    ctx.fillRect(0, 0, RECORD_WIDTH, RECORD_HEIGHT);

    const ordered = [...snap.participants].sort((a, b) => {
      if (a.role === 'host' && b.role !== 'host') return -1;
      if (b.role === 'host' && a.role !== 'host') return 1;
      if (a.id === snap.selfId) return -1;
      if (b.id === snap.selfId) return 1;
      return a.joinedAt - b.joinedAt;
    });
    const hostParticipant = ordered.find((p) => p.id === snap.selfId) ?? ordered[0] ?? null;

    const screenVideo = this.getVideoElementForStream('screen', snap.activeScreenStream);

    if (snap.whiteboardOpen) {
      drawWhiteboardInRect(ctx, snap.whiteboardItems, 16, 16, RECORD_WIDTH - 32, RECORD_HEIGHT - 32);
      if (hostParticipant) {
        this.drawParticipantTile(
          ctx,
          hostParticipant,
          hostParticipant.id === snap.selfId
            ? snap.localCameraStream
            : (snap.remoteCameraStreams[hostParticipant.id] ?? null),
          hostParticipant.id === snap.selfId,
          RECORD_WIDTH - 248,
          24,
          224,
          126,
        );
      }
      return;
    }

    if (screenVideo && screenVideo.readyState >= 2 && screenVideo.videoWidth > 0) {
      const pad = 12;
      const availW = RECORD_WIDTH - pad * 2;
      const availH = RECORD_HEIGHT - pad * 2;
      const vAspect = screenVideo.videoWidth / screenVideo.videoHeight;
      const boxAspect = availW / availH;

      let dw = availW;
      let dh = availH;
      if (vAspect > boxAspect) {
        dh = availW / vAspect;
      } else {
        dw = availH * vAspect;
      }
      const dx = (RECORD_WIDTH - dw) / 2;
      const dy = (RECORD_HEIGHT - dh) / 2;

      ctx.fillStyle = '#040c18';
      ctx.fillRect(dx, dy, dw, dh);
      ctx.drawImage(screenVideo, dx, dy, dw, dh);

      // Draw live screen annotations & remote laser pointers in exact alignment
      drawAnnotationsInRect(ctx, snap.annotations, snap.remotePointers, dx, dy, dw, dh);

      // Teacher camera tile (Zoom-style top-right floating PiP)
      if (hostParticipant) {
        this.drawParticipantTile(
          ctx,
          hostParticipant,
          hostParticipant.id === snap.selfId
            ? snap.localCameraStream
            : (snap.remoteCameraStreams[hostParticipant.id] ?? null),
          hostParticipant.id === snap.selfId,
          RECORD_WIDTH - 252,
          20,
          232,
          130,
        );
      }
      return;
    }

    // Standard classroom gallery (1..7 participants)
    const count = Math.max(1, ordered.length);
    const cols = count === 1 ? 1 : count <= 4 ? 2 : 3;
    const rows = Math.ceil(count / cols);
    const gap = 14;
    const outer = 20;
    const cellW = (RECORD_WIDTH - outer * 2 - gap * (cols - 1)) / cols;
    const cellH = (RECORD_HEIGHT - outer * 2 - gap * (rows - 1)) / rows;

    ordered.forEach((p, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const tx = outer + col * (cellW + gap);
      const ty = outer + row * (cellH + gap);
      const stream = p.id === snap.selfId ? snap.localCameraStream : (snap.remoteCameraStreams[p.id] ?? null);
      this.drawParticipantTile(ctx, p, stream, p.id === snap.selfId, tx, ty, cellW, cellH);
    });
  }

  /**
   * Finalizes `video.mp4`, `audio.m4a`, and `recording.conf` and writes them
   * directly into `<recordingsDir>/<AAAA-MM-DD HH.MM.SS Nombre de la clase>/`.
   * Never generates ZIP files and never falls back to browser Downloads.
   */
  public async stop(
    recordingsDir: DirectoryHandleLike,
    recordingsBaseDisplayPath: string,
  ): Promise<RecordingResult> {
    if (!this.running) {
      throw new Error('No hay una grabación activa.');
    }

    this.running = false;
    const endedAt = new Date();
    const durationSeconds = Math.max(1, Math.round((performance.now() - this.startPerfMs) / 1000));

    if (this.frameTimer !== null) {
      window.clearInterval(this.frameTimer);
      this.frameTimer = null;
    }
    if (this.audioSyncTimer !== null) {
      window.clearInterval(this.audioSyncTimer);
      this.audioSyncTimer = null;
    }

    let videoBlob: Blob;
    let audioBlob: Blob;

    if (this.encoderEngine === 'webcodecs-mp4-muxer') {
      if (this.scriptProcessor) {
        this.scriptProcessor.onaudioprocess = null;
        try {
          this.scriptProcessor.disconnect();
        } catch {
          // Ignore
        }
      }
      if (this.videoEncoder && this.videoEncoder.state === 'configured') {
        await this.videoEncoder.flush();
        this.videoEncoder.close();
      }
      if (this.audioEncoder && this.audioEncoder.state === 'configured') {
        await this.audioEncoder.flush();
        this.audioEncoder.close();
      }
      this.videoMuxer?.finalize();
      this.audioMuxer?.finalize();

      const videoBuf = this.videoMuxer?.target.buffer ?? new ArrayBuffer(0);
      const audioBuf = this.audioMuxer?.target.buffer ?? new ArrayBuffer(0);

      videoBlob = new Blob([videoBuf], { type: 'video/mp4' });
      audioBlob = new Blob([audioBuf], { type: 'audio/mp4' });
    } else {
      const stopRecorder = (rec: MediaRecorder | null) =>
        new Promise<void>((resolve) => {
          if (!rec || rec.state === 'inactive') {
            resolve();
            return;
          }
          rec.onstop = () => resolve();
          rec.stop();
        });

      await Promise.all([
        stopRecorder(this.videoMediaRecorder),
        stopRecorder(this.audioMediaRecorder),
      ]);

      videoBlob = new Blob(this.videoChunks, { type: 'video/mp4' });
      audioBlob = new Blob(this.audioChunks, { type: 'audio/mp4' });
    }

    const startedAt = this.startedAt ?? new Date(endedAt.getTime() - durationSeconds * 1000);
    const folderName = this.folderName;
    const fullDisplayPath = `${recordingsBaseDisplayPath}/${folderName}`;
    const engine = this.encoderEngine;

    const confObject = {
      formatVersion: '1.0',
      application: 'Aula Virtual ICA — Idiomas con Alex',
      recordingsDirectory: recordingsBaseDisplayPath,
      folderName,
      className: this.courseName,
      roomCode: this.roomCode,
      hostName: this.hostName,
      startedAtLocal: formatLocalTimestamp(startedAt),
      startedAtIso: startedAt.toISOString(),
      endedAtLocal: formatLocalTimestamp(endedAt),
      endedAtIso: endedAt.toISOString(),
      durationSeconds,
      encoderEngine: engine,
      files: {
        video: {
          filename: 'video.mp4',
          mimeType: 'video/mp4',
          codec: this.chosenVideoCodec,
          width: RECORD_WIDTH,
          height: RECORD_HEIGHT,
          fps: RECORD_FPS,
          sizeBytes: videoBlob.size,
        },
        audio: {
          filename: 'audio.m4a',
          mimeType: 'audio/mp4',
          codec: 'mp4a.40.2',
          sampleRate: this.sampleRate,
          channels: 2,
          bitrate: AUDIO_BITRATE,
          sizeBytes: audioBlob.size,
        },
        config: {
          filename: 'recording.conf',
          mimeType: 'application/json',
        },
      },
      participants: Array.from(this.seenParticipants.values()),
    };

    const confContent = `${JSON.stringify(confObject, null, 2)}\n`;
    this.cleanupResources();

    // Write directly to `<Vídeos>/Aula Virtual ICA/Grabaciones/<AAAA-MM-DD HH.MM.SS Nombre de la clase>/`
    const sessionDir = await recordingsDir.getDirectoryHandle(folderName, { create: true });

    const writeFile = async (name: string, data: Blob | string) => {
      const fileHandle = await sessionDir.getFileHandle(name, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(data);
      await writable.close();
    };

    await writeFile('video.mp4', videoBlob);
    await writeFile('audio.m4a', audioBlob);
    await writeFile('recording.conf', confContent);

    return {
      folderName,
      fullDisplayPath,
      videoBytes: videoBlob.size,
      audioBytes: audioBlob.size,
      durationSeconds,
      encoderEngine: engine,
    };
  }

  private cleanupResources(): void {
    if (this.frameTimer !== null) {
      window.clearInterval(this.frameTimer);
      this.frameTimer = null;
    }
    if (this.audioSyncTimer !== null) {
      window.clearInterval(this.audioSyncTimer);
      this.audioSyncTimer = null;
    }

    for (const entry of this.connectedAudio.values()) {
      try {
        entry.source.disconnect();
        entry.gain.disconnect();
      } catch {
        // Ignore
      }
    }
    this.connectedAudio.clear();

    if (this.silentOsc) {
      try {
        this.silentOsc.stop();
        this.silentOsc.disconnect();
      } catch {
        // Ignore
      }
      this.silentOsc = null;
    }

    if (this.scriptProcessor) {
      this.scriptProcessor.onaudioprocess = null;
      try {
        this.scriptProcessor.disconnect();
      } catch {
        // Ignore
      }
      this.scriptProcessor = null;
    }

    if (this.silentOutputGain) {
      try {
        this.silentOutputGain.disconnect();
      } catch {
        // Ignore
      }
      this.silentOutputGain = null;
    }

    if (this.canvasStream) {
      this.canvasStream.getTracks().forEach((t) => t.stop());
      this.canvasStream = null;
    }

    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }

    for (const { video } of this.videoElements.values()) {
      video.srcObject = null;
    }
    this.videoElements.clear();

    this.masterGain = null;
    this.videoMuxer = null;
    this.audioMuxer = null;
    this.videoEncoder = null;
    this.audioEncoder = null;
    this.videoMediaRecorder = null;
    this.audioMediaRecorder = null;
    this.mediaAudioDest = null;
    this.videoChunks = [];
    this.audioChunks = [];
    this.canvas = null;
    this.ctx = null;
  }
}
