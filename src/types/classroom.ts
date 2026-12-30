export type ParticipantRole = 'host' | 'student';

export type StandardReactionKey =
  | 'clap'
  | 'thumbs_up'
  | 'heart'
  | 'laugh'
  | 'wow'
  | 'celebrate';

export type AdditionalReactionKey = 'yes' | 'no' | 'slower' | 'faster' | 'coffee';

export type EffectReactionKey =
  | 'balloon'
  | 'rocket'
  | 'thumbs_up'
  | 'laugh'
  | 'confetti'
  | 'heart';

export type ReactionCategory = 'reaction' | 'additional' | 'effect';

export interface LiveReactionEvent {
  id: string;
  senderId: string;
  senderName: string;
  category: ReactionCategory;
  key: string;
  createdAt: number;
}

export interface ParticipantInfo {
  id: string;
  name: string;
  role: ParticipantRole;
  micEnabled: boolean;
  camEnabled: boolean;
  handRaised: boolean;
  away?: boolean;
  statusReaction?: AdditionalReactionKey | null;
  screenSharing: boolean;
  screenStreamId?: string | null;
  joinedAt: number;
}

export interface WaitingPeerInfo {
  id: string;
  name: string;
  requestedAt: number;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: ParticipantRole;
  text: string;
  timestamp: number;
}

export interface WhiteboardPoint {
  x: number;
  y: number;
}

export interface WhiteboardStroke {
  id: string;
  kind: 'stroke';
  authorId: string;
  color: string;
  size: number;
  isEraser: boolean;
  points: WhiteboardPoint[];
}

export interface WhiteboardText {
  id: string;
  kind: 'text';
  authorId: string;
  color: string;
  fontSize: number;
  x: number;
  y: number;
  text: string;
}

export type WhiteboardItem = WhiteboardStroke | WhiteboardText;

export type AnnotationShapeKind = 'rect' | 'ellipse' | 'arrow' | 'line';

export type AnnotationTool =
  | 'pointer'
  | 'pen'
  | 'highlighter'
  | 'text'
  | 'rect'
  | 'ellipse'
  | 'arrow'
  | 'line'
  | 'eraser';

export interface AnnotationStroke {
  id: string;
  kind: 'stroke';
  authorId: string;
  color: string;
  size: number;
  opacity: number;
  page?: number;
  points: WhiteboardPoint[];
}

export interface AnnotationShape {
  id: string;
  kind: 'shape';
  shape: AnnotationShapeKind;
  authorId: string;
  color: string;
  size: number;
  page?: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface AnnotationText {
  id: string;
  kind: 'text';
  authorId: string;
  color: string;
  fontSize: number;
  page?: number;
  x: number;
  y: number;
  text: string;
}

export type AnnotationItem = AnnotationStroke | AnnotationShape | AnnotationText;

export interface LaserPointerState {
  authorId: string;
  authorName: string;
  x: number;
  y: number;
  active: boolean;
  updatedAt: number;
}

export interface AttendanceRecord {
  id: string;
  name: string;
  role: ParticipantRole;
  joinedAt: number;
  leftAt: number | null;
  status: 'presente' | 'desconectado';
}

export interface RoomPublicInfo {
  code: string;
  courseName: string;
  hostName: string;
  waitingRoomEnabled: boolean;
  participantCount: number;
  maxParticipants: number;
  createdAt: number;
}

export interface HostPinStatus {
  configured: boolean;
  source: 'env' | 'claimed' | 'unconfigured';
}

export interface MediaPreferences {
  micEnabled: boolean;
  camEnabled: boolean;
  audioInputId: string;
  videoInputId: string;
  audioOutputId: string;
}

export interface SessionJoinConfig {
  roomCode: string;
  courseName: string;
  displayName: string;
  role: ParticipantRole;
  hostToken?: string;
  waitingRoomEnabled: boolean;
}
