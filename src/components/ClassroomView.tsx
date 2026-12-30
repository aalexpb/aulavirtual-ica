import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronUp,
  Circle,
  ClipboardList,
  Copy,
  ExternalLink,
  FolderOpen,
  LayoutGrid,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PenTool,
  PhoneOff,
  PictureInPicture2,
  Settings2,
  SmilePlus,
  Square,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AdditionalReactionKey,
  AnnotationItem,
  AttendanceRecord,
  ChatMessage,
  EffectReactionKey,
  LaserPointerState,
  LiveReactionEvent,
  MediaPreferences,
  ParticipantInfo,
  SessionJoinConfig,
  StandardReactionKey,
  WaitingPeerInfo,
  WhiteboardItem,
} from '../types/classroom';
import {
  buildRoomShareUrl,
  formatDuration,
  ICA_PLATFORM_LINKS,
} from '../utils/classroomHelpers';
import {
  authorizeInitialVideosDirectory,
  DEFAULT_RECORDINGS_DISPLAY_PATH,
  type DirectoryHandleLike,
  inspectRecordingsAccess,
  LocalClassRecorder,
  reauthorizeSavedRecordingsDirectory,
  type RecorderSnapshot,
} from '../utils/localClassRecorder';
import { ClassroomReactionsOverlay } from './ClassroomReactionsOverlay';
import { ClassroomSidePanel, type SidePanelTab } from './ClassroomSidePanel';
import { CollaborativeWhiteboard } from './CollaborativeWhiteboard';
import { DeviceSettingsModal } from './DeviceSettingsModal';
import { FloatingCompanionPanel } from './FloatingCompanionPanel';
import { IcaLogo } from './IcaLogo';
import { ReactionsMenu } from './ReactionsMenu';
import { ScreenShareStage } from './ScreenShareStage';
import { VideoTile } from './VideoTile';

interface ClassroomViewProps {
  config: SessionJoinConfig;
  initialPreferences: MediaPreferences;
  initialStream: MediaStream | null;
  onExit: (notice?: string) => void;
}

type LayoutMode = 'grid' | 'focused';
type DisplaySurfaceKind = 'monitor' | 'window' | 'browser' | 'unknown';

interface ToastBanner {
  id: number;
  text: string;
}

interface DocumentPiPApi {
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
  window?: Window | null;
}

interface CaptureControllerApi {
  setFocusBehavior?: (behavior: 'focus-captured-surface' | 'no-focus-change') => void;
  forwardWheel?: (element: HTMLElement | null) => Promise<void>;
  getSupportedZoomLevels?: () => number[];
  setZoomLevel?: (level: number) => Promise<void>;
  zoomLevel?: number;
}

function getDocumentPiPApi(): DocumentPiPApi | null {
  const api = (window as unknown as { documentPictureInPicture?: DocumentPiPApi })
    .documentPictureInPicture;
  return api && typeof api.requestWindow === 'function' ? api : null;
}

function createCaptureController(): CaptureControllerApi | null {
  const Ctor = (window as unknown as { CaptureController?: new () => CaptureControllerApi })
    .CaptureController;
  if (typeof Ctor !== 'function') return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

function detectDisplaySurface(track: MediaStreamTrack): DisplaySurfaceKind {
  try {
    const settings = track.getSettings() as MediaTrackSettings & { displaySurface?: string };
    if (
      settings.displaySurface === 'monitor' ||
      settings.displaySurface === 'window' ||
      settings.displaySurface === 'browser'
    ) {
      return settings.displaySurface;
    }
  } catch {
    // Fall back to unknown
  }
  return 'unknown';
}

export function ClassroomView({
  config,
  initialPreferences,
  initialStream,
  onExit,
}: ClassroomViewProps) {
  const isHost = config.role === 'host';

  // Connection & room state
  const [connectionState, setConnectionState] = useState<'connecting' | 'waiting' | 'joined' | 'reconnecting'>('connecting');
  const [selfId, setSelfId] = useState<string>('');
  const [waitingRoomEnabled, setWaitingRoomEnabled] = useState<boolean>(config.waitingRoomEnabled);
  const [participants, setParticipants] = useState<ParticipantInfo[]>([]);
  const [waitingList, setWaitingList] = useState<WaitingPeerInfo[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [whiteboardItems, setWhiteboardItems] = useState<WhiteboardItem[]>([]);
  const [whiteboardOpen, setWhiteboardOpen] = useState<boolean>(false);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [serverPinnedPeerId, setServerPinnedPeerId] = useState<string | null>(null);
  const [localPinnedPeerId, setLocalPinnedPeerId] = useState<string | null>(null);

  // Local media & controls state (camera & screen streams are strictly independent)
  const [prefs, setPrefs] = useState<MediaPreferences>(initialPreferences);
  const [micEnabled, setMicEnabled] = useState<boolean>(initialPreferences.micEnabled);
  const [camEnabled, setCamEnabled] = useState<boolean>(initialPreferences.camEnabled);
  const [handRaised, setHandRaised] = useState<boolean>(false);
  const [away, setAway] = useState<boolean>(false);
  const [activeStatusReaction, setActiveStatusReaction] = useState<AdditionalReactionKey | null>(
    null,
  );
  const [liveReactions, setLiveReactions] = useState<LiveReactionEvent[]>([]);
  const [reactionsMenuOpen, setReactionsMenuOpen] = useState<boolean>(false);
  const [reactionsAnchorRect, setReactionsAnchorRect] = useState<DOMRect | null>(null);
  const reactionsBtnRef = useRef<HTMLButtonElement | null>(null);
  const [screenSharing, setScreenSharing] = useState<boolean>(false);
  const [displaySurface, setDisplaySurface] = useState<DisplaySurfaceKind>('unknown');
  const [hasSharedAudio, setHasSharedAudio] = useState<boolean>(false);
  const [sharedAudioEnabled, setSharedAudioEnabled] = useState<boolean>(true);
  const [localCameraStream, setLocalCameraStream] = useState<MediaStream | null>(initialStream);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [remoteCameraStreams, setRemoteCameraStreams] = useState<Record<string, MediaStream>>({});
  const [remoteScreenStreams, setRemoteScreenStreams] = useState<Record<string, MediaStream>>({});

  // Real-time screen annotations & Floating Companion Panel
  const [annotations, setAnnotations] = useState<AnnotationItem[]>([]);
  const [remotePointers, setRemotePointers] = useState<Record<string, LaserPointerState>>({});
  const [annotationEnabled, setAnnotationEnabled] = useState<boolean>(false);
  const [stageExpandedViewport, setStageExpandedViewport] = useState<boolean>(false);
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [captureController, setCaptureController] = useState<CaptureControllerApi | null>(null);

  // UI state
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('grid');
  const [sidePanelOpen, setSidePanelOpen] = useState<boolean>(false);
  const [sidePanelTab, setSidePanelTab] = useState<SidePanelTab>('chat');
  const [unreadChatCount, setUnreadChatCount] = useState<number>(0);
  const [deviceModalOpen, setDeviceModalOpen] = useState<boolean>(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState<boolean>(false);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastBanner | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);

  // Zoom-style local class recording state (Docente: Vídeos/Aula Virtual ICA/Grabaciones)
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [savingRecording, setSavingRecording] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const [recordingAuthModal, setRecordingAuthModal] = useState<
    | null
    | { mode: 'first-setup'; notice?: string }
    | { mode: 'reauth'; savedHandle: DirectoryHandleLike; displayPath: string; notice?: string }
  >(null);

  // Mutable refs for WebSocket, WebRTC, MediaStreams, and Live Recorder snapshots
  const wsRef = useRef<WebSocket | null>(null);
  const intentionalCloseRef = useRef<boolean>(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const selfIdRef = useRef<string>('');
  const iceServersRef = useRef<RTCIceServer[]>([
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ]);
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const screenVideoSendersRef = useRef<Map<string, RTCRtpSender>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const remoteStreamBucketsRef = useRef<Map<string, Map<string, MediaStream>>>(new Map());
  const participantsRef = useRef<ParticipantInfo[]>([]);
  const remoteCameraStreamsRef = useRef<Record<string, MediaStream>>({});
  const remoteScreenStreamsRef = useRef<Record<string, MediaStream>>({});
  const annotationsRef = useRef<AnnotationItem[]>([]);
  const remotePointersRef = useRef<Record<string, LaserPointerState>>({});
  const whiteboardOpenRef = useRef<boolean>(false);
  const whiteboardItemsRef = useRef<WhiteboardItem[]>([]);
  const sharedAudioEnabledRef = useRef<boolean>(true);

  const cameraStreamRef = useRef<MediaStream | null>(initialStream);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenRawDisplayRef = useRef<MediaStream | null>(null);
  const screenAudioMixerRef = useRef<{
    ctx: AudioContext;
    track: MediaStreamTrack;
    screenGain: GainNode;
    screenAudioTrack: MediaStreamTrack;
  } | null>(null);
  const preShareLayoutModeRef = useRef<LayoutMode>('grid');
  const pipWindowRef = useRef<Window | null>(null);

  const classRecorderRef = useRef<LocalClassRecorder | null>(null);
  const resolvedRecordingsDirRef = useRef<{
    dir: DirectoryHandleLike;
    displayPath: string;
  } | null>(null);

  const sidePanelOpenRef = useRef(sidePanelOpen);
  const sidePanelTabRef = useRef(sidePanelTab);
  const micEnabledRef = useRef(micEnabled);
  const camEnabledRef = useRef(camEnabled);
  const screenSharingRef = useRef(screenSharing);

  useEffect(() => {
    sidePanelOpenRef.current = sidePanelOpen;
    sidePanelTabRef.current = sidePanelTab;
    if (sidePanelOpen && sidePanelTab === 'chat') {
      setUnreadChatCount(0);
    }
  }, [sidePanelOpen, sidePanelTab]);

  useEffect(() => {
    micEnabledRef.current = micEnabled;
  }, [micEnabled]);

  useEffect(() => {
    camEnabledRef.current = camEnabled;
  }, [camEnabled]);

  useEffect(() => {
    screenSharingRef.current = screenSharing;
  }, [screenSharing]);

  useEffect(() => {
    participantsRef.current = participants;
  }, [participants]);

  useEffect(() => {
    remoteCameraStreamsRef.current = remoteCameraStreams;
  }, [remoteCameraStreams]);

  useEffect(() => {
    remoteScreenStreamsRef.current = remoteScreenStreams;
  }, [remoteScreenStreams]);

  useEffect(() => {
    annotationsRef.current = annotations;
  }, [annotations]);

  useEffect(() => {
    remotePointersRef.current = remotePointers;
  }, [remotePointers]);

  useEffect(() => {
    whiteboardOpenRef.current = whiteboardOpen;
  }, [whiteboardOpen]);

  useEffect(() => {
    whiteboardItemsRef.current = whiteboardItems;
  }, [whiteboardItems]);

  useEffect(() => {
    sharedAudioEnabledRef.current = sharedAudioEnabled;
  }, [sharedAudioEnabled]);

  // Periodically expire idle remote laser pointers
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      setRemotePointers((prev) => {
        let changed = false;
        const next: Record<string, LaserPointerState> = {};
        for (const [id, ptr] of Object.entries(prev)) {
          if (ptr.active && now - ptr.updatedAt < 4500) {
            next[id] = ptr;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 1500);
    return () => window.clearInterval(timer);
  }, []);

  const showToast = useCallback((text: string) => {
    const id = Date.now();
    setToast({ id, text });
    window.setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current));
    }, 4000);
  }, []);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const socket = wsRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(payload));
    }
  }, []);

  // Elapsed class duration timer
  useEffect(() => {
    if (connectionState !== 'joined') return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [connectionState]);

  // Recording duration timer
  useEffect(() => {
    if (!isRecording) {
      setRecordingSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setRecordingSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  const getActiveOutgoingTracks = useCallback((): {
    audioTrack: MediaStreamTrack | null;
    camVideoTrack: MediaStreamTrack | null;
    screenVideoTrack: MediaStreamTrack | null;
  } => {
    const mixedAudio = screenAudioMixerRef.current?.track ?? null;
    const camAudio = cameraStreamRef.current?.getAudioTracks()[0] ?? null;
    const camVideo = cameraStreamRef.current?.getVideoTracks()[0] ?? null;
    const screenVideo = screenStreamRef.current?.getVideoTracks()[0] ?? null;
    return {
      audioTrack: mixedAudio ?? camAudio,
      camVideoTrack: camVideo,
      screenVideoTrack: screenVideo,
    };
  }, []);

  // Separate incoming peer streams into camera vs dedicated screen-share stream
  const recomputePeerStreams = useCallback((peerId: string) => {
    const bucket = remoteStreamBucketsRef.current.get(peerId);
    if (!bucket || bucket.size === 0) {
      setRemoteCameraStreams((prev) => {
        if (!(peerId in prev)) return prev;
        const next = { ...prev };
        delete next[peerId];
        return next;
      });
      setRemoteScreenStreams((prev) => {
        if (!(peerId in prev)) return prev;
        const next = { ...prev };
        delete next[peerId];
        return next;
      });
      return;
    }

    const peerInfo = participantsRef.current.find((p) => p.id === peerId);
    const declaredScreenId = peerInfo?.screenSharing ? peerInfo.screenStreamId ?? null : null;

    let camStream: MediaStream | null = null;
    let scrStream: MediaStream | null = null;

    const liveEntries = Array.from(bucket.entries()).filter(([, stream]) =>
      stream.getTracks().some((t) => t.readyState === 'live'),
    );

    if (declaredScreenId && bucket.has(declaredScreenId)) {
      const candidate = bucket.get(declaredScreenId)!;
      if (candidate.getVideoTracks().some((t) => t.readyState === 'live')) {
        scrStream = new MediaStream(candidate.getTracks());
      }
    }

    for (const [streamId, stream] of liveEntries) {
      if (declaredScreenId && streamId === declaredScreenId) continue;
      if (!camStream) {
        camStream = new MediaStream(stream.getTracks());
      } else if (!scrStream && peerInfo?.screenSharing && stream.getVideoTracks().length > 0) {
        scrStream = new MediaStream(stream.getTracks());
      }
    }

    // Fallback: if peer is screen sharing and sent only one video stream (no camera), show it on screen stage
    if (peerInfo?.screenSharing && !scrStream && camStream && !peerInfo.camEnabled) {
      const liveVideoTracks = camStream.getVideoTracks().filter((t) => t.readyState === 'live');
      if (liveVideoTracks.length > 0) {
        scrStream = new MediaStream(liveVideoTracks);
      }
    }

    setRemoteCameraStreams((prev) => {
      if (!camStream) {
        if (!(peerId in prev)) return prev;
        const next = { ...prev };
        delete next[peerId];
        return next;
      }
      return { ...prev, [peerId]: camStream };
    });

    setRemoteScreenStreams((prev) => {
      if (!scrStream) {
        if (!(peerId in prev)) return prev;
        const next = { ...prev };
        delete next[peerId];
        return next;
      }
      return { ...prev, [peerId]: scrStream };
    });
  }, []);

  // Re-evaluate peer stream separation whenever participant screenStreamId / screenSharing changes
  useEffect(() => {
    for (const peerId of remoteStreamBucketsRef.current.keys()) {
      recomputePeerStreams(peerId);
    }
  }, [participants, recomputePeerStreams]);

  const closeCompanionWindow = useCallback(() => {
    const win = pipWindowRef.current;
    pipWindowRef.current = null;
    setPipWindow(null);
    if (win && !win.closed) {
      try {
        win.close();
      } catch {
        // Ignore close error
      }
    }
  }, []);

  const closePeerConnection = useCallback((peerId: string) => {
    const pc = peerConnectionsRef.current.get(peerId);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.close();
      peerConnectionsRef.current.delete(peerId);
    }
    screenVideoSendersRef.current.delete(peerId);
    pendingIceRef.current.delete(peerId);
    remoteStreamBucketsRef.current.delete(peerId);
    setRemoteCameraStreams((prev) => {
      if (!(peerId in prev)) return prev;
      const next = { ...prev };
      delete next[peerId];
      return next;
    });
    setRemoteScreenStreams((prev) => {
      if (!(peerId in prev)) return prev;
      const next = { ...prev };
      delete next[peerId];
      return next;
    });
  }, []);

  const closeAllPeerConnections = useCallback(() => {
    for (const peerId of Array.from(peerConnectionsRef.current.keys())) {
      closePeerConnection(peerId);
    }
  }, [closePeerConnection]);

  const createPeerConnection = useCallback(
    (remotePeerId: string): RTCPeerConnection => {
      const existing = peerConnectionsRef.current.get(remotePeerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
      });

      const { audioTrack, camVideoTrack, screenVideoTrack } = getActiveOutgoingTracks();
      const cameraOutgoing = new MediaStream();
      if (audioTrack) cameraOutgoing.addTrack(audioTrack);
      if (camVideoTrack) cameraOutgoing.addTrack(camVideoTrack);

      if (audioTrack) {
        pc.addTrack(audioTrack, cameraOutgoing);
      } else {
        pc.addTransceiver('audio', { direction: 'recvonly' });
      }
      if (camVideoTrack) {
        pc.addTrack(camVideoTrack, cameraOutgoing);
      } else {
        pc.addTransceiver('video', { direction: 'recvonly' });
      }

      // If we are already sharing our screen, immediately add the second independent screen video track!
      if (screenVideoTrack && screenStreamRef.current) {
        const screenSender = pc.addTrack(screenVideoTrack, screenStreamRef.current);
        screenVideoSendersRef.current.set(remotePeerId, screenSender);
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendWs({
            type: 'rtc:ice-candidate',
            to: remotePeerId,
            payload: event.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (event) => {
        let bucket = remoteStreamBucketsRef.current.get(remotePeerId);
        if (!bucket) {
          bucket = new Map<string, MediaStream>();
          remoteStreamBucketsRef.current.set(remotePeerId, bucket);
        }

        const incomingStream = event.streams[0];
        const streamKey = incomingStream ? incomingStream.id : `track-${event.track.kind}`;
        let targetStream = bucket.get(streamKey);
        if (!targetStream) {
          targetStream = new MediaStream();
          bucket.set(streamKey, targetStream);
        }

        if (incomingStream) {
          for (const track of incomingStream.getTracks()) {
            if (!targetStream.getTracks().some((t) => t.id === track.id)) {
              targetStream.addTrack(track);
            }
          }
        } else if (!targetStream.getTracks().some((t) => t.id === event.track.id)) {
          targetStream.addTrack(event.track);
        }

        const trackRef = event.track;
        trackRef.onended = () => {
          const currentBucket = remoteStreamBucketsRef.current.get(remotePeerId);
          const s = currentBucket?.get(streamKey);
          if (s) {
            s.removeTrack(trackRef);
            if (s.getTracks().length === 0) {
              currentBucket?.delete(streamKey);
            }
          }
          recomputePeerStreams(remotePeerId);
        };

        recomputePeerStreams(remotePeerId);
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') {
          pc.restartIce();
        }
      };

      peerConnectionsRef.current.set(remotePeerId, pc);
      return pc;
    },
    [getActiveOutgoingTracks, recomputePeerStreams, sendWs],
  );

  const sendOfferToPeer = useCallback(
    async (remotePeerId: string) => {
      try {
        const pc = createPeerConnection(remotePeerId);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendWs({
          type: 'rtc:offer',
          to: remotePeerId,
          payload: pc.localDescription?.toJSON(),
        });
      } catch {
        // Peer might have disconnected mid-offer
      }
    },
    [createPeerConnection, sendWs],
  );

  const flushPendingIce = useCallback(async (remotePeerId: string, pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current.get(remotePeerId);
    if (!queued || queued.length === 0) return;
    pendingIceRef.current.delete(remotePeerId);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale candidates
      }
    }
  }, []);

  // Updates ONLY the primary audio or camera video sender — never overwrites the screen-share sender!
  const syncCameraTrackToAllPeers = useCallback(
    async (kind: 'audio' | 'video', newTrack: MediaStreamTrack | null) => {
      for (const [peerId, pc] of peerConnectionsRef.current.entries()) {
        const screenSender = screenVideoSendersRef.current.get(peerId) ?? null;
        const sender = pc
          .getSenders()
          .find((s) => s !== screenSender && s.track?.kind === kind);
        if (sender) {
          try {
            await sender.replaceTrack(newTrack);
          } catch {
            // Fall through if needed
          }
        } else if (newTrack) {
          const transceiver = pc
            .getTransceivers()
            .find((t) => t.sender !== screenSender && t.receiver.track?.kind === kind);
          if (transceiver) {
            transceiver.direction = 'sendrecv';
            await transceiver.sender.replaceTrack(newTrack);
          } else {
            pc.addTrack(newTrack, cameraStreamRef.current ?? new MediaStream([newTrack]));
          }
          await sendOfferToPeer(peerId);
        }
      }
    },
    [sendOfferToPeer],
  );

  const syncScreenTrackToAllPeers = useCallback(
    async (screenTrack: MediaStreamTrack | null, screenStream: MediaStream | null) => {
      for (const [peerId, pc] of peerConnectionsRef.current.entries()) {
        const existingSender = screenVideoSendersRef.current.get(peerId) ?? null;
        if (screenTrack && screenStream) {
          if (existingSender) {
            try {
              await existingSender.replaceTrack(screenTrack);
              continue;
            } catch {
              try {
                pc.removeTrack(existingSender);
              } catch {
                // Ignore
              }
              screenVideoSendersRef.current.delete(peerId);
            }
          }
          const addedSender = pc.addTrack(screenTrack, screenStream);
          screenVideoSendersRef.current.set(peerId, addedSender);
          await sendOfferToPeer(peerId);
        } else if (existingSender) {
          try {
            pc.removeTrack(existingSender);
          } catch {
            // Ignore already removed sender
          }
          screenVideoSendersRef.current.delete(peerId);
          await sendOfferToPeer(peerId);
        }
      }
    },
    [sendOfferToPeer],
  );

  // Live snapshot supplier for the Zoom-style local MP4/M4A class recorder
  const getRecorderSnapshot = useCallback((): RecorderSnapshot => {
    const remoteAudioTracks: MediaStreamTrack[] = [];
    for (const bucket of remoteStreamBucketsRef.current.values()) {
      for (const stream of bucket.values()) {
        for (const track of stream.getAudioTracks()) {
          if (track.readyState === 'live') {
            remoteAudioTracks.push(track);
          }
        }
      }
    }

    let currentScreen: MediaStream | null = null;
    if (screenSharingRef.current && screenStreamRef.current) {
      currentScreen = screenStreamRef.current;
    } else {
      const remoteSharer = participantsRef.current.find(
        (p) => p.screenSharing && p.id !== selfIdRef.current,
      );
      if (remoteSharer) {
        currentScreen = remoteScreenStreamsRef.current[remoteSharer.id] ?? null;
      }
    }

    return {
      courseName: config.courseName,
      roomCode: config.roomCode,
      hostName: config.displayName,
      selfId: selfIdRef.current,
      participants: participantsRef.current,
      localCameraStream: cameraStreamRef.current,
      activeScreenStream: currentScreen,
      remoteCameraStreams: remoteCameraStreamsRef.current,
      remoteAudioTracks,
      screenAudioTrack: screenAudioMixerRef.current?.screenAudioTrack ?? null,
      sharedAudioEnabled: sharedAudioEnabledRef.current,
      annotations: annotationsRef.current,
      remotePointers: remotePointersRef.current,
      whiteboardOpen: whiteboardOpenRef.current,
      whiteboardItems: whiteboardItemsRef.current,
    };
  }, [config.courseName, config.displayName, config.roomCode]);

  // Stop class recording, finalize video.mp4 + audio.m4a + recording.conf, and write directly to Vídeos/Aula Virtual ICA/Grabaciones
  const stopRecording = useCallback(
    async (notifyUser = false) => {
      const recorder = classRecorderRef.current;
      if (!recorder || !recorder.isActive()) {
        setIsRecording(false);
        return null;
      }

      const target = resolvedRecordingsDirRef.current;
      if (!target) {
        classRecorderRef.current = null;
        setIsRecording(false);
        if (notifyUser) {
          showToast(
            'No hay permiso activo en Vídeos/Aula Virtual ICA/Grabaciones para guardar la grabación.',
          );
        }
        return null;
      }

      setSavingRecording(true);
      try {
        const result = await recorder.stop(target.dir, target.displayPath);
        classRecorderRef.current = null;
        setIsRecording(false);
        if (notifyUser) {
          showToast(
            `Grabación guardada en "${result.fullDisplayPath}" (video.mp4, audio.m4a y recording.conf).`,
          );
        }
        return result;
      } catch {
        classRecorderRef.current = null;
        setIsRecording(false);
        if (notifyUser) {
          showToast(
            'No se pudo escribir en Vídeos/Aula Virtual ICA/Grabaciones. Verifica el permiso de la carpeta.',
          );
        }
        return null;
      } finally {
        setSavingRecording(false);
      }
    },
    [showToast],
  );

  // Cleanup all media tracks on unmount
  const cleanupAllLocalMedia = useCallback(() => {
    closeCompanionWindow();
    if (classRecorderRef.current?.isActive()) {
      stopRecording(false).catch(() => {});
    }
    if (screenRawDisplayRef.current) {
      screenRawDisplayRef.current.getTracks().forEach((t) => t.stop());
      screenRawDisplayRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    if (screenAudioMixerRef.current) {
      screenAudioMixerRef.current.track.stop();
      screenAudioMixerRef.current.ctx.close().catch(() => {});
      screenAudioMixerRef.current = null;
    }
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    closeAllPeerConnections();
  }, [closeAllPeerConnections, closeCompanionWindow, stopRecording]);

  // Connect WebSocket signaling & fetch ICE config
  useEffect(() => {
    let active = true;
    intentionalCloseRef.current = false;

    async function connectSignaling() {
      try {
        const res = await fetch('/api/rtc-config');
        if (res.ok) {
          const data = (await res.json()) as { iceServers?: RTCIceServer[] };
          if (active && Array.isArray(data.iceServers) && data.iceServers.length > 0) {
            iceServersRef.current = data.iceServers;
          }
        }
      } catch {
        // Default STUN already configured
      }

      if (!active) return;

      const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${wsProtocol}//${window.location.host}/ws`;

      const openSocket = () => {
        if (!active || intentionalCloseRef.current) return;

        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              type: 'room:join',
              roomCode: config.roomCode,
              name: config.displayName,
              hostToken: config.hostToken ?? '',
              micEnabled: micEnabledRef.current,
              camEnabled: camEnabledRef.current,
            }),
          );
        };

        ws.onmessage = async (event) => {
          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(String(event.data)) as Record<string, unknown>;
          } catch {
            return;
          }

          const type = typeof msg.type === 'string' ? msg.type : '';

          if (type === 'room:waiting') {
            setSelfId(String(msg.selfId ?? ''));
            selfIdRef.current = String(msg.selfId ?? '');
            setConnectionState('waiting');
            return;
          }

          if (type === 'room:joined') {
            const myId = String(msg.selfId ?? '');
            selfIdRef.current = myId;
            setSelfId(myId);
            setConnectionState('joined');

            const roomInfo = msg.room as { waitingRoomEnabled?: boolean } | undefined;
            if (roomInfo && typeof roomInfo.waitingRoomEnabled === 'boolean') {
              setWaitingRoomEnabled(roomInfo.waitingRoomEnabled);
            }

            const peerList = Array.isArray(msg.peers) ? (msg.peers as ParticipantInfo[]) : [];
            participantsRef.current = peerList;
            setParticipants(peerList);
            setWaitingList(Array.isArray(msg.waiting) ? (msg.waiting as WaitingPeerInfo[]) : []);
            setMessages(Array.isArray(msg.chat) ? (msg.chat as ChatMessage[]) : []);
            setWhiteboardItems(Array.isArray(msg.whiteboard) ? (msg.whiteboard as WhiteboardItem[]) : []);
            setWhiteboardOpen(Boolean(msg.whiteboardOpen));
            setAnnotations(Array.isArray(msg.annotations) ? (msg.annotations as AnnotationItem[]) : []);
            setServerPinnedPeerId(typeof msg.pinnedPeerId === 'string' ? msg.pinnedPeerId : null);
            setAttendance(Array.isArray(msg.attendance) ? (msg.attendance as AttendanceRecord[]) : []);

            // Initiate WebRTC offers to all existing peers in the classroom
            for (const peer of peerList) {
              if (peer.id !== myId) {
                await sendOfferToPeer(peer.id);
              }
            }
            return;
          }

          if (type === 'room:error' || type === 'room:rejected' || type === 'room:ended') {
            intentionalCloseRef.current = true;
            cleanupAllLocalMedia();
            onExit(
              typeof msg.message === 'string'
                ? msg.message
                : 'La sesión del aula ha finalizado.',
            );
            return;
          }

          if (type === 'room:notice' && typeof msg.message === 'string') {
            showToast(msg.message);
            return;
          }

          if (type === 'peer:joined') {
            const peer = msg.peer as ParticipantInfo | undefined;
            if (!peer) return;
            setParticipants((prev) =>
              prev.some((p) => p.id === peer.id) ? prev : [...prev, peer],
            );
            showToast(`${peer.name} se unió a la clase.`);
            return;
          }

          if (type === 'peer:left') {
            const leftId = String(msg.peerId ?? '');
            closePeerConnection(leftId);
            setParticipants((prev) => prev.filter((p) => p.id !== leftId));
            setLocalPinnedPeerId((curr) => (curr === leftId ? null : curr));
            return;
          }

          if (type === 'peer:updated') {
            const updated = msg.peer as ParticipantInfo | undefined;
            if (!updated) return;
            setParticipants((prev) => {
              const next = prev.map((p) => (p.id === updated.id ? updated : p));
              participantsRef.current = next;
              return next;
            });
            if (updated.id === selfIdRef.current) {
              setHandRaised(updated.handRaised);
              setAway(Boolean(updated.away));
              setActiveStatusReaction(updated.statusReaction ?? null);
            }
            recomputePeerStreams(updated.id);
            return;
          }

          if (type === 'reaction:broadcast') {
            const reaction = msg.reaction as LiveReactionEvent | undefined;
            if (!reaction || !reaction.id) return;
            setLiveReactions((prev) => {
              if (prev.some((r) => r.id === reaction.id)) return prev;
              const next = [...prev, reaction];
              return next.length > 24 ? next.slice(next.length - 24) : next;
            });
            window.setTimeout(() => {
              setLiveReactions((prev) => prev.filter((r) => r.id !== reaction.id));
            }, 4300);
            return;
          }

          if (type === 'waiting:updated') {
            const nextWaiting = Array.isArray(msg.waiting) ? (msg.waiting as WaitingPeerInfo[]) : [];
            setWaitingList((prev) => {
              if (nextWaiting.length > prev.length) {
                const newest = nextWaiting[nextWaiting.length - 1];
                if (newest) {
                  showToast(`${newest.name} está esperando en la sala de espera.`);
                }
              }
              return nextWaiting;
            });
            return;
          }

          if (type === 'room:settings-updated') {
            if (typeof msg.waitingRoomEnabled === 'boolean') {
              setWaitingRoomEnabled(msg.waitingRoomEnabled);
            }
            return;
          }

          if (type === 'room:pin-updated') {
            const pinId = typeof msg.pinnedPeerId === 'string' ? msg.pinnedPeerId : null;
            setServerPinnedPeerId(pinId);
            if (pinId) setLayoutMode('focused');
            return;
          }

          if (type === 'attendance:updated') {
            if (Array.isArray(msg.attendance)) {
              setAttendance(msg.attendance as AttendanceRecord[]);
            }
            return;
          }

          if (type === 'host:hand-alert') {
            const name = typeof msg.peerName === 'string' ? msg.peerName : 'Un estudiante';
            showToast(`${name} levantó la mano.`);
            return;
          }

          if (type === 'host:force-mute') {
            cameraStreamRef.current?.getAudioTracks().forEach((t) => {
              t.enabled = false;
            });
            setMicEnabled(false);
            showToast('El docente silenció tu micrófono.');
            return;
          }

          if (type === 'chat:message') {
            const chatMsg = msg.message as ChatMessage | undefined;
            if (!chatMsg) return;
            setMessages((prev) => {
              if (prev.some((m) => m.id === chatMsg.id)) return prev;
              return [...prev, chatMsg];
            });
            if (
              chatMsg.senderId !== selfIdRef.current &&
              (!sidePanelOpenRef.current || sidePanelTabRef.current !== 'chat')
            ) {
              setUnreadChatCount((c) => c + 1);
            }
            return;
          }

          if (type === 'whiteboard:state-toggle') {
            setWhiteboardOpen(Boolean(msg.open));
            return;
          }

          if (type === 'whiteboard:added') {
            const item = msg.item as WhiteboardItem | undefined;
            if (!item) return;
            setWhiteboardItems((prev) =>
              prev.some((existing) => existing.id === item.id) ? prev : [...prev, item],
            );
            return;
          }

          if (type === 'whiteboard:removed') {
            const itemId = String(msg.itemId ?? '');
            setWhiteboardItems((prev) => prev.filter((item) => item.id !== itemId));
            return;
          }

          if (type === 'whiteboard:cleared') {
            setWhiteboardItems([]);
            return;
          }

          // Synchronized real-time screen annotations
          if (type === 'annotation:added') {
            const item = msg.item as AnnotationItem | undefined;
            if (!item) return;
            setAnnotations((prev) =>
              prev.some((existing) => existing.id === item.id) ? prev : [...prev, item],
            );
            return;
          }

          if (type === 'annotation:removed') {
            const itemId = String(msg.itemId ?? '');
            setAnnotations((prev) => prev.filter((item) => item.id !== itemId));
            return;
          }

          if (type === 'annotation:cleared') {
            setAnnotations([]);
            setRemotePointers({});
            return;
          }

          if (type === 'annotation:pointer') {
            const pointer = msg.pointer as LaserPointerState | undefined;
            if (!pointer || !pointer.authorId) return;
            setRemotePointers((prev) => {
              if (!pointer.active) {
                if (!(pointer.authorId in prev)) return prev;
                const next = { ...prev };
                delete next[pointer.authorId];
                return next;
              }
              return { ...prev, [pointer.authorId]: pointer };
            });
            return;
          }

          // WebRTC Signaling
          if (type === 'rtc:offer') {
            const fromId = String(msg.from ?? '');
            const sdp = msg.payload as RTCSessionDescriptionInit | undefined;
            if (!fromId || !sdp) return;
            try {
              const pc = createPeerConnection(fromId);
              if (pc.signalingState !== 'stable') {
                await Promise.all([
                  pc.setLocalDescription({ type: 'rollback' }),
                  pc.setRemoteDescription(new RTCSessionDescription(sdp)),
                ]);
              } else {
                await pc.setRemoteDescription(new RTCSessionDescription(sdp));
              }
              await flushPendingIce(fromId, pc);
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              sendWs({
                type: 'rtc:answer',
                to: fromId,
                payload: pc.localDescription?.toJSON(),
              });
            } catch {
              // Ignore negotiation race
            }
            return;
          }

          if (type === 'rtc:answer') {
            const fromId = String(msg.from ?? '');
            const sdp = msg.payload as RTCSessionDescriptionInit | undefined;
            if (!fromId || !sdp) return;
            const pc = peerConnectionsRef.current.get(fromId);
            if (!pc) return;
            try {
              if (pc.signalingState === 'have-local-offer') {
                await pc.setRemoteDescription(new RTCSessionDescription(sdp));
                await flushPendingIce(fromId, pc);
              }
            } catch {
              // Ignore stale answer
            }
            return;
          }

          if (type === 'rtc:ice-candidate') {
            const fromId = String(msg.from ?? '');
            const candidate = msg.payload as RTCIceCandidateInit | undefined;
            if (!fromId || !candidate) return;
            const pc = peerConnectionsRef.current.get(fromId);
            if (pc && pc.remoteDescription) {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(candidate));
              } catch {
                // Ignore invalid candidate
              }
            } else {
              const list = pendingIceRef.current.get(fromId) ?? [];
              list.push(candidate);
              pendingIceRef.current.set(fromId, list);
            }
          }
        };

        ws.onclose = () => {
          if (!active || intentionalCloseRef.current) return;
          closeAllPeerConnections();
          setConnectionState('reconnecting');
          reconnectTimerRef.current = window.setTimeout(() => {
            openSocket();
          }, 2500);
        };
      };

      openSocket();
    }

    connectSignaling();

    return () => {
      active = false;
      intentionalCloseRef.current = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      cleanupAllLocalMedia();
    };
  }, [
    cleanupAllLocalMedia,
    closeAllPeerConnections,
    closePeerConnection,
    config.displayName,
    config.hostToken,
    config.roomCode,
    createPeerConnection,
    flushPendingIce,
    onExit,
    recomputePeerStreams,
    sendOfferToPeer,
    sendWs,
    showToast,
  ]);

  // Toggle Microphone (keeps shared screen audio independent!)
  async function handleToggleMic() {
    const next = !micEnabled;
    let audioTrack = cameraStreamRef.current?.getAudioTracks()[0] ?? null;

    if (next && !audioTrack) {
      try {
        const audioStream = await navigator.mediaDevices.getUserMedia({
          audio: prefs.audioInputId
            ? { deviceId: { exact: prefs.audioInputId }, echoCancellation: true, noiseSuppression: true }
            : { echoCancellation: true, noiseSuppression: true },
        });
        audioTrack = audioStream.getAudioTracks()[0] ?? null;
        if (audioTrack) {
          if (!cameraStreamRef.current) {
            cameraStreamRef.current = new MediaStream();
          }
          cameraStreamRef.current.addTrack(audioTrack);
          if (!screenAudioMixerRef.current) {
            await syncCameraTrackToAllPeers('audio', audioTrack);
          }
        }
      } catch {
        showToast('No se pudo acceder al micrófono. Revisa los permisos del navegador.');
        return;
      }
    }

    if (audioTrack) {
      audioTrack.enabled = next;
    }
    setMicEnabled(next);
    sendWs({ type: 'peer:media-state', micEnabled: next });
  }

  // Toggle Camera (works seamlessly even while sharing screen!)
  async function handleToggleCam() {
    const next = !camEnabled;
    let videoTrack = cameraStreamRef.current?.getVideoTracks()[0] ?? null;

    if (next && !videoTrack) {
      try {
        const videoStream = await navigator.mediaDevices.getUserMedia({
          video: prefs.videoInputId
            ? { deviceId: { exact: prefs.videoInputId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        videoTrack = videoStream.getVideoTracks()[0] ?? null;
        if (videoTrack) {
          if (!cameraStreamRef.current) {
            cameraStreamRef.current = new MediaStream();
          }
          cameraStreamRef.current.addTrack(videoTrack);
          setLocalCameraStream(new MediaStream(cameraStreamRef.current.getTracks()));
          await syncCameraTrackToAllPeers('video', videoTrack);
        }
      } catch {
        showToast('No se detectó cámara disponible o falta permiso del navegador.');
        return;
      }
    }

    if (videoTrack) {
      videoTrack.enabled = next;
    }
    if (cameraStreamRef.current) {
      setLocalCameraStream(new MediaStream(cameraStreamRef.current.getTracks()));
    }
    setCamEnabled(next);
    sendWs({ type: 'peer:media-state', camEnabled: next });
  }

  // Switch audio/video devices live (never disrupts screen share!)
  async function handleChangeDevice(
    kind: 'audioInputId' | 'videoInputId' | 'audioOutputId',
    deviceId: string,
  ) {
    setPrefs((prev) => ({ ...prev, [kind]: deviceId }));
    if (kind === 'audioOutputId') {
      showToast('Salida de audio actualizada.');
      return;
    }

    try {
      if (kind === 'audioInputId') {
        const newStream = await navigator.mediaDevices.getUserMedia({
          audio: { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true },
        });
        const newTrack = newStream.getAudioTracks()[0];
        if (!newTrack) return;
        newTrack.enabled = micEnabled;
        if (!cameraStreamRef.current) cameraStreamRef.current = new MediaStream();
        cameraStreamRef.current.getAudioTracks().forEach((old) => {
          old.stop();
          cameraStreamRef.current?.removeTrack(old);
        });
        cameraStreamRef.current.addTrack(newTrack);
        if (!screenAudioMixerRef.current) {
          await syncCameraTrackToAllPeers('audio', newTrack);
        }
        showToast('Micrófono cambiado correctamente.');
      } else if (kind === 'videoInputId') {
        const newStream = await navigator.mediaDevices.getUserMedia({
          video: { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        const newTrack = newStream.getVideoTracks()[0];
        if (!newTrack) return;
        newTrack.enabled = camEnabled;
        if (!cameraStreamRef.current) cameraStreamRef.current = new MediaStream();
        cameraStreamRef.current.getVideoTracks().forEach((old) => {
          old.stop();
          cameraStreamRef.current?.removeTrack(old);
        });
        cameraStreamRef.current.addTrack(newTrack);
        setLocalCameraStream(new MediaStream(cameraStreamRef.current.getTracks()));
        await syncCameraTrackToAllPeers('video', newTrack);
        showToast('Cámara cambiada correctamente.');
      }
    } catch {
      showToast('No se pudo cambiar el dispositivo seleccionado.');
    }
  }

  // Open always-on-top Floating Companion Panel (Document PiP first, auxiliary window fallback)
  const openCompanionWindow = useCallback(
    async (silentIfBlocked = false): Promise<boolean> => {
      if (pipWindowRef.current && !pipWindowRef.current.closed) {
        try {
          pipWindowRef.current.focus();
        } catch {
          // Ignore focus error
        }
        return true;
      }

      const docPip = getDocumentPiPApi();
      if (docPip) {
        try {
          const win = await docPip.requestWindow({ width: 410, height: 640 });
          pipWindowRef.current = win;
          setPipWindow(win);
          return true;
        } catch {
          if (silentIfBlocked) return false;
        }
      }

      if (silentIfBlocked) return false;

      // Fallback auxiliary window for browsers without Document Picture-in-Picture
      try {
        const auxWin = window.open(
          '',
          'ica-floating-companion',
          'width=410,height=660,resizable=yes,scrollbars=no',
        );
        if (auxWin) {
          pipWindowRef.current = auxWin;
          setPipWindow(auxWin);
          return true;
        }
      } catch {
        // Blocked by browser/iframe popup policy
      }

      showToast(
        'Permite ventanas emergentes o usa Chrome/Edge para abrir el panel flotante sobre Word y otras apps.',
      );
      return false;
    },
    [showToast],
  );

  // Register Chrome Auto Document Picture-in-Picture (exact mechanism used by Google Meet)
  // When the teacher switches to Word or any external app while sharing, the floating panel opens automatically!
  useEffect(() => {
    if (!screenSharing || !('mediaSession' in navigator)) return;
    const mediaSession = navigator.mediaSession;
    try {
      mediaSession.setActionHandler(
        'enterpictureinpicture' as MediaSessionAction,
        () => {
          openCompanionWindow(true).catch(() => {});
        },
      );
    } catch {
      // Action not supported in this browser
    }

    return () => {
      try {
        mediaSession.setActionHandler('enterpictureinpicture' as MediaSessionAction, null);
      } catch {
        // Ignore cleanup error
      }
    };
  }, [openCompanionWindow, screenSharing]);

  // Toggle shared system/tab audio independently without touching teacher's microphone
  const handleToggleSharedAudio = useCallback(() => {
    const mixer = screenAudioMixerRef.current;
    if (!mixer) return;
    const next = !sharedAudioEnabled;
    mixer.screenGain.gain.value = next ? 1 : 0;
    mixer.screenAudioTrack.enabled = next;
    setSharedAudioEnabled(next);
    showToast(next ? 'Audio compartido activado.' : 'Audio compartido silenciado.');
  }, [sharedAudioEnabled, showToast]);

  // Stop screen sharing, close floating panel, clear annotations, and restore layout (camera stays live!)
  const stopScreenShare = useCallback(async () => {
    closeCompanionWindow();

    if (screenRawDisplayRef.current) {
      screenRawDisplayRef.current.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      screenRawDisplayRef.current = null;
    }

    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      screenStreamRef.current = null;
    }

    await syncScreenTrackToAllPeers(null, null);

    if (screenAudioMixerRef.current) {
      screenAudioMixerRef.current.track.stop();
      screenAudioMixerRef.current.ctx.close().catch(() => {});
      screenAudioMixerRef.current = null;
      const micTrack = cameraStreamRef.current?.getAudioTracks()[0] ?? null;
      await syncCameraTrackToAllPeers('audio', micTrack);
    }

    setLocalScreenStream(null);
    setScreenSharing(false);
    setDisplaySurface('unknown');
    setHasSharedAudio(false);
    setSharedAudioEnabled(true);
    setCaptureController(null);
    setAnnotationEnabled(false);
    setStageExpandedViewport(false);
    setAnnotations([]);
    setRemotePointers({});
    setLayoutMode(preShareLayoutModeRef.current);

    sendWs({ type: 'peer:media-state', screenSharing: false, screenStreamId: null });
    sendWs({ type: 'annotation:clear' });
  }, [closeCompanionWindow, sendWs, syncCameraTrackToAllPeers, syncScreenTrackToAllPeers]);

  // Start or switch Screen/Window/Tab Sharing with dual-track WebRTC (camera stays active!)
  const startOrSwitchScreenShare = useCallback(
    async (isSwitch = false) => {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        showToast('Tu navegador no admite compartir pantalla desde este dispositivo.');
        return;
      }

      try {
        const controller = createCaptureController();
        // Automatically bring the shared application (e.g. Word, PowerPoint, PDF) to the foreground!
        if (controller && typeof controller.setFocusBehavior === 'function') {
          try {
            controller.setFocusBehavior('focus-captured-surface');
          } catch {
            // Ignore if browser rejects focus behavior
          }
        }

        const displayOptions: DisplayMediaStreamOptions & {
          controller?: CaptureControllerApi;
          surfaceSwitching?: 'include' | 'exclude';
          selfBrowserSurface?: 'include' | 'exclude';
          systemAudio?: 'include' | 'exclude';
        } = {
          video: { frameRate: { ideal: 30 } },
          audio: true,
          surfaceSwitching: 'include',
          selfBrowserSurface: 'exclude',
          systemAudio: 'include',
        };
        if (controller) {
          displayOptions.controller = controller;
        }

        const displayStream = await navigator.mediaDevices.getDisplayMedia(displayOptions);
        const screenVideoTrack = displayStream.getVideoTracks()[0];
        if (!screenVideoTrack) return;

        // Clean up any previous share tracks if switching source seamlessly
        if (isSwitch) {
          if (screenRawDisplayRef.current) {
            screenRawDisplayRef.current.getTracks().forEach((t) => {
              t.onended = null;
              t.stop();
            });
          }
          if (screenAudioMixerRef.current) {
            screenAudioMixerRef.current.track.stop();
            screenAudioMixerRef.current.ctx.close().catch(() => {});
            screenAudioMixerRef.current = null;
          }
        } else {
          preShareLayoutModeRef.current = layoutMode;
        }

        const surface = detectDisplaySurface(screenVideoTrack);
        const dedicatedScreenStream = new MediaStream([screenVideoTrack]);

        screenRawDisplayRef.current = displayStream;
        screenStreamRef.current = dedicatedScreenStream;
        setCaptureController(controller);
        setDisplaySurface(surface);
        setLocalScreenStream(dedicatedScreenStream);
        setScreenSharing(true);

        // Send screen as a SECOND independent WebRTC video track — camera track is untouched!
        await syncScreenTrackToAllPeers(screenVideoTrack, dedicatedScreenStream);

        // Mix tab/system audio cleanly with microphone via GainNode so shared audio can be muted independently
        const screenAudioTrack = displayStream.getAudioTracks()[0] ?? null;
        if (screenAudioTrack) {
          try {
            const mixCtx = new AudioContext();
            const dest = mixCtx.createMediaStreamDestination();
            const screenSource = mixCtx.createMediaStreamSource(new MediaStream([screenAudioTrack]));
            const screenGain = mixCtx.createGain();
            screenGain.gain.value = 1;
            screenSource.connect(screenGain);
            screenGain.connect(dest);

            const micTrack = cameraStreamRef.current?.getAudioTracks()[0] ?? null;
            if (micTrack) {
              const micSource = mixCtx.createMediaStreamSource(new MediaStream([micTrack]));
              micSource.connect(dest);
            }

            const mixedTrack = dest.stream.getAudioTracks()[0];
            if (mixedTrack) {
              screenAudioMixerRef.current = {
                ctx: mixCtx,
                track: mixedTrack,
                screenGain,
                screenAudioTrack,
              };
              await syncCameraTrackToAllPeers('audio', mixedTrack);
              setHasSharedAudio(true);
              setSharedAudioEnabled(true);
            }
          } catch {
            await syncCameraTrackToAllPeers('audio', screenAudioTrack);
            setHasSharedAudio(true);
            setSharedAudioEnabled(true);
          }
        } else {
          const micTrack = cameraStreamRef.current?.getAudioTracks()[0] ?? null;
          if (isSwitch) {
            await syncCameraTrackToAllPeers('audio', micTrack);
          }
          setHasSharedAudio(false);
          setSharedAudioEnabled(true);
        }

        // Notify room of screenStreamId so every student immediately splits camera vs shared screen
        sendWs({
          type: 'peer:media-state',
          screenSharing: true,
          screenStreamId: dedicatedScreenStream.id,
        });

        // Clear old annotations when switching to a brand new document/window
        if (isSwitch) {
          setAnnotations([]);
          sendWs({ type: 'annotation:clear' });
        }

        // Try opening the floating always-on-top Document PiP right away (and Auto-PiP covers tab/window switches)
        if (!pipWindowRef.current || pipWindowRef.current.closed) {
          openCompanionWindow(true).catch(() => {});
        }

        showToast(
          screenAudioTrack
            ? 'Compartiendo con audio. Tu cámara sigue activa y el panel flotante te acompaña sobre tu documento.'
            : 'Compartiendo contenido. Tu cámara sigue activa; usa "Panel flotante" para anotar y ver a tus estudiantes sobre tu app.',
        );

        screenVideoTrack.onended = () => {
          stopScreenShare().catch(() => {});
        };
      } catch {
        // User cancelled browser share picker
      }
    },
    [
      layoutMode,
      openCompanionWindow,
      sendWs,
      showToast,
      stopScreenShare,
      syncCameraTrackToAllPeers,
      syncScreenTrackToAllPeers,
    ],
  );

  async function handleToggleScreenShare() {
    if (screenSharing) {
      await stopScreenShare();
      return;
    }
    await startOrSwitchScreenShare(false);
  }

  // Real-time Screen Annotation handlers
  const handleAddAnnotation = useCallback(
    (item: AnnotationItem) => {
      setAnnotations((prev) =>
        prev.some((existing) => existing.id === item.id) ? prev : [...prev, item],
      );
      sendWs({ type: 'annotation:add', item });
    },
    [sendWs],
  );

  const handleRemoveAnnotation = useCallback(
    (itemId: string) => {
      setAnnotations((prev) => prev.filter((item) => item.id !== itemId));
      sendWs({ type: 'annotation:remove', itemId });
    },
    [sendWs],
  );

  const handleClearAnnotations = useCallback(() => {
    setAnnotations([]);
    setRemotePointers({});
    sendWs({ type: 'annotation:clear' });
  }, [sendWs]);

  const handleAnnotationPointer = useCallback(
    (x: number, y: number, active: boolean, page?: number) => {
      sendWs({
        type: 'annotation:pointer',
        x,
        y,
        active,
        ...(typeof page === 'number' ? { page } : {}),
      });
    },
    [sendWs],
  );

  // Start local MP4 + M4A + recording.conf capture once Vídeos/Aula Virtual ICA/Grabaciones is authorized
  const startRecordingWithResolvedDir = useCallback(
    async (recordingsDir: DirectoryHandleLike, displayPath: string) => {
      resolvedRecordingsDirRef.current = { dir: recordingsDir, displayPath };
      try {
        const recorder = new LocalClassRecorder(getRecorderSnapshot);
        const { folderName } = await recorder.start();
        classRecorderRef.current = recorder;
        setIsRecording(true);
        showToast(
          `Grabación iniciada. Al finalizar se guardará automáticamente en "${displayPath}/${folderName}".`,
        );
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'No se pudo iniciar la grabación local en este navegador.',
        );
      }
    },
    [getRecorderSnapshot, showToast],
  );

  // Start / Stop Zoom-style Local Class Recording (strictly inside Vídeos/Aula Virtual ICA/Grabaciones)
  async function handleToggleRecording() {
    if (!isHost || savingRecording) return;

    if (isRecording) {
      showToast('Finalizando grabación y guardando video.mp4, audio.m4a y recording.conf...');
      await stopRecording(true);
      return;
    }

    const access = await inspectRecordingsAccess();

    if (access.state === 'unsupported') {
      showToast(access.reason);
      return;
    }

    if (access.state === 'ready') {
      await startRecordingWithResolvedDir(access.recordingsDir, access.displayPath);
      return;
    }

    // Bring main classroom window forward if triggered from floating PiP panel
    try {
      window.focus();
    } catch {
      // Ignore focus error
    }

    if (access.state === 'needs-first-setup') {
      setRecordingAuthModal({ mode: 'first-setup' });
      return;
    }

    setRecordingAuthModal({
      mode: 'reauth',
      savedHandle: access.savedHandle,
      displayPath: access.displayPath,
    });
  }

  async function handleConfirmRecordingAuthorization() {
    if (!recordingAuthModal) return;

    if (recordingAuthModal.mode === 'first-setup') {
      const result = await authorizeInitialVideosDirectory();
      if (result.status === 'authorized' && result.recordingsDir && result.displayPath) {
        setRecordingAuthModal(null);
        await startRecordingWithResolvedDir(result.recordingsDir, result.displayPath);
        return;
      }
      if (result.status === 'cancelled') {
        setRecordingAuthModal(null);
        showToast(result.message ?? 'Autorización cancelada. La grabación no se inició.');
        return;
      }
      setRecordingAuthModal({
        mode: 'first-setup',
        notice:
          result.message ??
          'No se pudo autorizar el acceso a Vídeos/Aula Virtual ICA/Grabaciones.',
      });
      return;
    }

    // Re-authorize already saved handle WITHOUT asking the teacher to pick a location again
    const reauth = await reauthorizeSavedRecordingsDirectory(recordingAuthModal.savedHandle);
    if (reauth.status === 'authorized' && reauth.recordingsDir && reauth.displayPath) {
      setRecordingAuthModal(null);
      await startRecordingWithResolvedDir(reauth.recordingsDir, reauth.displayPath);
      return;
    }
    if (reauth.status === 'missing-folder') {
      setRecordingAuthModal({
        mode: 'first-setup',
        notice: reauth.message,
      });
      return;
    }
    setRecordingAuthModal(null);
    showToast(reauth.message ?? 'Autorización cancelada. La grabación no se inició.');
  }

  // Reactions, Effects, Additional Status, Hand Raise & Be Right Back ("Vuelvo enseguida")
  function handleToggleHand() {
    const next = !handRaised;
    setHandRaised(next);
    sendWs({ type: 'peer:hand-raise', handRaised: next });
  }

  function handleToggleAway() {
    const next = !away;
    setAway(next);
    sendWs({ type: 'peer:away', away: next });
  }

  function handleToggleAdditionalReaction(key: AdditionalReactionKey) {
    const next = activeStatusReaction === key ? null : key;
    setActiveStatusReaction(next);
    sendWs({ type: 'peer:status-reaction', statusReaction: next });
  }

  function handleSendStandardReaction(key: StandardReactionKey) {
    sendWs({ type: 'reaction:send', category: 'reaction', key });
  }

  function handleSendEffectReaction(key: EffectReactionKey) {
    sendWs({ type: 'reaction:send', category: 'effect', key });
  }

  function handleToggleReactionsMenu() {
    if (reactionsMenuOpen) {
      setReactionsMenuOpen(false);
      return;
    }
    const rect = reactionsBtnRef.current?.getBoundingClientRect() ?? null;
    setReactionsAnchorRect(rect);
    setReactionsMenuOpen(true);
  }

  // Whiteboard sync handlers
  function handleToggleWhiteboard() {
    const next = !whiteboardOpen;
    setWhiteboardOpen(next);
    sendWs({ type: 'whiteboard:toggle', open: next });
  }

  function handleAddWhiteboardItem(item: WhiteboardItem) {
    setWhiteboardItems((prev) =>
      prev.some((existing) => existing.id === item.id) ? prev : [...prev, item],
    );
    sendWs({ type: 'whiteboard:add', item });
  }

  function handleUndoWhiteboardItem(itemId: string) {
    setWhiteboardItems((prev) => prev.filter((item) => item.id !== itemId));
    sendWs({ type: 'whiteboard:undo', itemId });
  }

  function handleClearWhiteboard() {
    setWhiteboardItems([]);
    sendWs({ type: 'whiteboard:clear' });
  }

  // Pin / Focus logic
  function handleTogglePin(peerId: string) {
    if (isHost) {
      const nextPin = serverPinnedPeerId === peerId ? null : peerId;
      setServerPinnedPeerId(nextPin);
      sendWs({ type: 'host:pin-peer', targetPeerId: nextPin ?? '' });
      if (nextPin) setLayoutMode('focused');
    } else {
      const nextPin = localPinnedPeerId === peerId ? null : peerId;
      setLocalPinnedPeerId(nextPin);
      if (nextPin) setLayoutMode('focused');
    }
  }

  function openPanel(tab: SidePanelTab) {
    if (sidePanelOpen && sidePanelTab === tab) {
      setSidePanelOpen(false);
    } else {
      setSidePanelTab(tab);
      setSidePanelOpen(true);
      if (tab === 'chat') setUnreadChatCount(0);
    }
  }

  async function handleLeaveSelf() {
    let savedNotice = 'Has salido de la videollamada.';
    if (isHost && classRecorderRef.current?.isActive()) {
      const result = await stopRecording(false);
      if (result) {
        savedNotice = `Has salido de la videollamada. Grabación guardada en "${result.fullDisplayPath}".`;
      }
    }
    intentionalCloseRef.current = true;
    cleanupAllLocalMedia();
    wsRef.current?.close();
    onExit(savedNotice);
  }

  async function handleEndForAll() {
    if (!isHost) return;
    let savedNotice = 'Has finalizado la clase para todos los participantes.';
    if (classRecorderRef.current?.isActive()) {
      const result = await stopRecording(false);
      if (result) {
        savedNotice = `Clase finalizada. Grabación guardada automáticamente en "${result.fullDisplayPath}" (video.mp4, audio.m4a y recording.conf).`;
      }
    }
    sendWs({ type: 'host:end-room' });
    intentionalCloseRef.current = true;
    window.setTimeout(() => {
      cleanupAllLocalMedia();
      onExit(savedNotice);
    }, 250);
  }

  async function handleCopyRoomCode() {
    try {
      await navigator.clipboard.writeText(buildRoomShareUrl(config.roomCode));
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setCopiedCode(false);
    }
  }

  // Active screen sharer (either local user or remote peer)
  const activeSharer = useMemo(() => {
    if (screenSharing) {
      return participants.find((p) => p.id === selfId) ?? null;
    }
    return participants.find((p) => p.screenSharing) ?? null;
  }, [participants, screenSharing, selfId]);

  const activeScreenStream = useMemo(() => {
    if (!activeSharer) return null;
    if (activeSharer.id === selfId) return localScreenStream;
    return remoteScreenStreams[activeSharer.id] ?? null;
  }, [activeSharer, localScreenStream, remoteScreenStreams, selfId]);

  // Order participants with Docente first so cameras stay consistently organized in vertical strips
  const orderedParticipants = useMemo(() => {
    return [...participants].sort((a, b) => {
      if (a.role === 'host' && b.role !== 'host') return -1;
      if (b.role === 'host' && a.role !== 'host') return 1;
      if (a.id === selfId) return -1;
      if (b.id === selfId) return 1;
      return a.joinedAt - b.joinedAt;
    });
  }, [participants, selfId]);

  // Determine featured participant for Focused view
  const effectivePinnedId = localPinnedPeerId ?? serverPinnedPeerId;

  const featuredParticipant = useMemo(() => {
    if (participants.length === 0) return null;
    if (effectivePinnedId) {
      const pinned = participants.find((p) => p.id === effectivePinnedId);
      if (pinned) return pinned;
    }
    const hostPeer = participants.find((p) => p.role === 'host');
    return hostPeer ?? participants[0];
  }, [effectivePinnedId, participants]);

  // Smart responsive grid classes for 1..7 participants
  function getGridColsClass(count: number): string {
    if (count <= 1) return 'grid-cols-1 max-w-4xl mx-auto';
    if (count === 2) return 'grid-cols-1 md:grid-cols-2';
    if (count <= 4) return 'grid-cols-1 sm:grid-cols-2';
    return 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3';
  }

  // STUDENT WAITING ROOM SCREEN
  if (connectionState === 'waiting') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#061121] text-[#f8fafc] px-4 py-10">
        <div className="w-full max-w-lg rounded-2xl bg-[#0a1a30] border border-[#172d4a] p-8 text-center space-y-6">
          <div className="flex justify-center">
            <IcaLogo className="h-14 w-auto" />
          </div>
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#e7c77f]">Sala de espera · {config.roomCode}</p>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#f8fafc]">
              {config.courseName}
            </h1>
            <p className="text-sm text-[#b4c5dc] leading-relaxed">
              Hemos avisado al docente que estás aquí. En unos instantes te dará acceso al aula en
              vivo.
            </p>
          </div>

          <div className="border-t border-[#172d4a] pt-5 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleToggleMic}
              className={`h-11 px-4 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                micEnabled
                  ? 'bg-[#0d1f38] border-[#1c3556] text-[#f8fafc]'
                  : 'bg-rose-950/80 border-rose-800 text-rose-200'
              }`}
            >
              {micEnabled ? <Mic className="w-4 h-4 text-[#e7c77f]" /> : <MicOff className="w-4 h-4" />}
              <span>{micEnabled ? 'Micrófono listo' : 'Silenciado'}</span>
            </button>
            <button
              type="button"
              onClick={handleToggleCam}
              className={`h-11 px-4 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                camEnabled
                  ? 'bg-[#0d1f38] border-[#1c3556] text-[#f8fafc]'
                  : 'bg-rose-950/80 border-rose-800 text-rose-200'
              }`}
            >
              {camEnabled ? <Video className="w-4 h-4 text-[#e7c77f]" /> : <VideoOff className="w-4 h-4" />}
              <span>{camEnabled ? 'Cámara lista' : 'Cámara apagada'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleLeaveSelf}
            className="text-xs font-medium text-[#9db2cb] hover:text-[#f8fafc] underline underline-offset-4 cursor-pointer"
          >
            Cancelar y volver al inicio
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#061121] text-[#f8fafc]">
      {/* TOP CLASSROOM BAR */}
      <header className="h-14 sm:h-15 shrink-0 border-b border-[#172d4a] bg-[#061121] px-3 sm:px-5 flex items-center justify-between gap-3">
        {/* Left: ICA Logo + Course name + copyable room code */}
        <div className="flex items-center gap-3 min-w-0">
          <IcaLogo className="h-8 w-auto" />
          <div className="min-w-0 flex items-center gap-2.5">
            <h1 className="font-display text-sm sm:text-base font-semibold text-[#f8fafc] truncate max-w-[140px] sm:max-w-[240px]">
              {config.courseName}
            </h1>
            <button
              type="button"
              onClick={handleCopyRoomCode}
              title="Copiar enlace de invitación"
              className="hidden sm:inline-flex items-center gap-1.5 text-xs text-[#9db2cb] hover:text-[#e7c77f] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{config.roomCode}</span>
              {copiedCode ? (
                <Check className="w-3.5 h-3.5 text-[#e7c77f]" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5 opacity-75" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Center: Discrete quick links to BibliotICA & theVINCIMentor */}
        <nav
          aria-label="Accesos rápidos de Idiomas con Alex"
          className="hidden md:flex items-center gap-6 text-xs font-medium text-[#9db2cb]"
        >
          {ICA_PLATFORM_LINKS.map((link) => (
            <a
              key={link.label}
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:text-[#e7c77f] transition-colors whitespace-nowrap shrink-0 py-1"
            >
              <span>{link.label}</span>
              <ExternalLink className="w-3 h-3 opacity-70" aria-hidden="true" />
            </a>
          ))}
        </nav>

        {/* Right: Recording timer (when active), class timer, and layout switch */}
        <div className="flex items-center gap-3 shrink-0">
          {isRecording && (
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-300 whitespace-nowrap">
              <Circle className="w-2.5 h-2.5 fill-rose-500 text-rose-500" aria-hidden="true" />
              <span className="tabular-nums">REC {formatDuration(recordingSeconds)}</span>
            </div>
          )}

          <span className="hidden sm:inline text-xs text-[#9db2cb] font-mono tabular-nums whitespace-nowrap">
            {connectionState === 'reconnecting'
              ? 'Reconectando...'
              : formatDuration(elapsedSeconds)}
          </span>

          {!whiteboardOpen && !activeSharer && (
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0a1a30] border border-[#172d4a]">
              <button
                type="button"
                onClick={() => setLayoutMode('grid')}
                title="Vista en cuadrícula"
                aria-label="Vista en cuadrícula"
                className={`h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  layoutMode === 'grid'
                    ? 'bg-[#0d1f38] text-[#e7c77f]'
                    : 'text-[#9db2cb] hover:text-[#f8fafc]'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden lg:inline">Cuadrícula</span>
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('focused')}
                title="Vista enfocada"
                aria-label="Vista enfocada"
                className={`h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  layoutMode === 'focused'
                    ? 'bg-[#0d1f38] text-[#e7c77f]'
                    : 'text-[#9db2cb] hover:text-[#f8fafc]'
                }`}
              >
                <PictureInPicture2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden lg:inline">Enfocada</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* MAIN STAGE + COLLAPSIBLE SIDE PANEL */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Real-time animated reactions & effects overlay visible to all participants */}
        <ClassroomReactionsOverlay reactions={liveReactions} />

        {/* Toast notification */}
        {toast && (
          <div
            role="status"
            className="absolute top-3 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-xl bg-[#0d1f38]/95 border border-[#e7c77f]/50 text-xs sm:text-sm text-[#f8fafc] shadow-lg max-w-[90%] text-center"
          >
            {toast.text}
          </div>
        )}

        {/* Waiting student alert banner for teacher when panel is closed */}
        {isHost && waitingList.length > 0 && (!sidePanelOpen || sidePanelTab !== 'participants') && (
          <div className="absolute top-3 right-3 z-30 rounded-xl bg-[#0d1f38] border border-[#e7c77f]/60 px-4 py-2.5 shadow-lg flex items-center gap-3">
            <span className="text-xs font-medium text-[#f8fafc]">
              {waitingList.length === 1
                ? `${waitingList[0].name} espera para entrar`
                : `${waitingList.length} estudiantes en sala de espera`}
            </span>
            <button
              type="button"
              onClick={() => {
                setSidePanelTab('participants');
                setSidePanelOpen(true);
              }}
              className="px-2.5 py-1 rounded-md bg-[#e7c77f] hover:bg-[#f1d89b] text-[#061121] text-xs font-semibold transition-colors cursor-pointer"
            >
              Ver sala
            </button>
          </div>
        )}

        {/* VIDEO, SCREEN SHARE & WHITEBOARD WORKSPACE */}
        <main className="flex-1 min-w-0 min-h-0 p-3 sm:p-4 flex flex-col overflow-hidden">
          {whiteboardOpen ? (
            /* Whiteboard primary stage + participant camera strip */
            <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3 overflow-hidden">
              <div className="flex-1 min-h-[280px] min-w-0">
                <CollaborativeWhiteboard
                  items={whiteboardItems}
                  selfId={selfId}
                  isHost={isHost}
                  onAddItem={handleAddWhiteboardItem}
                  onUndoItem={handleUndoWhiteboardItem}
                  onClearBoard={handleClearWhiteboard}
                  onCloseBoard={handleToggleWhiteboard}
                />
              </div>

              <div className="h-32 lg:h-full lg:w-60 shrink-0 flex lg:flex-col gap-2.5 overflow-x-auto lg:overflow-y-auto">
                {orderedParticipants.map((p) => (
                  <div key={p.id} className="w-44 lg:w-full h-full lg:h-36 shrink-0">
                    <VideoTile
                      participant={p}
                      stream={
                        p.id === selfId ? localCameraStream : (remoteCameraStreams[p.id] ?? null)
                      }
                      isLocal={p.id === selfId}
                      isPinned={effectivePinnedId === p.id}
                      canHostControl={isHost}
                      audioOutputId={prefs.audioOutputId}
                      onTogglePin={handleTogglePin}
                      onHostMute={(id) => sendWs({ type: 'host:mute-peer', targetPeerId: id })}
                      onHostLowerHand={(id) => sendWs({ type: 'host:lower-hand', targetPeerId: id })}
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : activeSharer ? (
            /* Dedicated Screen Share Stage + Always-visible vertical camera column (Docente + Estudiantes) */
            <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3 overflow-hidden">
              <div className="flex-1 min-h-0 min-w-0">
                <ScreenShareStage
                  sharer={activeSharer}
                  stream={activeScreenStream}
                  isLocalSharer={activeSharer.id === selfId}
                  displaySurface={displaySurface}
                  companionOpen={Boolean(pipWindow && !pipWindow.closed)}
                  annotationEnabled={annotationEnabled}
                  expandedViewport={stageExpandedViewport}
                  annotations={annotations}
                  remotePointers={remotePointers}
                  selfId={selfId}
                  isHost={isHost}
                  hasSharedAudio={hasSharedAudio}
                  sharedAudioEnabled={sharedAudioEnabled}
                  captureController={captureController}
                  onToggleAnnotation={() => setAnnotationEnabled((v) => !v)}
                  onToggleExpandedViewport={() => setStageExpandedViewport((v) => !v)}
                  onAddAnnotation={handleAddAnnotation}
                  onRemoveAnnotation={handleRemoveAnnotation}
                  onClearAnnotations={handleClearAnnotations}
                  onAnnotationPointer={handleAnnotationPointer}
                  onOpenCompanion={() => {
                    openCompanionWindow(false).catch(() => {});
                  }}
                  onSwitchSource={() => {
                    startOrSwitchScreenShare(true).catch(() => {});
                  }}
                  onToggleSharedAudio={handleToggleSharedAudio}
                  onStopSharing={() => {
                    stopScreenShare().catch(() => {});
                  }}
                />
              </div>

              <div className="h-32 lg:h-full lg:w-64 shrink-0 flex lg:flex-col gap-2.5 overflow-x-auto lg:overflow-y-auto">
                {orderedParticipants.map((p) => (
                  <div key={p.id} className="w-44 lg:w-full h-full lg:h-40 shrink-0">
                    <VideoTile
                      participant={p}
                      stream={
                        p.id === selfId ? localCameraStream : (remoteCameraStreams[p.id] ?? null)
                      }
                      isLocal={p.id === selfId}
                      isPinned={effectivePinnedId === p.id}
                      canHostControl={isHost}
                      audioOutputId={prefs.audioOutputId}
                      onTogglePin={handleTogglePin}
                      onHostMute={(id) => sendWs({ type: 'host:mute-peer', targetPeerId: id })}
                      onHostLowerHand={(id) => sendWs({ type: 'host:lower-hand', targetPeerId: id })}
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : layoutMode === 'focused' && featuredParticipant ? (
            /* Focused speaker layout */
            <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3 overflow-hidden">
              <div className="flex-1 min-h-0 min-w-0">
                <VideoTile
                  participant={featuredParticipant}
                  stream={
                    featuredParticipant.id === selfId
                      ? localCameraStream
                      : (remoteCameraStreams[featuredParticipant.id] ?? null)
                  }
                  isLocal={featuredParticipant.id === selfId}
                  isPinned={effectivePinnedId === featuredParticipant.id}
                  isFeatured
                  canHostControl={isHost}
                  audioOutputId={prefs.audioOutputId}
                  onTogglePin={handleTogglePin}
                  onHostMute={(id) => sendWs({ type: 'host:mute-peer', targetPeerId: id })}
                  onHostLowerHand={(id) => sendWs({ type: 'host:lower-hand', targetPeerId: id })}
                />
              </div>

              {participants.length > 1 && (
                <div className="h-32 lg:h-full lg:w-64 shrink-0 flex lg:flex-col gap-2.5 overflow-x-auto lg:overflow-y-auto">
                  {orderedParticipants
                    .filter((p) => p.id !== featuredParticipant.id)
                    .map((p) => (
                      <div key={p.id} className="w-44 lg:w-full h-full lg:h-40 shrink-0">
                        <VideoTile
                          participant={p}
                          stream={
                            p.id === selfId ? localCameraStream : (remoteCameraStreams[p.id] ?? null)
                          }
                          isLocal={p.id === selfId}
                          isPinned={effectivePinnedId === p.id}
                          canHostControl={isHost}
                          audioOutputId={prefs.audioOutputId}
                          onTogglePin={handleTogglePin}
                          onHostMute={(id) => sendWs({ type: 'host:mute-peer', targetPeerId: id })}
                          onHostLowerHand={(id) =>
                            sendWs({ type: 'host:lower-hand', targetPeerId: id })
                          }
                        />
                      </div>
                    ))}
                </div>
              )}
            </div>
          ) : (
            /* Balanced grid layout for up to 7 participants */
            <div
              className={`flex-1 min-h-0 w-full grid gap-3 auto-rows-fr ${getGridColsClass(
                participants.length,
              )}`}
            >
              {orderedParticipants.map((p) => (
                <VideoTile
                  key={p.id}
                  participant={p}
                  stream={p.id === selfId ? localCameraStream : (remoteCameraStreams[p.id] ?? null)}
                  isLocal={p.id === selfId}
                  isPinned={effectivePinnedId === p.id}
                  canHostControl={isHost}
                  audioOutputId={prefs.audioOutputId}
                  onTogglePin={handleTogglePin}
                  onHostMute={(id) => sendWs({ type: 'host:mute-peer', targetPeerId: id })}
                  onHostLowerHand={(id) => sendWs({ type: 'host:lower-hand', targetPeerId: id })}
                />
              ))}
            </div>
          )}
        </main>

        {/* COLLAPSIBLE SIDE PANEL (Chat / Grupo & Sala de Espera / Asistencia) */}
        {sidePanelOpen && (
          <ClassroomSidePanel
            activeTab={sidePanelTab}
            onSelectTab={setSidePanelTab}
            onClose={() => setSidePanelOpen(false)}
            courseName={config.courseName}
            roomCode={config.roomCode}
            selfId={selfId}
            isHost={isHost}
            waitingRoomEnabled={waitingRoomEnabled}
            participants={participants}
            waitingList={waitingList}
            messages={messages}
            attendance={attendance}
            pinnedPeerId={effectivePinnedId}
            onSendMessage={(text) =>
              sendWs({ type: 'chat:send', id: crypto.randomUUID(), text })
            }
            onAdmitWaiting={(waitingId) => sendWs({ type: 'host:admit', waitingId })}
            onRejectWaiting={(waitingId) => sendWs({ type: 'host:reject', waitingId })}
            onToggleWaitingRoom={(enabled) =>
              sendWs({ type: 'host:toggle-waiting-room', enabled })
            }
            onMutePeer={(targetPeerId) => sendWs({ type: 'host:mute-peer', targetPeerId })}
            onMuteAll={() => sendWs({ type: 'host:mute-all' })}
            onLowerHand={(targetPeerId) => sendWs({ type: 'host:lower-hand', targetPeerId })}
            onTogglePin={handleTogglePin}
          />
        )}
      </div>

      {/* BOTTOM CONTROL DOCK */}
      <footer className="shrink-0 border-t border-[#172d4a] bg-[#09172b] px-2 sm:px-5 py-2.5">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 overflow-x-auto">
          {/* Primary Media Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleMic}
              aria-label={micEnabled ? 'Silenciar micrófono' : 'Activar micrófono'}
              className={`h-11 px-3 sm:px-4 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                micEnabled
                  ? 'bg-[#0d1f38] hover:bg-[#142a4a] border-[#1c3556] text-[#f8fafc]'
                  : 'bg-rose-950/90 hover:bg-rose-900 border-rose-700/80 text-rose-100'
              }`}
            >
              {micEnabled ? (
                <Mic className="w-4 h-4 text-[#e7c77f]" aria-hidden="true" />
              ) : (
                <MicOff className="w-4 h-4" aria-hidden="true" />
              )}
              <span className="hidden md:inline">{micEnabled ? 'Micrófono' : 'Silenciado'}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleCam}
              aria-label={camEnabled ? 'Apagar cámara' : 'Encender cámara'}
              className={`h-11 px-3 sm:px-4 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                camEnabled
                  ? 'bg-[#0d1f38] hover:bg-[#142a4a] border-[#1c3556] text-[#f8fafc]'
                  : 'bg-rose-950/90 hover:bg-rose-900 border-rose-700/80 text-rose-100'
              }`}
            >
              {camEnabled ? (
                <Video className="w-4 h-4 text-[#e7c77f]" aria-hidden="true" />
              ) : (
                <VideoOff className="w-4 h-4" aria-hidden="true" />
              )}
              <span className="hidden md:inline">{camEnabled ? 'Cámara' : 'Apagada'}</span>
            </button>

            <button
              type="button"
              onClick={() => setDeviceModalOpen(true)}
              title="Seleccionar micrófono, cámara y altavoces"
              aria-label="Configurar dispositivos de audio y video"
              className="h-11 w-11 rounded-xl bg-[#0a1a30] hover:bg-[#0d1f38] border border-[#172d4a] text-[#b4c5dc] hover:text-[#f8fafc] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <Settings2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Interactive Teaching & Participation Tools */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">

            <button
              type="button"
              onClick={handleToggleScreenShare}
              title="Compartir ventana, pestaña o pantalla (con audio del sistema)"
              className={`h-11 px-3 sm:px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                screenSharing
                  ? 'bg-[#e7c77f] text-[#061121] border-[#e7c77f]'
                  : 'bg-[#0a1a30] hover:bg-[#0d1f38] border-[#172d4a] text-[#f8fafc]'
              }`}
            >
              {screenSharing ? (
                <MonitorOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <MonitorUp className="w-4 h-4 text-[#e7c77f]" aria-hidden="true" />
              )}
              <span className="hidden xl:inline">
                {screenSharing ? 'Dejar de compartir' : 'Compartir pantalla'}
              </span>
            </button>

            {screenSharing && hasSharedAudio && (
              <button
                type="button"
                onClick={handleToggleSharedAudio}
                title={
                  sharedAudioEnabled
                    ? 'Silenciar audio compartido'
                    : 'Activar audio compartido'
                }
                className={`h-11 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  sharedAudioEnabled
                    ? 'bg-[#0a1a30] hover:bg-[#0d1f38] border-[#1c3556] text-[#e7c77f]'
                    : 'bg-rose-950/90 hover:bg-rose-900 border-rose-700/80 text-rose-100'
                }`}
              >
                {sharedAudioEnabled ? (
                  <Volume2 className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <VolumeX className="w-4 h-4" aria-hidden="true" />
                )}
                <span className="hidden xl:inline">
                  {sharedAudioEnabled ? 'Audio compartido' : 'Audio silenciado'}
                </span>
              </button>
            )}

            {screenSharing && (
              <button
                type="button"
                onClick={() => {
                  openCompanionWindow(false).catch(() => {});
                }}
                title="Abrir panel flotante sobre Word, PDF u otras ventanas"
                className={`h-11 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  pipWindow && !pipWindow.closed
                    ? 'bg-[#0d1f38] border-[#e7c77f]/60 text-[#e7c77f]'
                    : 'bg-[#0a1a30] hover:bg-[#0d1f38] border-[#172d4a] text-[#f8fafc]'
                }`}
              >
                <PictureInPicture2 className="w-4 h-4 text-[#e7c77f]" aria-hidden="true" />
                <span className="hidden xl:inline">Panel flotante</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleWhiteboard}
              title="Abrir o cerrar pizarra colaborativa"
              className={`h-11 px-3 sm:px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                whiteboardOpen
                  ? 'bg-[#e7c77f] text-[#061121] border-[#e7c77f]'
                  : 'bg-[#0a1a30] hover:bg-[#0d1f38] border-[#172d4a] text-[#f8fafc]'
              }`}
            >
              <PenTool className="w-4 h-4" aria-hidden="true" />
              <span className="hidden xl:inline">Pizarra</span>
            </button>

            <button
              ref={reactionsBtnRef}
              type="button"
              data-reactions-trigger="true"
              aria-haspopup="dialog"
              aria-expanded={reactionsMenuOpen}
              onClick={handleToggleReactionsMenu}
              title="Reacciones, efectos, levantar la mano y vuelvo enseguida"
              className={`h-11 px-3 sm:px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                reactionsMenuOpen || handRaised || away || activeStatusReaction
                  ? 'bg-[#e7c77f] text-[#061121] border-[#e7c77f]'
                  : 'bg-[#0a1a30] hover:bg-[#0d1f38] border-[#172d4a] text-[#f8fafc]'
              }`}
            >
              <SmilePlus className="w-4 h-4" aria-hidden="true" />
              <span className="hidden xl:inline">Reacciones</span>
              <ChevronUp
                className={`w-3.5 h-3.5 transition-transform ${
                  reactionsMenuOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {isHost && (
              <button
                type="button"
                disabled={savingRecording}
                onClick={() => {
                  handleToggleRecording().catch(() => {});
                }}
                title={
                  savingRecording
                    ? 'Guardando carpeta de grabación...'
                    : isRecording
                      ? 'Detener y guardar grabación local (video.mp4, audio.m4a, recording.conf)'
                      : 'Grabar clase localmente (MP4 + M4A + recording.conf)'
                }
                className={`h-11 px-3 sm:px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
                  isRecording
                    ? 'bg-rose-950 border-rose-600 text-rose-100 hover:bg-rose-900'
                    : 'bg-[#0a1a30] hover:bg-[#0d1f38] border-[#172d4a] text-[#f8fafc]'
                }`}
              >
                {isRecording ? (
                  <Square className="w-3.5 h-3.5 fill-rose-400 text-rose-400" aria-hidden="true" />
                ) : (
                  <Circle className="w-3.5 h-3.5 fill-rose-500 text-rose-500" aria-hidden="true" />
                )}
                <span className="hidden lg:inline">
                  {savingRecording
                    ? 'Guardando...'
                    : isRecording
                      ? 'Detener grabación'
                      : 'Grabar clase'}
                </span>
              </button>
            )}
          </div>

          {/* Right: Panels & Leave / End */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openPanel('chat')}
              aria-label="Abrir chat"
              className={`relative h-11 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sidePanelOpen && sidePanelTab === 'chat'
                  ? 'bg-[#0d1f38] border-[#e7c77f]/60 text-[#e7c77f]'
                  : 'bg-[#0a1a30] hover:bg-[#0d1f38] border-[#172d4a] text-[#f8fafc]'
              }`}
            >
              <MessageSquare className="w-4 h-4" aria-hidden="true" />
              <span className="hidden lg:inline">Chat</span>
              {unreadChatCount > 0 && (
                <span className="text-[#e7c77f] font-mono tabular-nums">({unreadChatCount})</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => openPanel('participants')}
              aria-label="Ver participantes y sala de espera"
              className={`h-11 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sidePanelOpen && sidePanelTab === 'participants'
                  ? 'bg-[#0d1f38] border-[#e7c77f]/60 text-[#e7c77f]'
                  : 'bg-[#0a1a30] hover:bg-[#0d1f38] border-[#172d4a] text-[#f8fafc]'
              }`}
            >
              <Users className="w-4 h-4" aria-hidden="true" />
              <span className="tabular-nums">{participants.length}</span>
              {isHost && waitingList.length > 0 && (
                <span className="text-[#e7c77f] tabular-nums">+{waitingList.length}</span>
              )}
            </button>

            {isHost && (
              <button
                type="button"
                onClick={() => openPanel('attendance')}
                title="Lista de asistencia"
                aria-label="Ver lista de asistencia"
                className={`hidden sm:inline-flex h-11 px-3 rounded-xl border text-xs font-semibold items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  sidePanelOpen && sidePanelTab === 'attendance'
                    ? 'bg-[#0d1f38] border-[#e7c77f]/60 text-[#e7c77f]'
                    : 'bg-[#0a1a30] hover:bg-[#0d1f38] border-[#172d4a] text-[#f8fafc]'
                }`}
              >
                <ClipboardList className="w-4 h-4" aria-hidden="true" />
                <span className="hidden xl:inline">Asistencia</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => (isHost ? setLeaveConfirmOpen(true) : handleLeaveSelf())}
              aria-label={isHost ? 'Finalizar o salir de la clase' : 'Salir de la clase'}
              className="h-11 px-3.5 sm:px-4 rounded-xl bg-rose-700 hover:bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">{isHost ? 'Finalizar' : 'Salir'}</span>
            </button>
          </div>
        </div>
      </footer>

      {/* Always-on-top Floating Companion Panel over Word / PDF / external apps */}
      {screenSharing && pipWindow && !pipWindow.closed && (
        <FloatingCompanionPanel
          pipWindow={pipWindow}
          courseName={config.courseName}
          selfId={selfId}
          isHost={isHost}
          participants={participants}
          waitingList={waitingList}
          messages={messages}
          localCameraStream={localCameraStream}
          remoteCameraStreams={remoteCameraStreams}
          micEnabled={micEnabled}
          camEnabled={camEnabled}
          hasSharedAudio={hasSharedAudio}
          sharedAudioEnabled={sharedAudioEnabled}
          whiteboardOpen={whiteboardOpen}
          isRecording={isRecording}
          recordingSeconds={recordingSeconds}
          onToggleMic={handleToggleMic}
          onToggleCam={handleToggleCam}
          onToggleSharedAudio={handleToggleSharedAudio}
          onToggleWhiteboard={handleToggleWhiteboard}
          onToggleRecording={() => {
            handleToggleRecording().catch(() => {});
          }}
          onSwitchSource={() => {
            startOrSwitchScreenShare(true).catch(() => {});
          }}
          onStopSharing={() => {
            stopScreenShare().catch(() => {});
          }}
          onEndClass={() => {
            handleEndForAll().catch(() => {});
          }}
          onSendMessage={(text) =>
            sendWs({ type: 'chat:send', id: crypto.randomUUID(), text })
          }
          onAdmitWaiting={(waitingId) => sendWs({ type: 'host:admit', waitingId })}
          onRejectWaiting={(waitingId) => sendWs({ type: 'host:reject', waitingId })}
          onMutePeer={(targetPeerId) => sendWs({ type: 'host:mute-peer', targetPeerId })}
          onMuteAll={() => sendWs({ type: 'host:mute-all' })}
          onFocusMainWindow={() => {
            try {
              window.focus();
            } catch {
              // Ignore focus error
            }
          }}
          onFocusAndAnnotate={() => {
            setAnnotationEnabled(true);
            setStageExpandedViewport(true);
            try {
              window.focus();
            } catch {
              // Ignore focus error
            }
          }}
          onClose={closeCompanionWindow}
        />
      )}

      {/* Device settings modal */}
      <DeviceSettingsModal
        open={deviceModalOpen}
        preferences={prefs}
        onClose={() => setDeviceModalOpen(false)}
        onChangeDevice={handleChangeDevice}
      />

      {/* Host Leave / End Class confirmation modal */}
      {leaveConfirmOpen && isHost && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="end-class-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#0a1a30] border border-[#1c3556] p-6 space-y-5 shadow-2xl">
            <div className="space-y-1.5">
              <h2 id="end-class-title" className="font-display text-xl font-semibold text-[#f8fafc]">
                Finalizar sesión del aula
              </h2>
              <p className="text-sm text-[#9db2cb] leading-relaxed">
                Puedes finalizar la clase para todos los estudiantes conectados o salir solo tú
                dejando el aula abierta.
              </p>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                disabled={savingRecording}
                onClick={() => {
                  handleEndForAll().catch(() => {});
                }}
                className="w-full py-3 px-4 rounded-xl bg-rose-700 hover:bg-rose-600 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <PhoneOff className="w-4 h-4" aria-hidden="true" />
                <span>
                  {savingRecording ? 'Guardando grabación...' : 'Finalizar clase para todos'}
                </span>
              </button>

              <button
                type="button"
                disabled={savingRecording}
                onClick={() => {
                  handleLeaveSelf().catch(() => {});
                }}
                className="w-full py-3 px-4 rounded-xl bg-[#0d1f38] hover:bg-[#142a4a] border border-[#1c3556] text-[#f8fafc] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <LogOut className="w-4 h-4 text-[#e7c77f]" aria-hidden="true" />
                <span>Salir solo yo</span>
              </button>

              <button
                type="button"
                disabled={savingRecording}
                onClick={() => setLeaveConfirmOpen(false)}
                className="w-full py-2.5 px-4 rounded-xl text-sm font-medium text-[#9db2cb] hover:text-[#f8fafc] transition-colors cursor-pointer disabled:opacity-60"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* First-time setup / Re-authorization modal for Vídeos/Aula Virtual ICA/Grabaciones */}
      {recordingAuthModal && isHost && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="recording-auth-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#0a1a30] border border-[#1c3556] p-6 space-y-5 shadow-2xl">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#e7c77f]">
                <FolderOpen className="w-4 h-4" aria-hidden="true" />
                <span>
                  {recordingAuthModal.mode === 'first-setup'
                    ? 'Configuración única de grabaciones'
                    : 'Permiso requerido por el navegador'}
                </span>
              </div>
              <h2
                id="recording-auth-title"
                className="font-display text-xl font-semibold text-[#f8fafc]"
              >
                {recordingAuthModal.mode === 'first-setup'
                  ? 'Autorizar carpeta Vídeos'
                  : 'Reautorizar carpeta de grabaciones'}
              </h2>
              {recordingAuthModal.mode === 'first-setup' ? (
                <p className="text-sm text-[#b4c5dc] leading-relaxed">
                  Aula Virtual ICA creará automáticamente{' '}
                  <span className="font-semibold text-[#f8fafc]">
                    {DEFAULT_RECORDINGS_DISPLAY_PATH}
                  </span>{' '}
                  y guardará allí cada clase en su propia subcarpeta (video.mp4, audio.m4a y
                  recording.conf) sin volver a pedirte ubicación.
                </p>
              ) : (
                <p className="text-sm text-[#b4c5dc] leading-relaxed">
                  Tu navegador no conservó el permiso de acceso para{' '}
                  <span className="font-semibold text-[#f8fafc]">
                    {recordingAuthModal.displayPath}
                  </span>
                  . Autoriza nuevamente el acceso para iniciar la grabación sin volver a elegir
                  carpeta.
                </p>
              )}

              {recordingAuthModal.notice && (
                <p className="text-xs text-rose-300 bg-rose-950/60 border border-rose-800/70 rounded-lg px-3 py-2 leading-relaxed">
                  {recordingAuthModal.notice}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  handleConfirmRecordingAuthorization().catch(() => {});
                }}
                className="w-full py-3 px-4 rounded-xl bg-[#e7c77f] hover:bg-[#f1d89b] text-[#061121] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <FolderOpen className="w-4 h-4" aria-hidden="true" />
                <span>
                  {recordingAuthModal.mode === 'first-setup'
                    ? 'Autorizar carpeta Vídeos y grabar'
                    : 'Autorizar acceso y grabar'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setRecordingAuthModal(null);
                  showToast('Autorización cancelada. La grabación no se inició.');
                }}
                className="w-full py-2.5 px-4 rounded-xl text-sm font-medium text-[#9db2cb] hover:text-[#f8fafc] transition-colors cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Zoom-style Reactions Popover Menu (Efectos, Reacciones, Adicionales, Mano, Vuelvo enseguida) */}
      <ReactionsMenu
        open={reactionsMenuOpen}
        anchorRect={reactionsAnchorRect}
        handRaised={handRaised}
        away={away}
        activeStatusReaction={activeStatusReaction}
        onSendEffect={handleSendEffectReaction}
        onSendReaction={handleSendStandardReaction}
        onToggleAdditional={handleToggleAdditionalReaction}
        onToggleHand={handleToggleHand}
        onToggleAway={handleToggleAway}
        onClose={() => setReactionsMenuOpen(false)}
      />
    </div>
  );
}
