import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import type {
  AnnotationItem,
  AttendanceRecord,
  ChatMessage,
  ParticipantInfo,
  ParticipantRole,
  RoomPublicInfo,
  WaitingPeerInfo,
  WhiteboardItem,
} from './src/types/classroom.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_PARTICIPANTS = 7; // 1 docente + 6 estudiantes
const MAX_CHAT_HISTORY = 300;
const MAX_WHITEBOARD_ITEMS = 800;
const MAX_ANNOTATION_ITEMS = 600;
const IDLE_ROOM_TTL_MS = 30 * 60 * 1000;

const ALLOWED_STANDARD_REACTIONS = new Set([
  'clap',
  'thumbs_up',
  'heart',
  'laugh',
  'wow',
  'celebrate',
]);
const ALLOWED_ADDITIONAL_REACTIONS = new Set(['yes', 'no', 'slower', 'faster', 'coffee']);
const ALLOWED_EFFECT_REACTIONS = new Set([
  'balloon',
  'rocket',
  'thumbs_up',
  'laugh',
  'confetti',
  'heart',
]);

interface ConnectedPeer {
  ws: WebSocket;
  info: ParticipantInfo;
  isAlive: boolean;
}

interface WaitingPeer {
  ws: WebSocket;
  info: WaitingPeerInfo;
  micEnabled: boolean;
  camEnabled: boolean;
  isAlive: boolean;
}

interface RoomState {
  code: string;
  courseName: string;
  hostName: string;
  hostToken: string;
  waitingRoomEnabled: boolean;
  createdAt: number;
  lastActivityAt: number;
  ended: boolean;
  peers: Map<string, ConnectedPeer>;
  waiting: Map<string, WaitingPeer>;
  chat: ChatMessage[];
  whiteboard: WhiteboardItem[];
  whiteboardOpen: boolean;
  annotations: AnnotationItem[];
  pinnedPeerId: string | null;
  attendance: Map<string, AttendanceRecord>;
}

interface SocketContext {
  peerId: string | null;
  roomCode: string | null;
  role: ParticipantRole;
  isWaiting: boolean;
}

const rooms = new Map<string, RoomState>();
const socketContexts = new WeakMap<WebSocket, SocketContext>();

// Server-side host PIN verification (env variable takes precedence over first-run claimed PIN)
let claimedPinSalt: Buffer | null = null;
let claimedPinHash: Buffer | null = null;

function getEnvHostPin(): string {
  return (process.env.HOST_PIN ?? '').trim();
}

function getHostPinStatus(): { configured: boolean; source: 'env' | 'claimed' | 'unconfigured' } {
  if (getEnvHostPin().length > 0) {
    return { configured: true, source: 'env' };
  }
  if (claimedPinHash && claimedPinSalt) {
    return { configured: true, source: 'claimed' };
  }
  return { configured: false, source: 'unconfigured' };
}

function verifyHostPin(submittedPin: string): boolean {
  const candidate = submittedPin.trim();
  if (!candidate) return false;

  const envPin = getEnvHostPin();
  if (envPin.length > 0) {
    const a = crypto.createHash('sha256').update(candidate).digest();
    const b = crypto.createHash('sha256').update(envPin).digest();
    return crypto.timingSafeEqual(a, b);
  }

  if (claimedPinHash && claimedPinSalt) {
    const derived = crypto.scryptSync(candidate, claimedPinSalt, 32);
    return crypto.timingSafeEqual(derived, claimedPinHash);
  }

  return false;
}

function timingSafeStringMatch(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const bytes = crypto.randomBytes(6);
    let suffix = '';
    for (let i = 0; i < 6; i += 1) {
      suffix += alphabet[bytes[i] % alphabet.length];
    }
    const code = `ICA-${suffix.slice(0, 3)}${suffix.slice(3, 6)}`;
    if (!rooms.has(code)) {
      return code;
    }
  }
  return `ICA-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function normalizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20);
}

function sanitizeDisplayText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function toPublicRoomInfo(room: RoomState): RoomPublicInfo {
  return {
    code: room.code,
    courseName: room.courseName,
    hostName: room.hostName,
    waitingRoomEnabled: room.waitingRoomEnabled,
    participantCount: room.peers.size,
    maxParticipants: MAX_PARTICIPANTS,
    createdAt: room.createdAt,
  };
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToRoom(
  room: RoomState,
  payload: Record<string, unknown>,
  excludePeerId?: string,
): void {
  const serialized = JSON.stringify(payload);
  for (const [peerId, peer] of room.peers.entries()) {
    if (excludePeerId && peerId === excludePeerId) continue;
    if (peer.ws.readyState === WebSocket.OPEN) {
      peer.ws.send(serialized);
    }
  }
}

function sendToHosts(room: RoomState, payload: Record<string, unknown>): void {
  const serialized = JSON.stringify(payload);
  for (const peer of room.peers.values()) {
    if (peer.info.role === 'host' && peer.ws.readyState === WebSocket.OPEN) {
      peer.ws.send(serialized);
    }
  }
}

function getAttendanceArray(room: RoomState): AttendanceRecord[] {
  return Array.from(room.attendance.values()).sort((a, b) => a.joinedAt - b.joinedAt);
}

function getWaitingArray(room: RoomState): WaitingPeerInfo[] {
  return Array.from(room.waiting.values())
    .map((w) => w.info)
    .sort((a, b) => a.requestedAt - b.requestedAt);
}

function admitPeerIntoRoom(
  room: RoomState,
  peerId: string,
  ws: WebSocket,
  name: string,
  role: ParticipantRole,
  micEnabled: boolean,
  camEnabled: boolean,
): void {
  const now = Date.now();
  const info: ParticipantInfo = {
    id: peerId,
    name,
    role,
    micEnabled,
    camEnabled,
    handRaised: false,
    away: false,
    statusReaction: null,
    screenSharing: false,
    screenStreamId: null,
    joinedAt: now,
  };

  room.peers.set(peerId, { ws, info, isAlive: true });
  room.lastActivityAt = now;

  socketContexts.set(ws, {
    peerId,
    roomCode: room.code,
    role,
    isWaiting: false,
  });

  room.attendance.set(peerId, {
    id: peerId,
    name,
    role,
    joinedAt: now,
    leftAt: null,
    status: 'presente',
  });

  const allPeers = Array.from(room.peers.values()).map((p) => p.info);

  sendJson(ws, {
    type: 'room:joined',
    selfId: peerId,
    role,
    room: toPublicRoomInfo(room),
    peers: allPeers,
    waiting: role === 'host' ? getWaitingArray(room) : [],
    chat: room.chat,
    whiteboard: room.whiteboard,
    whiteboardOpen: room.whiteboardOpen,
    annotations: room.annotations,
    pinnedPeerId: room.pinnedPeerId,
    attendance: role === 'host' ? getAttendanceArray(room) : [],
  });

  broadcastToRoom(
    room,
    {
      type: 'peer:joined',
      peer: info,
    },
    peerId,
  );

  sendToHosts(room, {
    type: 'attendance:updated',
    attendance: getAttendanceArray(room),
  });
}

function handleSocketDisconnect(ws: WebSocket): void {
  const ctx = socketContexts.get(ws);
  if (!ctx || !ctx.roomCode || !ctx.peerId) return;

  const room = rooms.get(ctx.roomCode);
  if (!room) return;

  if (ctx.isWaiting) {
    if (room.waiting.delete(ctx.peerId)) {
      sendToHosts(room, {
        type: 'waiting:updated',
        waiting: getWaitingArray(room),
      });
    }
  } else {
    const departingPeer = room.peers.get(ctx.peerId);
    if (departingPeer && room.peers.delete(ctx.peerId)) {
      const now = Date.now();
      room.lastActivityAt = now;

      const record = room.attendance.get(ctx.peerId);
      if (record) {
        record.leftAt = now;
        record.status = 'desconectado';
      }

      if (departingPeer.info.screenSharing && room.annotations.length > 0) {
        room.annotations = [];
        broadcastToRoom(room, {
          type: 'annotation:cleared',
          byName: departingPeer.info.name,
        });
      }

      if (room.pinnedPeerId === ctx.peerId) {
        room.pinnedPeerId = null;
        broadcastToRoom(room, {
          type: 'room:pin-updated',
          pinnedPeerId: null,
        });
      }

      broadcastToRoom(room, {
        type: 'peer:left',
        peerId: ctx.peerId,
      });

      sendToHosts(room, {
        type: 'attendance:updated',
        attendance: getAttendanceArray(room),
      });
    }
  }

  socketContexts.delete(ws);
}

function validateWhiteboardItem(raw: unknown, authorId: string): WhiteboardItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === 'string' && item.id.length > 0 && item.id.length <= 64 ? item.id : null;
  const color = typeof item.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(item.color) ? item.color : null;
  if (!id || !color) return null;

  if (item.kind === 'stroke') {
    const size = typeof item.size === 'number' && Number.isFinite(item.size) ? Math.min(Math.max(item.size, 1), 36) : 3;
    const isEraser = Boolean(item.isEraser);
    if (!Array.isArray(item.points) || item.points.length === 0 || item.points.length > 1200) {
      return null;
    }
    const points: Array<{ x: number; y: number }> = [];
    for (const pt of item.points) {
      if (!pt || typeof pt !== 'object') continue;
      const px = (pt as Record<string, unknown>).x;
      const py = (pt as Record<string, unknown>).y;
      if (typeof px === 'number' && typeof py === 'number' && Number.isFinite(px) && Number.isFinite(py)) {
        points.push({
          x: Math.min(Math.max(px, 0), 1),
          y: Math.min(Math.max(py, 0), 1),
        });
      }
    }
    if (points.length === 0) return null;
    return {
      id,
      kind: 'stroke',
      authorId,
      color,
      size,
      isEraser,
      points,
    };
  }

  if (item.kind === 'text') {
    const text = sanitizeDisplayText(item.text, 240);
    if (!text) return null;
    const x = typeof item.x === 'number' && Number.isFinite(item.x) ? Math.min(Math.max(item.x, 0), 1) : 0.5;
    const y = typeof item.y === 'number' && Number.isFinite(item.y) ? Math.min(Math.max(item.y, 0), 1) : 0.5;
    const fontSize = typeof item.fontSize === 'number' && Number.isFinite(item.fontSize) ? Math.min(Math.max(item.fontSize, 12), 48) : 20;
    return {
      id,
      kind: 'text',
      authorId,
      color,
      fontSize,
      x,
      y,
      text,
    };
  }

  return null;
}

function validateAnnotationItem(raw: unknown, authorId: string): AnnotationItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === 'string' && item.id.length > 0 && item.id.length <= 64 ? item.id : null;
  const color = typeof item.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(item.color) ? item.color : null;
  if (!id || !color) return null;

  const clamp01 = (val: unknown, fallback: number) =>
    typeof val === 'number' && Number.isFinite(val) ? Math.min(Math.max(val, 0), 1) : fallback;
  const page =
    typeof item.page === 'number' && Number.isInteger(item.page) && item.page >= 1 && item.page <= 2000
      ? item.page
      : undefined;

  if (item.kind === 'stroke') {
    const size =
      typeof item.size === 'number' && Number.isFinite(item.size)
        ? Math.min(Math.max(item.size, 1), 40)
        : 3;
    const opacity =
      typeof item.opacity === 'number' && Number.isFinite(item.opacity)
        ? Math.min(Math.max(item.opacity, 0.15), 1)
        : 1;
    if (!Array.isArray(item.points) || item.points.length === 0 || item.points.length > 1200) {
      return null;
    }
    const points: Array<{ x: number; y: number }> = [];
    for (const pt of item.points) {
      if (!pt || typeof pt !== 'object') continue;
      const px = (pt as Record<string, unknown>).x;
      const py = (pt as Record<string, unknown>).y;
      if (typeof px === 'number' && typeof py === 'number' && Number.isFinite(px) && Number.isFinite(py)) {
        points.push({
          x: Math.min(Math.max(px, 0), 1),
          y: Math.min(Math.max(py, 0), 1),
        });
      }
    }
    if (points.length === 0) return null;
    return {
      id,
      kind: 'stroke',
      authorId,
      color,
      size,
      opacity,
      ...(page ? { page } : {}),
      points,
    };
  }

  if (item.kind === 'shape') {
    const allowedShapes = new Set(['rect', 'ellipse', 'arrow', 'line']);
    const shape = typeof item.shape === 'string' && allowedShapes.has(item.shape)
      ? (item.shape as 'rect' | 'ellipse' | 'arrow' | 'line')
      : null;
    if (!shape) return null;
    const size =
      typeof item.size === 'number' && Number.isFinite(item.size)
        ? Math.min(Math.max(item.size, 1), 24)
        : 3;
    return {
      id,
      kind: 'shape',
      shape,
      authorId,
      color,
      size,
      ...(page ? { page } : {}),
      x1: clamp01(item.x1, 0),
      y1: clamp01(item.y1, 0),
      x2: clamp01(item.x2, 0),
      y2: clamp01(item.y2, 0),
    };
  }

  if (item.kind === 'text') {
    const text = sanitizeDisplayText(item.text, 240);
    if (!text) return null;
    const fontSize =
      typeof item.fontSize === 'number' && Number.isFinite(item.fontSize)
        ? Math.min(Math.max(item.fontSize, 12), 48)
        : 20;
    return {
      id,
      kind: 'text',
      authorId,
      color,
      fontSize,
      ...(page ? { page } : {}),
      x: clamp01(item.x, 0.5),
      y: clamp01(item.y, 0.5),
      text,
    };
  }

  return null;
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  // Healthcheck for Render / uptime monitors
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size });
  });

  // Host PIN configuration status
  app.get('/api/host-status', (_req, res) => {
    res.json(getHostPinStatus());
  });

  // First-run host PIN claim when HOST_PIN env variable is not configured yet
  app.post('/api/host-setup', (req, res) => {
    const status = getHostPinStatus();
    if (status.configured) {
      res.status(409).json({
        error: 'El PIN de docente ya está configurado en el servidor.',
      });
      return;
    }

    const rawPin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (rawPin.length < 4 || rawPin.length > 64) {
      res.status(400).json({
        error: 'El PIN debe tener entre 4 y 64 caracteres.',
      });
      return;
    }

    const salt = crypto.randomBytes(16);
    const hash = crypto.scryptSync(rawPin, salt, 32);
    claimedPinSalt = salt;
    claimedPinHash = hash;

    res.status(201).json({ configured: true, source: 'claimed' });
  });

  // WebRTC ICE server config (STUN + optional TURN from server env)
  app.get('/api/rtc-config', (_req, res) => {
    const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
      {
        urls: [
          'stun:stun.l.google.com:19302',
          'stun:stun1.l.google.com:19302',
          'stun:stun2.l.google.com:19302',
        ],
      },
    ];

    const turnUrl = (process.env.TURN_URL ?? '').trim();
    if (turnUrl) {
      const turnEntry: { urls: string; username?: string; credential?: string } = {
        urls: turnUrl,
      };
      if (process.env.TURN_USERNAME) turnEntry.username = process.env.TURN_USERNAME;
      if (process.env.TURN_CREDENTIAL) turnEntry.credential = process.env.TURN_CREDENTIAL;
      iceServers.push(turnEntry);
    }

    res.json({ iceServers });
  });

  // Create a new classroom (Docente only, verified against server PIN)
  app.post('/api/rooms', (req, res) => {
    const pinStatus = getHostPinStatus();
    if (!pinStatus.configured) {
      res.status(403).json({
        error: 'Primero configura tu PIN de docente para crear aulas.',
      });
      return;
    }

    const hostPin = typeof req.body?.hostPin === 'string' ? req.body.hostPin : '';
    if (!verifyHostPin(hostPin)) {
      res.status(401).json({
        error: 'El PIN de docente es incorrecto.',
      });
      return;
    }

    const courseName = sanitizeDisplayText(req.body?.courseName, 80);
    const hostName = sanitizeDisplayText(req.body?.hostName, 60) || 'Docente ICA';
    const waitingRoomEnabled = Boolean(req.body?.waitingRoomEnabled);

    if (courseName.length < 2) {
      res.status(400).json({
        error: 'Ingresa un nombre de curso válido (ej. Italiano A1).',
      });
      return;
    }

    const code = generateRoomCode();
    const hostToken = crypto.randomBytes(24).toString('hex');
    const now = Date.now();

    const room: RoomState = {
      code,
      courseName,
      hostName,
      hostToken,
      waitingRoomEnabled,
      createdAt: now,
      lastActivityAt: now,
      ended: false,
      peers: new Map(),
      waiting: new Map(),
      chat: [],
      whiteboard: [],
      whiteboardOpen: false,
      annotations: [],
      pinnedPeerId: null,
      attendance: new Map(),
    };

    rooms.set(code, room);

    res.status(201).json({
      room: toPublicRoomInfo(room),
      hostToken,
    });
  });

  // Lookup classroom public metadata for student join / pre-join
  app.get('/api/rooms/:code', (req, res) => {
    const code = normalizeRoomCode(req.params.code);
    const room = rooms.get(code);
    if (!room || room.ended) {
      res.status(404).json({
        error: 'No encontramos un aula activa con ese código. Verifica el enlace con tu docente.',
      });
      return;
    }

    res.json({ room: toPublicRoomInfo(room) });
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });

  httpServer.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
    if (reqUrl.pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', (ws: WebSocket) => {
    socketContexts.set(ws, {
      peerId: null,
      roomCode: null,
      role: 'student',
      isWaiting: false,
    });

    ws.on('pong', () => {
      const ctx = socketContexts.get(ws);
      if (!ctx?.roomCode || !ctx.peerId) return;
      const room = rooms.get(ctx.roomCode);
      if (!room) return;
      const active = room.peers.get(ctx.peerId);
      if (active) active.isAlive = true;
      const waiting = room.waiting.get(ctx.peerId);
      if (waiting) waiting.isAlive = true;
    });

    ws.on('message', (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(rawData)) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = typeof msg.type === 'string' ? msg.type : '';
      const ctx = socketContexts.get(ws);
      if (!ctx) return;

      if (type === 'ping') {
        sendJson(ws, { type: 'pong' });
        return;
      }

      if (type === 'room:join') {
        const roomCode = normalizeRoomCode(msg.roomCode);
        const room = rooms.get(roomCode);
        if (!room || room.ended) {
          sendJson(ws, {
            type: 'room:error',
            code: 'ROOM_NOT_FOUND',
            message: 'Esta aula ya no está disponible o ha finalizado.',
          });
          return;
        }

        const displayName = sanitizeDisplayText(msg.name, 60);
        if (displayName.length < 1) {
          sendJson(ws, {
            type: 'room:error',
            code: 'INVALID_NAME',
            message: 'Ingresa tu nombre antes de entrar a la clase.',
          });
          return;
        }

        const providedToken = typeof msg.hostToken === 'string' ? msg.hostToken : '';
        const isHost = providedToken.length > 0 && timingSafeStringMatch(providedToken, room.hostToken);
        const role: ParticipantRole = isHost ? 'host' : 'student';
        const micEnabled = Boolean(msg.micEnabled);
        const camEnabled = Boolean(msg.camEnabled);

        if (room.peers.size >= MAX_PARTICIPANTS) {
          sendJson(ws, {
            type: 'room:error',
            code: 'ROOM_FULL',
            message: `El aula alcanzó su capacidad máxima de ${MAX_PARTICIPANTS} participantes (1 docente y 6 estudiantes).`,
          });
          return;
        }

        const peerId = crypto.randomUUID();

        if (!isHost && room.waitingRoomEnabled) {
          const waitingInfo: WaitingPeerInfo = {
            id: peerId,
            name: displayName,
            requestedAt: Date.now(),
          };
          room.waiting.set(peerId, {
            ws,
            info: waitingInfo,
            micEnabled,
            camEnabled,
            isAlive: true,
          });
          socketContexts.set(ws, {
            peerId,
            roomCode: room.code,
            role: 'student',
            isWaiting: true,
          });
          sendJson(ws, {
            type: 'room:waiting',
            selfId: peerId,
            room: toPublicRoomInfo(room),
          });
          sendToHosts(room, {
            type: 'waiting:updated',
            waiting: getWaitingArray(room),
          });
          return;
        }

        admitPeerIntoRoom(room, peerId, ws, displayName, role, micEnabled, camEnabled);
        return;
      }

      // All subsequent messages require membership in an active room
      if (!ctx.roomCode || !ctx.peerId) return;
      const room = rooms.get(ctx.roomCode);
      if (!room || room.ended) return;

      // Waiting peers cannot emit classroom actions
      if (ctx.isWaiting) return;

      const senderPeer = room.peers.get(ctx.peerId);
      if (!senderPeer) return;
      room.lastActivityAt = Date.now();

      // WebRTC signaling relay
      if (type === 'rtc:offer' || type === 'rtc:answer' || type === 'rtc:ice-candidate') {
        const targetId = typeof msg.to === 'string' ? msg.to : '';
        const targetPeer = room.peers.get(targetId);
        if (!targetPeer) return;
        sendJson(targetPeer.ws, {
          type,
          from: ctx.peerId,
          payload: msg.payload,
        });
        return;
      }

      if (type === 'peer:media-state') {
        const wasSharing = senderPeer.info.screenSharing;
        if (typeof msg.micEnabled === 'boolean') senderPeer.info.micEnabled = msg.micEnabled;
        if (typeof msg.camEnabled === 'boolean') senderPeer.info.camEnabled = msg.camEnabled;
        if (typeof msg.screenSharing === 'boolean') senderPeer.info.screenSharing = msg.screenSharing;
        if (typeof msg.screenStreamId === 'string') {
          senderPeer.info.screenStreamId = msg.screenStreamId.slice(0, 128);
        } else if (msg.screenStreamId === null) {
          senderPeer.info.screenStreamId = null;
        }
        if (wasSharing && senderPeer.info.screenSharing === false) {
          senderPeer.info.screenStreamId = null;
          if (room.annotations.length > 0) {
            room.annotations = [];
            broadcastToRoom(room, {
              type: 'annotation:cleared',
              byName: senderPeer.info.name,
            });
          }
        }
        broadcastToRoom(room, {
          type: 'peer:updated',
          peer: senderPeer.info,
        });
        return;
      }

      if (type === 'peer:hand-raise') {
        const raised = Boolean(msg.handRaised);
        senderPeer.info.handRaised = raised;
        broadcastToRoom(room, {
          type: 'peer:updated',
          peer: senderPeer.info,
        });
        if (raised) {
          sendToHosts(room, {
            type: 'host:hand-alert',
            peerId: senderPeer.info.id,
            peerName: senderPeer.info.name,
          });
        }
        return;
      }

      if (type === 'peer:away') {
        const away = Boolean(msg.away);
        senderPeer.info.away = away;
        broadcastToRoom(room, {
          type: 'peer:updated',
          peer: senderPeer.info,
        });
        return;
      }

      if (type === 'peer:status-reaction') {
        const rawKey = typeof msg.statusReaction === 'string' ? msg.statusReaction : null;
        const validated =
          rawKey && ALLOWED_ADDITIONAL_REACTIONS.has(rawKey)
            ? (rawKey as ParticipantInfo['statusReaction'])
            : null;
        senderPeer.info.statusReaction = validated;
        broadcastToRoom(room, {
          type: 'peer:updated',
          peer: senderPeer.info,
        });
        if (validated) {
          broadcastToRoom(room, {
            type: 'reaction:broadcast',
            reaction: {
              id: crypto.randomUUID(),
              senderId: senderPeer.info.id,
              senderName: senderPeer.info.name,
              category: 'additional',
              key: validated,
              createdAt: Date.now(),
            },
          });
        }
        return;
      }

      if (type === 'reaction:send') {
        const category = typeof msg.category === 'string' ? msg.category : '';
        const key = typeof msg.key === 'string' ? msg.key : '';
        const isValid =
          (category === 'reaction' && ALLOWED_STANDARD_REACTIONS.has(key)) ||
          (category === 'effect' && ALLOWED_EFFECT_REACTIONS.has(key)) ||
          (category === 'additional' && ALLOWED_ADDITIONAL_REACTIONS.has(key));
        if (!isValid) return;

        broadcastToRoom(room, {
          type: 'reaction:broadcast',
          reaction: {
            id: crypto.randomUUID(),
            senderId: senderPeer.info.id,
            senderName: senderPeer.info.name,
            category,
            key,
            createdAt: Date.now(),
          },
        });
        return;
      }

      if (type === 'chat:send') {
        const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 1000) : '';
        if (!text) return;
        const msgId =
          typeof msg.id === 'string' && msg.id.length > 0 && msg.id.length <= 64
            ? msg.id
            : crypto.randomUUID();
        if (room.chat.some((m) => m.id === msgId)) return;

        const chatMessage: ChatMessage = {
          id: msgId,
          senderId: senderPeer.info.id,
          senderName: senderPeer.info.name,
          senderRole: senderPeer.info.role,
          text,
          timestamp: Date.now(),
        };
        room.chat.push(chatMessage);
        if (room.chat.length > MAX_CHAT_HISTORY) {
          room.chat.splice(0, room.chat.length - MAX_CHAT_HISTORY);
        }
        broadcastToRoom(room, {
          type: 'chat:message',
          message: chatMessage,
        });
        return;
      }

      // Collaborative Whiteboard events
      if (type === 'whiteboard:toggle') {
        room.whiteboardOpen = Boolean(msg.open);
        broadcastToRoom(room, {
          type: 'whiteboard:state-toggle',
          open: room.whiteboardOpen,
          byName: senderPeer.info.name,
        });
        return;
      }

      if (type === 'whiteboard:add') {
        const item = validateWhiteboardItem(msg.item, senderPeer.info.id);
        if (!item) return;
        if (room.whiteboard.some((existing) => existing.id === item.id)) return;
        room.whiteboard.push(item);
        if (room.whiteboard.length > MAX_WHITEBOARD_ITEMS) {
          room.whiteboard.splice(0, room.whiteboard.length - MAX_WHITEBOARD_ITEMS);
        }
        broadcastToRoom(
          room,
          {
            type: 'whiteboard:added',
            item,
          },
          ctx.peerId,
        );
        return;
      }

      if (type === 'whiteboard:undo') {
        const itemId = typeof msg.itemId === 'string' ? msg.itemId : '';
        const idx = room.whiteboard.findIndex((item) => item.id === itemId);
        if (idx === -1) return;
        const target = room.whiteboard[idx];
        if (target.authorId !== ctx.peerId && ctx.role !== 'host') return;
        room.whiteboard.splice(idx, 1);
        broadcastToRoom(room, {
          type: 'whiteboard:removed',
          itemId,
        });
        return;
      }

      if (type === 'whiteboard:clear') {
        room.whiteboard = [];
        broadcastToRoom(room, {
          type: 'whiteboard:cleared',
          byName: senderPeer.info.name,
        });
        return;
      }

      // Real-time Screen Annotation events (synchronized across presenter & students)
      if (type === 'annotation:add') {
        const item = validateAnnotationItem(msg.item, senderPeer.info.id);
        if (!item) return;
        if (room.annotations.some((existing) => existing.id === item.id)) return;
        room.annotations.push(item);
        if (room.annotations.length > MAX_ANNOTATION_ITEMS) {
          room.annotations.splice(0, room.annotations.length - MAX_ANNOTATION_ITEMS);
        }
        broadcastToRoom(
          room,
          {
            type: 'annotation:added',
            item,
          },
          ctx.peerId,
        );
        return;
      }

      if (type === 'annotation:remove') {
        const itemId = typeof msg.itemId === 'string' ? msg.itemId : '';
        const idx = room.annotations.findIndex((item) => item.id === itemId);
        if (idx === -1) return;
        const target = room.annotations[idx];
        if (target.authorId !== ctx.peerId && ctx.role !== 'host') return;
        room.annotations.splice(idx, 1);
        broadcastToRoom(room, {
          type: 'annotation:removed',
          itemId,
        });
        return;
      }

      if (type === 'annotation:clear') {
        room.annotations = [];
        broadcastToRoom(room, {
          type: 'annotation:cleared',
          byName: senderPeer.info.name,
        });
        return;
      }

      if (type === 'annotation:pointer') {
        const active = Boolean(msg.active);
        const x =
          typeof msg.x === 'number' && Number.isFinite(msg.x)
            ? Math.min(Math.max(msg.x, 0), 1)
            : 0.5;
        const y =
          typeof msg.y === 'number' && Number.isFinite(msg.y)
            ? Math.min(Math.max(msg.y, 0), 1)
            : 0.5;
        broadcastToRoom(
          room,
          {
            type: 'annotation:pointer',
            pointer: {
              authorId: senderPeer.info.id,
              authorName: senderPeer.info.name,
              x,
              y,
              active,
              updatedAt: Date.now(),
            },
          },
          ctx.peerId,
        );
        return;
      }

      // Host-only authoritative controls
      if (type.startsWith('host:')) {
        if (ctx.role !== 'host') {
          sendJson(ws, {
            type: 'room:notice',
            message: 'Solo el docente puede realizar esta acción.',
          });
          return;
        }

        if (type === 'host:admit') {
          const waitingId = typeof msg.waitingId === 'string' ? msg.waitingId : '';
          const waitingPeer = room.waiting.get(waitingId);
          if (!waitingPeer) return;
          if (room.peers.size >= MAX_PARTICIPANTS) {
            sendJson(ws, {
              type: 'room:notice',
              message: `El aula ya tiene el máximo de ${MAX_PARTICIPANTS} participantes.`,
            });
            return;
          }
          room.waiting.delete(waitingId);
          admitPeerIntoRoom(
            room,
            waitingPeer.info.id,
            waitingPeer.ws,
            waitingPeer.info.name,
            'student',
            waitingPeer.micEnabled,
            waitingPeer.camEnabled,
          );
          sendToHosts(room, {
            type: 'waiting:updated',
            waiting: getWaitingArray(room),
          });
          return;
        }

        if (type === 'host:reject') {
          const waitingId = typeof msg.waitingId === 'string' ? msg.waitingId : '';
          const waitingPeer = room.waiting.get(waitingId);
          if (!waitingPeer) return;
          room.waiting.delete(waitingId);
          sendJson(waitingPeer.ws, {
            type: 'room:rejected',
            message: 'El docente no pudo admitir tu acceso en este momento.',
          });
          sendToHosts(room, {
            type: 'waiting:updated',
            waiting: getWaitingArray(room),
          });
          return;
        }

        if (type === 'host:toggle-waiting-room') {
          room.waitingRoomEnabled = Boolean(msg.enabled);
          broadcastToRoom(room, {
            type: 'room:settings-updated',
            waitingRoomEnabled: room.waitingRoomEnabled,
          });
          return;
        }

        if (type === 'host:mute-peer') {
          const targetPeerId = typeof msg.targetPeerId === 'string' ? msg.targetPeerId : '';
          const targetPeer = room.peers.get(targetPeerId);
          if (!targetPeer || targetPeer.info.role === 'host') return;
          targetPeer.info.micEnabled = false;
          sendJson(targetPeer.ws, {
            type: 'host:force-mute',
            byName: senderPeer.info.name,
          });
          broadcastToRoom(room, {
            type: 'peer:updated',
            peer: targetPeer.info,
          });
          return;
        }

        if (type === 'host:mute-all') {
          for (const peer of room.peers.values()) {
            if (peer.info.role === 'host') continue;
            peer.info.micEnabled = false;
            sendJson(peer.ws, {
              type: 'host:force-mute',
              byName: senderPeer.info.name,
            });
            broadcastToRoom(room, {
              type: 'peer:updated',
              peer: peer.info,
            });
          }
          return;
        }

        if (type === 'host:lower-hand') {
          const targetPeerId = typeof msg.targetPeerId === 'string' ? msg.targetPeerId : '';
          const targetPeer = room.peers.get(targetPeerId);
          if (!targetPeer) return;
          targetPeer.info.handRaised = false;
          broadcastToRoom(room, {
            type: 'peer:updated',
            peer: targetPeer.info,
          });
          return;
        }

        if (type === 'host:pin-peer') {
          const targetPeerId = typeof msg.targetPeerId === 'string' && msg.targetPeerId.length > 0 ? msg.targetPeerId : null;
          if (targetPeerId && !room.peers.has(targetPeerId)) return;
          room.pinnedPeerId = targetPeerId;
          broadcastToRoom(room, {
            type: 'room:pin-updated',
            pinnedPeerId: room.pinnedPeerId,
          });
          return;
        }

        if (type === 'host:end-room') {
          room.ended = true;
          const endPayload = {
            type: 'room:ended',
            message: 'El docente ha finalizado la clase para todos.',
          };
          broadcastToRoom(room, endPayload);
          for (const waitingPeer of room.waiting.values()) {
            sendJson(waitingPeer.ws, endPayload);
          }
          for (const peer of room.peers.values()) {
            peer.ws.close(1000, 'Clase finalizada');
          }
          for (const waitingPeer of room.waiting.values()) {
            waitingPeer.ws.close(1000, 'Clase finalizada');
          }
          rooms.delete(room.code);
        }
      }
    });

    ws.on('close', () => {
      handleSocketDisconnect(ws);
    });

    ws.on('error', () => {
      handleSocketDisconnect(ws);
    });
  });

  // WebSocket heartbeat & idle empty-room cleanup
  const heartbeatInterval = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      for (const peer of room.peers.values()) {
        if (!peer.isAlive) {
          peer.ws.terminate();
          continue;
        }
        peer.isAlive = false;
        peer.ws.ping();
      }
      for (const waiting of room.waiting.values()) {
        if (!waiting.isAlive) {
          waiting.ws.terminate();
          continue;
        }
        waiting.isAlive = false;
        waiting.ws.ping();
      }
      if (room.peers.size === 0 && room.waiting.size === 0 && now - room.lastActivityAt > IDLE_ROOM_TTL_MS) {
        rooms.delete(code);
      }
    }
  }, 25000);

  httpServer.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    const publicAssetsDir = path.resolve(__dirname, 'public');
    const setPwaHeaders = (res: express.Response, filePath: string) => {
      if (filePath.endsWith('.webmanifest')) {
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
      } else if (filePath.endsWith('sw.js') || filePath.endsWith('registerSW.js')) {
        res.setHeader('Cache-Control', 'no-cache');
      }
    };
    app.use(express.static(distDir, { setHeaders: setPwaHeaders }));
    if (fs.existsSync(publicAssetsDir)) {
      app.use(express.static(publicAssetsDir, { setHeaders: setPwaHeaders }));
    }
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Aula Virtual ICA escuchando en http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Error al iniciar Aula Virtual ICA:', err);
  process.exit(1);
});
