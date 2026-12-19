import CloseIcon from "@mui/icons-material/Close";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import MicIcon from "@mui/icons-material/Mic";
import MicOffIcon from "@mui/icons-material/MicOff";
import VideocamIcon from "@mui/icons-material/Videocam";
import VideocamOffIcon from "@mui/icons-material/VideocamOff";
import VolumeUpIcon from "@mui/icons-material/VolumeUp";
import api from "../utils/app.js";
import {
  ConnectionQuality,
  LogLevel,
  Room,
  RoomEvent,
  ScreenSharePresets,
  Track,
  VideoPresets,
  setLogLevel,
} from "livekit-client";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import io from "socket.io-client";
import ChatDrawer from "../components/video/ChatDrawer";
import ControlDock from "../components/video/ControlDock";
import HostControlsDrawer from "../components/video/HostControlsDrawer";
import PeopleDrawer from "../components/video/PeopleDrawer";
import VideoStage from "../components/video/VideoStage";
import { PinSvgIcon } from "../components/video/VideoTileHelpers";
import { getInitials } from "../components/video/videoUtils";
import AuthContext from "../contexts/AuthContext";
import server from "../environment";
import "./VideoMeet.css";

import { Suspense, lazy } from "react";
const CodeArena = lazy(() => import("../components/video/CodeArena"));


// Silence verbose info logs; only print warnings and errors
setLogLevel(LogLevel.warn);

const TILES_PER_PAGE = 8; // 1 Local + 8 Remote = 9 tiles per page (3x3 grid)
const MAX_SIDEBAR_TILES = 6;

const mapConnectionQuality = (q) => {
  if (q === ConnectionQuality.Excellent) return "excellent";
  if (q === ConnectionQuality.Good) return "good";
  if (q === ConnectionQuality.Poor) return "poor";
  if (q === ConnectionQuality.Lost) return "lost";
  return "good";
};

const formatCountdown = (scheduledAt) => {
  if (!scheduledAt) return "";
  const diff = new Date(scheduledAt).getTime() - Date.now();
  if (diff <= 5 * 60 * 1000) return "";
  const hrs = Math.floor(diff / (1000 * 60 * 60));
  const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  const secs = Math.floor((diff % (1000 * 60)) / 1000);
  return `${String(hrs).padStart(2, "0")}h ${String(mins).padStart(
    2,
    "0",
  )}m ${String(secs).padStart(2, "0")}s`;
};

const REJOIN_GRACE_MS = 2 * 60 * 1000;

const getRoomCodeFromPath = () => {
  const parts = window.location.pathname.split("/").filter(Boolean);
  return parts[parts.length - 1] || "room";
};

const getRejoinKey = (code) => `nexus_active_call_${code}`;

const readRejoinState = (code) => {
  try {
    const raw = sessionStorage.getItem(getRejoinKey(code));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.leftAt && Date.now() - parsed.leftAt > REJOIN_GRACE_MS) {
      sessionStorage.removeItem(getRejoinKey(code));
      return null;
    }
    return parsed?.active ? parsed : null;
  } catch {
    return null;
  }
};

const saveRejoinState = (code, data) => {
  try {
    sessionStorage.setItem(
      getRejoinKey(code),
      JSON.stringify({ ...data, active: true }),
    );
  } catch {
    // Ignore storage errors
  }
};

const clearRejoinState = (code) => {
  try {
    sessionStorage.removeItem(getRejoinKey(code));
  } catch {
    // Ignore storage errors
  }
};

export default function VideoMeetComponent() {
  const navigate = useNavigate();
  const location = useLocation();
  const { userData } = useContext(AuthContext);

  const [isCodeMode, setIsCodeMode] = useState(false);
  const [isCodeMinimized, setIsCodeMinimized] = useState(false);
  const [codePermissions, setCodePermissions] = useState({
    allowGuestWrite: false,
    allowGuestRun: false,
  });

  // Socket & LiveKit Room Refs
  const socketRef = useRef(null);
  const socketIdRef = useRef(null);
  const [socketId, setSocketId] = useState(null);
  const lkRoomRef = useRef(null);
  const lobbyPreviewStreamRef = useRef(null);
  const localVideoref = useRef(null);
  const audioContainerRef = useRef(null);

  const [rejoinSnapshot] = useState(() =>
    readRejoinState(getRoomCodeFromPath()),
  );
  const inCallRef = useRef(false);
  const [rejoining, setRejoining] = useState(Boolean(rejoinSnapshot));

  const [customUsername, setCustomUsername] = useState(
    rejoinSnapshot?.name ?? null,
  );
  const username =
    customUsername !== null
      ? customUsername
      : userData?.name || localStorage.getItem("userName") || "";
  const [askForUsername, setAskForUsername] = useState(!rejoinSnapshot);

  const [waitingForApproval, setWaitingForApproval] = useState(false);
  const [deniedMessage, setDeniedMessage] = useState("");
  const [mediaNotice, setMediaNotice] = useState("");
  const [lobbyPreviewStream, setLobbyPreviewStream] = useState(null);

  // Media Hardware & Device States
  const [video, setVideo] = useState(
    rejoinSnapshot ? Boolean(rejoinSnapshot.video) : true,
  );
  const [audio, setAudio] = useState(
    rejoinSnapshot ? Boolean(rejoinSnapshot.audio) : true,
  );
  const [videoAvailable, setVideoAvailable] = useState(true);
  const [audioAvailable, setAudioAvailable] = useState(true);
  const [screen, setScreen] = useState(false);
  const [screenAvailable] = useState(() =>
    Boolean(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia),
  );
  const [devices, setDevices] = useState({
    audioinput: [],
    videoinput: [],
    audiooutput: [],
  });
  const [selectedDevices, setSelectedDevices] = useState({
    audioinput: "",
    videoinput: "",
    audiooutput: "",
  });
  const [showDeviceMenu, setShowDeviceMenu] = useState(false);

  // LiveKit Track & Telemetry States
  const [localLkVideoTrack, setLocalLkVideoTrack] = useState(null);
  const [remoteTracksBySocketId, setRemoteTracksBySocketId] = useState({});
  const [activeSpeakers, setActiveSpeakers] = useState([]);
  const [connectionQualities, setConnectionQualities] = useState({});
  const [audioBlocked, setAudioBlocked] = useState(false);

  // Pin / Spotlight & Pagination State
  const [pinnedTileId, setPinnedTileId] = useState(null);
  const [fitContain, setFitContain] = useState(true);
  const [galleryPage, setGalleryPage] = useState(0);
  const lastAutoPinnedPresenterRef = useRef(null);

  // Room & Organizer State
  const [isOrganizer, setIsOrganizer] = useState(
    Boolean(location.state?.isNewMeeting),
  );
  const [organizerSocketId, setOrganizerSocketId] = useState(null);
  const [participants, setParticipants] = useState([]);
  const [waitingList, setWaitingList] = useState([]);
  const [permissions, setPermissions] = useState({
    allowMic: true,
    allowCam: true,
    allowScreen: true,
    chatMode: "everyone",
    waitingRoomEnabled: true,
  });

  // Side Panels, Modals & Notifications
  const [activeSidePanel, setActiveSidePanel] = useState(null);
  const [messages, setMessages] = useState([]);
  const [chatTarget, setChatTarget] = useState("everyone");
  const [newMessages, setNewMessages] = useState(0);
  const [toastMessage, setToastMessage] = useState("");
  const [modalNotice, setModalNotice] = useState(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [showEndModal, setShowEndModal] = useState(false);
  const [showLobbyDevices, setShowLobbyDevices] = useState(false);

  const [meetingTitle, setMeetingTitle] = useState("NexusMeet Session");
  const [scheduledInfo, setScheduledInfo] = useState(null);
  const [meetingClosedInfo, setMeetingClosedInfo] = useState(null);
  const [countdownText, setCountdownText] = useState("");

  // Stable refs for memoized callbacks & keyboard shortcuts
  const audioRef = useRef(audio);
  const videoRef = useRef(video);
  const screenRef = useRef(screen);
  const isOrganizerRef = useRef(isOrganizer);
  const permissionsRef = useRef(permissions);
  const selectedDevicesRef = useRef(selectedDevices);
  const organizerSocketIdRef = useRef(organizerSocketId);
  const chatTargetRef = useRef(chatTarget);
  const usernameRef = useRef(username);
  const activeSidePanelRef = useRef(activeSidePanel);
  const toastTimerRef = useRef(null);

  useEffect(() => {
    audioRef.current = audio;
  }, [audio]);
  useEffect(() => {
    videoRef.current = video;
  }, [video]);
  useEffect(() => {
    screenRef.current = screen;
  }, [screen]);
  useEffect(() => {
    isOrganizerRef.current = isOrganizer;
  }, [isOrganizer]);
  useEffect(() => {
    permissionsRef.current = permissions;
  }, [permissions]);
  useEffect(() => {
    selectedDevicesRef.current = selectedDevices;
  }, [selectedDevices]);
  useEffect(() => {
    organizerSocketIdRef.current = organizerSocketId;
  }, [organizerSocketId]);
  useEffect(() => {
    chatTargetRef.current = chatTarget;
  }, [chatTarget]);
  useEffect(() => {
    usernameRef.current = username;
  }, [username]);
  useEffect(() => {
    activeSidePanelRef.current = activeSidePanel;
  }, [activeSidePanel]);

  const getRoomCode = useCallback(() => {
    const parts = window.location.pathname.split("/").filter(Boolean);
    return parts[parts.length - 1] || "room";
  }, []);

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? "" : prev));
    }, 4000);
  }, []);

  const stopLobbyPreviewStream = useCallback(() => {
    if (lobbyPreviewStreamRef.current) {
      lobbyPreviewStreamRef.current.getTracks().forEach((t) => t.stop());
      lobbyPreviewStreamRef.current = null;
    }
    setLobbyPreviewStream(null);
  }, []);

  // Fetch Meeting Metadata on Mount
  useEffect(() => {
    let cancelled = false;
    const code = getRoomCode();
    api
      .get(`/api/meeting/details/${encodeURIComponent(code)}`)
      .then((res) => {
        if (cancelled) return;
        if (res.data?.title) setMeetingTitle(res.data.title);
        if (res.data?.status === "completed") {
          stopLobbyPreviewStream();
          setMeetingClosedInfo({
            reason: "completed",
            title: res.data.title || "Meeting Ended",
            message:
              res.data.message ||
              "This meeting has already ended and can no longer be joined.",
          });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.response?.status === 404 && !location.state?.isNewMeeting) {
          stopLobbyPreviewStream();
          setMeetingClosedInfo({
            reason: "invalid",
            title: "Invalid Meeting Link",
            message:
              err.response?.data?.message ||
              "This meeting link is invalid or does not exist.",
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Auto-Pin Presenter When Screen Sharing Starts
  useEffect(() => {
    const remotePresenter = participants.find(
      (p) => p.screen && p.socketId !== socketIdRef.current,
    );
    const localPresenter = participants.find(
      (p) => p.screen && p.socketId === socketIdRef.current,
    );
    const activePresenter = remotePresenter || localPresenter;

    if (activePresenter) {
      const targetId =
        activePresenter.socketId === socketIdRef.current
          ? "local"
          : activePresenter.socketId;

      if (lastAutoPinnedPresenterRef.current !== targetId) {
        lastAutoPinnedPresenterRef.current = targetId;
        setPinnedTileId(targetId);
        setFitContain(true);
      }
    } else if (lastAutoPinnedPresenterRef.current) {
      const prevId = lastAutoPinnedPresenterRef.current;
      lastAutoPinnedPresenterRef.current = null;
      setPinnedTileId((curr) => (curr === prevId ? null : curr));
    }
  }, [participants]);

  const refreshMediaDevices = useCallback(async () => {
    try {
      const [mics, cams, speakers] = await Promise.all([
        Room.getLocalDevices("audioinput").catch(() => []),
        Room.getLocalDevices("videoinput").catch(() => []),
        Room.getLocalDevices("audiooutput").catch(() => []),
      ]);
      setDevices({
        audioinput: mics,
        videoinput: cams,
        audiooutput: speakers,
      });
      setSelectedDevices((prev) => ({
        audioinput: prev.audioinput || mics[0]?.deviceId || "",
        videoinput: prev.videoinput || cams[0]?.deviceId || "",
        audiooutput: prev.audiooutput || speakers[0]?.deviceId || "",
      }));
    } catch {
      // Ignore enumeration issues
    }
  }, []);

  const initLobbyPreview = useCallback(
    async (overrideCamId, overrideMicId) => {
      setMediaNotice("");
      stopLobbyPreviewStream();

      const videoConstraint = overrideCamId
        ? {
            deviceId: { exact: overrideCamId },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          }
        : { width: { ideal: 1280 }, height: { ideal: 720 } };
      const audioConstraint = overrideMicId
        ? { deviceId: { exact: overrideMicId } }
        : true;

      try {
        const preview = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: audioConstraint,
        });
        setVideoAvailable(true);
        setAudioAvailable(true);
        setVideo(true);
        setAudio(true);
        lobbyPreviewStreamRef.current = preview;
        setLobbyPreviewStream(preview);
        if (localVideoref.current) {
          localVideoref.current.srcObject = preview;
        }
        await refreshMediaDevices();
      } catch (err) {
        const isDenied =
          err?.name === "NotAllowedError" ||
          err?.name === "PermissionDeniedError";

        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({
            video: false,
            audio: audioConstraint,
          });
          setVideoAvailable(false);
          setVideo(false);
          setAudioAvailable(true);
          setAudio(true);
          lobbyPreviewStreamRef.current = audioOnly;
          setLobbyPreviewStream(audioOnly);
          setMediaNotice(
            isDenied
              ? "Camera access was denied. Audio-only mode is active; allow camera permission in your browser settings if needed."
              : "No camera detected. Joining with microphone audio only.",
          );
          await refreshMediaDevices();
        } catch (audioErr) {
          const audioDenied =
            audioErr?.name === "NotAllowedError" ||
            audioErr?.name === "PermissionDeniedError";
          setVideoAvailable(false);
          setAudioAvailable(false);
          setVideo(false);
          setAudio(false);
          setMediaNotice(
            isDenied || audioDenied
              ? "Camera and microphone permissions are blocked. Allow access in your browser address bar and click Retry, or join as a viewer."
              : "No camera or microphone detected. You can still join to watch and chat.",
          );
        }
      }
    },
    [refreshMediaDevices, stopLobbyPreviewStream],
  );

  // Initialize Local Camera & Microphone Preview for Pre-Join Lobby
  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled && !rejoinSnapshot) {
        initLobbyPreview();
      }
    });

    return () => {
      cancelled = true;
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      stopLobbyPreviewStream();
      if (lkRoomRef.current) {
        lkRoomRef.current.removeAllListeners();
        lkRoomRef.current.disconnect();
        lkRoomRef.current = null;
      }
      if (socketRef.current) {
        socketRef.current.removeAllListeners();
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      if (audioContainerRef.current) {
        audioContainerRef.current.innerHTML = "";
      }
    };
  }, [initLobbyPreview, stopLobbyPreviewStream]);

  // Keep local lobby video tag synced when stream/preview mounts
  useEffect(() => {
    if (
      askForUsername &&
      localVideoref.current &&
      lobbyPreviewStreamRef.current
    ) {
      if (localVideoref.current.srcObject !== lobbyPreviewStreamRef.current) {
        localVideoref.current.srcObject = lobbyPreviewStreamRef.current;
      }
    }
  }, [askForUsername, video]);

  // Refresh local user's active LiveKit video track (ScreenShare takes priority over Camera)
  const syncLocalLkTrack = useCallback((roomInstance) => {
    const r = roomInstance || lkRoomRef.current;
    if (!r || !r.localParticipant) return;

    const screenPub = r.localParticipant.getTrackPublication(
      Track.Source.ScreenShare,
    );
    const camPub = r.localParticipant.getTrackPublication(Track.Source.Camera);

    if (screenPub?.track && !screenPub.isMuted) {
      setLocalLkVideoTrack(screenPub.track);
    } else if (camPub?.track && !camPub.isMuted) {
      setLocalLkVideoTrack(camPub.track);
    } else {
      setLocalLkVideoTrack(null);
    }
  }, []);

  // Refresh a remote participant's video track in state
  const syncRemoteParticipantTracks = useCallback((remoteParticipant) => {
    if (!remoteParticipant) return;
    const sid = remoteParticipant.identity;

    const screenPub = remoteParticipant.getTrackPublication(
      Track.Source.ScreenShare,
    );
    const camPub = remoteParticipant.getTrackPublication(Track.Source.Camera);

    const activeTrack =
      (screenPub?.track && !screenPub.isMuted ? screenPub.track : null) ||
      (camPub?.track && !camPub.isMuted ? camPub.track : null);

    setRemoteTracksBySocketId((prev) => {
      if (prev[sid] === (activeTrack || null)) return prev;
      return {
        ...prev,
        [sid]: activeTrack || null,
      };
    });
  }, []);

  const attachAudioTrackOnce = useCallback((track, trackSid) => {
    const container = audioContainerRef.current;
    if (!container || !track) return;
    const sid = trackSid || track.sid;
    if (sid && container.querySelector(`[data-lk-track-sid="${sid}"]`)) {
      return;
    }
    const audioEl = track.attach();
    if (sid) audioEl.setAttribute("data-lk-track-sid", sid);
    container.appendChild(audioEl);
    audioEl.play().catch(() => {});
  }, []);

  // Connect to LiveKit SFU with AdaptiveStream, Dynacast, VP8 Simulcast & Balanced Degradation
  const connectToLiveKitSFU = useCallback(
    async (livekitUrl, livekitToken, initialAudio, initialVideo) => {
      if (!livekitUrl || !livekitToken) {
        showToast(
          "Video media service is temporarily unavailable. Please try again shortly.",
        );
        return;
      }

      stopLobbyPreviewStream();

      if (lkRoomRef.current) {
        await lkRoomRef.current.disconnect();
        lkRoomRef.current = null;
      }

      const selDevices = selectedDevicesRef.current;
      const room = new Room({
        adaptiveStream: { pixelDensity: "screen" },
        dynacast: true,
        videoCaptureDefaults: {
          facingMode: "user",
          resolution: VideoPresets.h720.resolution,
          ...(selDevices.videoinput ? { deviceId: selDevices.videoinput } : {}),
        },
        audioCaptureDefaults: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          ...(selDevices.audioinput ? { deviceId: selDevices.audioinput } : {}),
        },
        publishDefaults: {
          // VP8 + balanced degradation avoids OpenH264 software FPS stalls while maintaining HD ramp
          videoCodec: "vp8",
          backupCodec: true,
          simulcast: true,
          videoEncoding: {
            maxBitrate: 1_500_000,
            maxFramerate: 30,
          },
          videoSimulcastLayers: [VideoPresets.h540, VideoPresets.h360],
          screenShareEncoding: ScreenSharePresets.h1080fps30.encoding,
          screenShareSimulcastLayers: [VideoPresets.h720],
          degradationPreference: "balanced",
          dtx: true,
          red: true,
        },
      });

      lkRoomRef.current = room;

      room
        .on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
          if (track.kind === Track.Kind.Audio) {
            attachAudioTrackOnce(track, publication?.trackSid);
          } else if (track.kind === Track.Kind.Video) {
            syncRemoteParticipantTracks(participant);
          }
        })
        .on(RoomEvent.TrackUnsubscribed, (track, publication, participant) => {
          track.detach().forEach((el) => el.remove());
          if (track.kind === Track.Kind.Video) {
            syncRemoteParticipantTracks(participant);
          }
        })
        .on(RoomEvent.TrackMuted, (publication, participant) => {
          if (participant.identity === room.localParticipant.identity) {
            syncLocalLkTrack(room);
          } else {
            syncRemoteParticipantTracks(participant);
          }
        })
        .on(RoomEvent.TrackUnmuted, (publication, participant) => {
          if (participant.identity === room.localParticipant.identity) {
            syncLocalLkTrack(room);
          } else {
            syncRemoteParticipantTracks(participant);
          }
        })
        .on(RoomEvent.LocalTrackPublished, () => {
          syncLocalLkTrack(room);
        })
        .on(RoomEvent.LocalTrackUnpublished, (publication) => {
          if (publication.source === Track.Source.ScreenShare) {
            setScreen(false);
            setPinnedTileId((prev) => (prev === "local" ? null : prev));
            socketRef.current?.emit("media-state-change", { screen: false });
          }
          syncLocalLkTrack(room);
        })
        .on(RoomEvent.ParticipantDisconnected, (participant) => {
          setRemoteTracksBySocketId((prev) => {
            if (!(participant.identity in prev)) return prev;
            const next = { ...prev };
            delete next[participant.identity];
            return next;
          });
          setConnectionQualities((prev) => {
            if (!(participant.identity in prev)) return prev;
            const next = { ...prev };
            delete next[participant.identity];
            return next;
          });
        })
        .on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
          const nextIds = speakers.map((s) => s.identity).sort();
          setActiveSpeakers((prev) => {
            if (
              prev.length === nextIds.length &&
              prev.every((id, idx) => id === nextIds[idx])
            ) {
              return prev;
            }
            return nextIds;
          });
        })
        .on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
          const key =
            participant.identity === room.localParticipant.identity
              ? "local"
              : participant.identity;
          const mapped = mapConnectionQuality(quality);
          setConnectionQualities((prev) =>
            prev[key] === mapped ? prev : { ...prev, [key]: mapped },
          );
        })
        .on(RoomEvent.AudioPlaybackStatusChanged, () => {
          setAudioBlocked(!room.canPlaybackAudio);
        })
        .on(RoomEvent.Reconnecting, () => {
          showToast("Network interrupted. Reconnecting to media server...");
        })
        .on(RoomEvent.Reconnected, () => {
          showToast("Media connection restored.");
        });

      try {
        await room.connect(livekitUrl, livekitToken);
        setAudioBlocked(!room.canPlaybackAudio);

        if (selDevices.audiooutput) {
          room
            .switchActiveDevice("audiooutput", selDevices.audiooutput)
            .catch(() => {});
        }

        // Sync any already-present remote participants in the SFU room
        room.remoteParticipants.forEach((p) => {
          syncRemoteParticipantTracks(p);
          p.audioTrackPublications.forEach((pub) => {
            if (pub.track) {
              attachAudioTrackOnce(pub.track, pub.trackSid);
            }
          });
        });

        // Publish mic & camera in parallel to minimize join-to-first-frame latency
        const publishTasks = [];
        if (initialAudio && audioAvailable) {
          publishTasks.push(
            room.localParticipant.setMicrophoneEnabled(true).catch(() => {
              setAudio(false);
              socketRef.current?.emit("media-state-change", { audio: false });
            }),
          );
        }
        if (initialVideo && videoAvailable) {
          publishTasks.push(
            room.localParticipant.setCameraEnabled(true).catch(() => {
              setVideo(false);
              showToast(
                "Camera is in use by another application; joined with audio.",
              );
              socketRef.current?.emit("media-state-change", { video: false });
            }),
          );
        }

        await Promise.allSettled(publishTasks);
        syncLocalLkTrack(room);
        refreshMediaDevices();
      } catch (err) {
        console.error("LiveKit SFU connection error:", err);
        showToast("Failed to connect to media server. Check your network.");
      }
    },
    [
      attachAudioTrackOnce,
      audioAvailable,
      refreshMediaDevices,
      showToast,
      stopLobbyPreviewStream,
      syncLocalLkTrack,
      syncRemoteParticipantTracks,
      videoAvailable,
    ],
  );

  // Optimistic Mic Toggle (<16ms UI feedback, clean revert on error)
  const handleToggleAudio = useCallback(
    async (forcedState) => {
      const nextAudio =
        typeof forcedState === "boolean" ? forcedState : !audioRef.current;

      if (
        nextAudio &&
        !isOrganizerRef.current &&
        !permissionsRef.current.allowMic
      ) {
        showToast("Microphone is locked by the Organizer.");
        return;
      }

      const prevAudio = audioRef.current;
      setAudio(nextAudio);
      socketRef.current?.emit("media-state-change", { audio: nextAudio });

      if (lkRoomRef.current?.localParticipant) {
        try {
          await lkRoomRef.current.localParticipant.setMicrophoneEnabled(
            nextAudio,
          );
        } catch (e) {
          console.error("Mic toggle error:", e);
          setAudio(prevAudio);
          socketRef.current?.emit("media-state-change", { audio: prevAudio });
          showToast("Microphone could not be toggled.");
        }
      } else if (lobbyPreviewStreamRef.current) {
        lobbyPreviewStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = nextAudio;
        });
      }
    },
    [showToast],
  );

  // Optimistic Camera Toggle (<16ms UI feedback, clean revert on error)
  const handleToggleVideo = useCallback(
    async (forcedState) => {
      const nextVideo =
        typeof forcedState === "boolean" ? forcedState : !videoRef.current;

      if (
        nextVideo &&
        !isOrganizerRef.current &&
        !permissionsRef.current.allowCam
      ) {
        showToast("Camera is locked by the Organizer.");
        return;
      }

      const prevVideo = videoRef.current;
      setVideo(nextVideo);
      socketRef.current?.emit("media-state-change", { video: nextVideo });

      if (lkRoomRef.current?.localParticipant) {
        try {
          await lkRoomRef.current.localParticipant.setCameraEnabled(nextVideo);
          setVideoAvailable(true);
          syncLocalLkTrack(lkRoomRef.current);
        } catch (e) {
          console.error("Camera toggle error:", e);
          setVideo(prevVideo);
          socketRef.current?.emit("media-state-change", { video: prevVideo });
          showToast("Camera is unavailable or locked by another window.");
        }
      } else if (lobbyPreviewStreamRef.current) {
        lobbyPreviewStreamRef.current.getVideoTracks().forEach((t) => {
          t.enabled = nextVideo;
        });
      }
    },
    [showToast, syncLocalLkTrack],
  );

  // Toggle Screen Share via LiveKit SFU
  const handleToggleScreen = useCallback(
    async (forcedOff = false) => {
      const nextScreen = forcedOff ? false : !screenRef.current;

      if (
        nextScreen &&
        !isOrganizerRef.current &&
        !permissionsRef.current.allowScreen
      ) {
        showToast("Screen sharing is disabled by the Organizer.");
        return;
      }

      if (!lkRoomRef.current?.localParticipant) return;

      try {
        await lkRoomRef.current.localParticipant.setScreenShareEnabled(
          nextScreen,
          { audio: true },
        );
        setScreen(nextScreen);
        if (nextScreen) {
          setPinnedTileId("local");
          setFitContain(true);
        } else {
          setPinnedTileId((prev) => (prev === "local" ? null : prev));
        }
        syncLocalLkTrack(lkRoomRef.current);
        socketRef.current?.emit("media-state-change", { screen: nextScreen });
      } catch (err) {
        console.error("Screen share cancelled or failed:", err);
        setScreen(false);
      }
    },
    [showToast, syncLocalLkTrack],
  );

  // 4. Toggle handler wrapped in useCallback:
  const handleToggleCodeMode = useCallback(() => {
    if (isOrganizer) {
      socketRef.current?.emit("code:toggle-mode", {
        roomId: getRoomCode(),
        isOpen: !isCodeMode,
      });
      return;
    }

    // Participant: can only hide/show locally while Host's Code Arena is active
    if (isCodeMode) {
      setIsCodeMinimized((prev) => !prev);
    } else {
      showToast("Only the Organizer can open Code Arena for the room.");
    }
  }, [isOrganizer, isCodeMode]);

  const showCodeArena = isCodeMode && !isCodeMinimized;

  const handleUpdateCodePermissions = useCallback((patch) => {
    socketRef.current?.emit("code:host-settings", {
      roomId: getRoomCode(),
      ...patch,
    });
  }, []);

  const handleSwitchDevice = useCallback(
    async (kind, deviceId) => {
      setSelectedDevices((prev) => ({ ...prev, [kind]: deviceId }));
      if (lkRoomRef.current) {
        try {
          await lkRoomRef.current.switchActiveDevice(kind, deviceId);
          showToast(
            `${
              kind === "audioinput"
                ? "Microphone"
                : kind === "videoinput"
                  ? "Camera"
                  : "Speaker"
            } updated.`,
          );
        } catch (err) {
          console.error("Device switch error:", err);
          showToast("Failed to switch media device.");
        }
      } else if (kind === "videoinput" || kind === "audioinput") {
        const nextCam =
          kind === "videoinput"
            ? deviceId
            : selectedDevicesRef.current.videoinput;
        const nextMic =
          kind === "audioinput"
            ? deviceId
            : selectedDevicesRef.current.audioinput;
        await initLobbyPreview(nextCam, nextMic);
      }
    },
    [initLobbyPreview, showToast],
  );

  const disconnectMediaAndSocket = useCallback(async () => {
    stopLobbyPreviewStream();
    if (lkRoomRef.current) {
      lkRoomRef.current.removeAllListeners();
      await lkRoomRef.current.disconnect().catch(() => {});
      lkRoomRef.current = null;
    }
    if (socketRef.current) {
      socketRef.current.removeAllListeners();
      socketRef.current.disconnect();
      socketRef.current = null;
    }
    if (audioContainerRef.current) {
      audioContainerRef.current.innerHTML = "";
    }
  }, [stopLobbyPreviewStream]);

  const handleLeaveOnly = useCallback(async () => {
    inCallRef.current = false;
    clearRejoinState(getRoomCode());
    const token = localStorage.getItem("token");
    try {
      await disconnectMediaAndSocket();
    } catch (e) {
      console.error(e);
    }
    navigate(token ? "/home" : "/");
  }, [disconnectMediaAndSocket, getRoomCode, navigate]);

  const handleEndMeetingForAll = useCallback(() => {
    inCallRef.current = false;
    clearRejoinState(getRoomCode());
    localStorage.removeItem("nexus_scheduled_meetings");
    localStorage.removeItem("nexus_scheduled_meetings_v2");

    if (socketRef.current?.connected && isOrganizerRef.current) {
      socketRef.current.emit("host-moderate-participant", {
        targetSocketId: null,
        action: "end-meeting-for-all",
      });
    } else {
      handleLeaveOnly();
    }
  }, [getRoomCode, handleLeaveOnly]);

  const handleControlDockEndClick = useCallback(() => {
    if (isOrganizerRef.current) {
      setShowEndModal(true);
    } else {
      handleLeaveOnly();
    }
  }, [handleLeaveOnly]);

  // Connect to Socket.IO Control Plane
  const connectToSocketServer = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.removeAllListeners();
      socketRef.current.disconnect();
      socketRef.current = null;
    }

    setConnecting(true);
    setDeniedMessage("");

    socketRef.current = io(server, {
      secure: server.startsWith("https"),
      transports: ["websocket", "polling"],
      reconnectionAttempts: 5,
      reconnectionDelay: 1200,
      timeout: 8000,
    });

    socketRef.current.on("connect_error", (err) => {
      console.error("Socket connection error:", err.message);
      inCallRef.current = false;
      clearRejoinState(getRoomCode());
      setRejoining(false);
      setAskForUsername(true);
      setConnecting(false);
      setDeniedMessage(
        "Cannot reach the meeting server right now. Check your internet connection and try again.",
      );
      if (socketRef.current) {
        socketRef.current.removeAllListeners();
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    });

    socketRef.current.on("connect", () => {
      setConnecting(false);
      socketIdRef.current = socketRef.current.id;
      setSocketId(socketRef.current.id);
      const userKey =
        userData?.username ||
        localStorage.getItem("userName") ||
        usernameRef.current.trim();

      socketRef.current.emit("request-join-call", {
        path: window.location.href,
        name: usernameRef.current.trim() || "Participant",
        userKey,
        token: localStorage.getItem("token") || null,
        isNewMeeting: Boolean(location.state?.isNewMeeting),
        audio: audioRef.current,
        video: videoRef.current,
      });
    });

    socketRef.current.on("meeting-not-started", (info) => {
      inCallRef.current = false;
      clearRejoinState(getRoomCode());
      setRejoining(false);
      setWaitingForApproval(false);
      setAskForUsername(false);
      setScheduledInfo(info);
      setCountdownText(formatCountdown(info?.scheduledAt));
      socketRef.current?.disconnect();
    });

    socketRef.current.on("waiting-for-host", () => {
      setRejoining(false);
      setWaitingForApproval(true);
      setAskForUsername(false);
    });

    socketRef.current.on("join-denied", ({ message: msg }) => {
      inCallRef.current = false;
      clearRejoinState(getRoomCode());
      setRejoining(false);
      setWaitingForApproval(false);
      setAskForUsername(true);
      setDeniedMessage(
        msg || "The Organizer declined your request to join this meeting.",
      );
      socketRef.current?.disconnect();
    });

    socketRef.current.on("join-accepted", async (payload) => {
      socketRef.current?.emit("code:get-mode", { roomId: getRoomCode() });
      setRejoining(false);
      setWaitingForApproval(false);
      setAskForUsername(false);
      setIsOrganizer(Boolean(payload.isOrganizer));
      setOrganizerSocketId(payload.organizerSocketId);

      let initialMic = audioRef.current;
      let initialCam = videoRef.current;

      if (payload.permissions) {
        setPermissions(payload.permissions);
        if (!payload.isOrganizer) {
          if (!payload.permissions.allowMic) {
            initialMic = false;
            setAudio(false);
          }
          if (!payload.permissions.allowCam) {
            initialCam = false;
            setVideo(false);
          }
        }
      }

      inCallRef.current = true;
      saveRejoinState(getRoomCode(), {
        name: usernameRef.current.trim() || "Participant",
        audio: initialMic,
        video: initialCam,
      });

      if (Array.isArray(payload.participants)) {
        setParticipants(payload.participants);
      }
      if (Array.isArray(payload.waitingList)) {
        setWaitingList(payload.waitingList);
      }
      if (Array.isArray(payload.messages)) {
        setMessages(payload.messages);
      }

      await connectToLiveKitSFU(
        payload.livekitUrl,
        payload.livekitToken,
        initialMic,
        initialCam,
      );
    });

    // O(1) join delta handler (supports both new delta object and legacy signature)
    socketRef.current.on("user-joined", (arg1, arg2, arg3) => {
      if (arg1 && typeof arg1 === "object" && arg1.participant) {
        const { participant } = arg1;
        setParticipants((prev) => {
          const idx = prev.findIndex(
            (p) => p.socketId === participant.socketId,
          );
          if (idx !== -1) {
            const next = [...prev];
            next[idx] = participant;
            return next;
          }
          return [...prev, participant];
        });
      } else if (Array.isArray(arg3)) {
        setParticipants(arg3);
      }
    });

    // Lightweight delta state update for mic/cam/screen toggles
    socketRef.current.on(
      "participant-media-updated",
      ({
        socketId: sid,
        audio: a,
        video: v,
        screen: s,
        clearedScreenSocketId,
      }) => {
        setParticipants((prev) =>
          prev.map((p) => {
            if (p.socketId === sid) {
              return { ...p, audio: a, video: v, screen: s };
            }
            if (clearedScreenSocketId && p.socketId === clearedScreenSocketId) {
              return { ...p, screen: false };
            }
            return p;
          }),
        );
      },
    );

    socketRef.current.on(
      "code:mode-updated",
      ({ isOpen, toggledBy, allowGuestWrite, allowGuestRun }) => {
        const nextOpen = Boolean(isOpen);
        setIsCodeMode(nextOpen);
        setIsCodeMinimized(false); // Always unhide when Host explicitly opens/closes

        if (
          typeof allowGuestWrite === "boolean" ||
          typeof allowGuestRun === "boolean"
        ) {
          setCodePermissions((prev) => ({
            allowGuestWrite:
              typeof allowGuestWrite === "boolean"
                ? allowGuestWrite
                : prev.allowGuestWrite,
            allowGuestRun:
              typeof allowGuestRun === "boolean"
                ? allowGuestRun
                : prev.allowGuestRun,
          }));
        }

        if (toggledBy) {
          showToast(
            nextOpen
              ? `${toggledBy} opened Collaborative Code Arena`
              : `${toggledBy} closed Code Arena for everyone`,
          );
        }
      },
    );

    socketRef.current.on(
      "code:settings-updated",
      ({ allowGuestWrite, allowGuestRun }) => {
        setCodePermissions((prev) => ({
          allowGuestWrite:
            typeof allowGuestWrite === "boolean"
              ? allowGuestWrite
              : prev.allowGuestWrite,
          allowGuestRun:
            typeof allowGuestRun === "boolean"
              ? allowGuestRun
              : prev.allowGuestRun,
        }));
      },
    );

    socketRef.current.on("waiting-room-updated", (updatedWaiting) => {
      if (Array.isArray(updatedWaiting)) {
        setWaitingList(updatedWaiting);
      }
    });

    socketRef.current.on("room-state-sync", (state) => {
      if (state.organizerSocketId !== undefined) {
        setOrganizerSocketId(state.organizerSocketId);
        setIsOrganizer(state.organizerSocketId === socketIdRef.current);
      }
      if (state.permissions) {
        setPermissions(state.permissions);
      }
      if (Array.isArray(state.participants)) {
        setParticipants(state.participants);
      }
      if (Array.isArray(state.waitingList)) {
        setWaitingList(state.waitingList);
      }
    });

    socketRef.current.on(
      "waiting-room-notification",
      ({ name: joinerName, waitingList: updatedWaiting }) => {
        if (Array.isArray(updatedWaiting)) {
          setWaitingList(updatedWaiting);
        }
        showToast(`${joinerName} is waiting in the lobby to join.`);
      },
    );

    socketRef.current.on("host-enforced-action", async ({ type, reason }) => {
      if (type === "force-mute-mic") {
        await handleToggleAudio(false);
      } else if (type === "force-disable-cam") {
        await handleToggleVideo(false);
      } else if (type === "force-stop-screen") {
        await handleToggleScreen(true);
      }
      if (reason) showToast(reason);
    });

    socketRef.current.on("kicked-from-room", async ({ message: kickMsg }) => {
      inCallRef.current = false;
      clearRejoinState(getRoomCode());
      setRejoining(false);
      await disconnectMediaAndSocket();
      setModalNotice({
        title: "Removed from Meeting",
        message:
          kickMsg || "You were removed from the meeting by the Organizer.",
      });
    });

    socketRef.current.on(
      "meeting-ended-by-host",
      async ({ message: endMsg }) => {
        inCallRef.current = false;
        clearRejoinState(getRoomCode());
        setRejoining(false);
        await disconnectMediaAndSocket();
        setShowEndModal(false);
        setModalNotice({
          title: "Meeting Ended",
          message:
            endMsg ||
            "This meeting has ended. Code, chat, and attendance have been saved for 48 hours.",
          showVault: Boolean(localStorage.getItem("token")),
        });
      },
    );

    socketRef.current.on(
      "chat-message",
      (data, sender, socketIdSender, meta) => {
        const incomingMsg = meta || {
          id: `${Date.now()}-${Math.random()}`,
          sender,
          senderSocketId: socketIdSender,
          data,
          scope: "everyone",
          timestamp: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        };

        setMessages((prev) => [...prev, incomingMsg]);
        if (
          socketIdSender !== socketIdRef.current &&
          activeSidePanelRef.current !== "chat"
        ) {
          setNewMessages((prev) => prev + 1);
        }
      },
    );

    socketRef.current.on("user-left", (id) => {
      setParticipants((prev) => prev.filter((p) => p.socketId !== id));
      setRemoteTracksBySocketId((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setConnectionQualities((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setPinnedTileId((prev) => (prev === id ? null : prev));
    });

    socketRef.current.on("meeting-unavailable", (info) => {
      inCallRef.current = false;
      clearRejoinState(getRoomCode());
      setRejoining(false);
      stopLobbyPreviewStream();
      setWaitingForApproval(false);
      setAskForUsername(false);
      setConnecting(false);
      setMeetingClosedInfo(info);
      socketRef.current?.disconnect();
    });
  }, [
    connectToLiveKitSFU,
    disconnectMediaAndSocket,
    handleToggleAudio,
    handleToggleScreen,
    handleToggleVideo,
    location.state?.isNewMeeting,
    showToast,
    userData?.username,
  ]);

  // Auto-rejoin immediately on page refresh (skips Pre-Join Lobby)
  useEffect(() => {
    if (!rejoinSnapshot) return;
    connectToSocketServer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Snapshot latest mic/cam state right before tab reload
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (!inCallRef.current) return;
      saveRejoinState(getRoomCode(), {
        name: usernameRef.current.trim() || "Participant",
        audio: audioRef.current,
        video: videoRef.current,
        leftAt: Date.now(),
      });
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [getRoomCode]);

  // Live Countdown Timer if Participant Arrives Before Scheduled Time
  useEffect(() => {
    if (!scheduledInfo?.scheduledAt) return;
    const interval = setInterval(() => {
      const diff = new Date(scheduledInfo.scheduledAt).getTime() - Date.now();
      if (diff <= 5 * 60 * 1000) {
        clearInterval(interval);
        setScheduledInfo(null);
        connectToSocketServer();
        return;
      }
      setCountdownText(formatCountdown(scheduledInfo.scheduledAt));
    }, 1000);
    return () => clearInterval(interval);
  }, [scheduledInfo, connectToSocketServer]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.repeat) return;

      const target = e.target;
      const isInEditorOrInput =
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable ||
          Boolean(target.closest(".monaco-editor")));

      if (e.key === "Escape") {
        if (isInEditorOrInput) return;
        setShowEndModal(false);
        setShowDeviceMenu(false);
        setActiveSidePanel(null);
        setPinnedTileId(null);
        return;
      }

      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;

      switch (e.code) {
        case "KeyM":
          e.preventDefault();
          handleToggleAudio();
          break;
        case "KeyV":
          e.preventDefault();
          handleToggleVideo();
          break;
        case "KeyS":
          e.preventDefault();
          handleToggleScreen();
          break;
        case "KeyC":
          e.preventDefault();
          handleToggleCodeMode();
          break;
        default:
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    handleToggleAudio,
    handleToggleVideo,
    handleToggleScreen,
    handleToggleCodeMode,
  ]);

  const handleTogglePin = useCallback((tileId) => {
    setPinnedTileId((prev) => {
      const next = prev === tileId ? null : tileId;
      if (next) setFitContain(true);
      return next;
    });
  }, []);

  const handleToggleFit = useCallback(() => {
    setFitContain((f) => !f);
  }, []);

  const handleUpdatePermission = useCallback((patch) => {
    if (!isOrganizerRef.current || !socketRef.current) return;
    socketRef.current.emit("host-update-permissions", patch);
  }, []);

  const handleModerateParticipant = useCallback((targetSocketId, action) => {
    if (!isOrganizerRef.current || !socketRef.current) return;
    socketRef.current.emit("host-moderate-participant", {
      targetSocketId,
      action,
    });
  }, []);

  const handleWaitingDecision = useCallback((targetSocketId, action) => {
    if (!isOrganizerRef.current || !socketRef.current) return;
    socketRef.current.emit("host-handle-waiting", {
      targetSocketId,
      action,
    });
  }, []);

  const openDirectChatWith = useCallback((targetSid) => {
    setChatTarget(targetSid);
    setActiveSidePanel("chat");
    setNewMessages(0);
  }, []);

  const handleToggleSidePanel = useCallback((panel) => {
    setActiveSidePanel((prev) => {
      const next = prev === panel ? null : panel;
      if (next === "chat") setNewMessages(0);
      return next;
    });
  }, []);

  const handleToggleDeviceMenu = useCallback(() => {
    setShowDeviceMenu((prev) => {
      const next = !prev;
      if (next) refreshMediaDevices();
      return next;
    });
  }, [refreshMediaDevices]);

  const handleSendMessage = useCallback((text) => {
    if (!text || !socketRef.current) return;
    const target = chatTargetRef.current;
    const toSocketId =
      !isOrganizerRef.current && permissionsRef.current.chatMode === "host_only"
        ? organizerSocketIdRef.current
        : target === "everyone"
          ? null
          : target;

    socketRef.current.emit("chat-message", text, usernameRef.current, {
      toSocketId,
    });
  }, []);

  const handleUnlockAudio = useCallback(async () => {
    if (!lkRoomRef.current) return;
    try {
      await lkRoomRef.current.startAudio();
      setAudioBlocked(!lkRoomRef.current.canPlaybackAudio);
    } catch {
      showToast("Click anywhere to allow audio playback.");
    }
  }, [showToast]);

  const handleConnect = (e) => {
    if (e) e.preventDefault();
    if (!username.trim()) return;
    setDeniedMessage("");
    connectToSocketServer();
  };

  const copyMeetingCode = () => {
    const fullUrl = `${window.location.origin}/meeting/${getRoomCode()}`;
    navigator.clipboard.writeText(fullUrl);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  // Memoized Derived Lists (prevents tile invalidation across renders)
  const participantMap = useMemo(
    () =>
      participants.reduce((acc, p) => {
        acc[p.socketId] = p;
        return acc;
      }, {}),
    [participants],
  );

  const sortedParticipants = useMemo(
    () =>
      [...participants].sort((a, b) =>
        a.isOrganizer === b.isOrganizer ? 0 : a.isOrganizer ? -1 : 1,
      ),
    [participants],
  );

  const activeSpeakerSet = useMemo(
    () => new Set(activeSpeakers),
    [activeSpeakers],
  );

  const remoteParticipantList = useMemo(
    () =>
      participants
        .filter((p) => p.socketId !== socketId)
        .sort((a, b) => {
          const scoreA =
            (a.screen ? 8 : 0) +
            (activeSpeakerSet.has(a.socketId) ? 4 : 0) +
            (a.video ? 2 : 0) +
            (a.isOrganizer ? 1 : 0);
          const scoreB =
            (b.screen ? 8 : 0) +
            (activeSpeakerSet.has(b.socketId) ? 4 : 0) +
            (b.video ? 2 : 0) +
            (b.isOrganizer ? 1 : 0);
          return scoreB - scoreA;
        }),
    [participants, socketId, activeSpeakerSet],
  );

  const totalPages = Math.max(
    1,
    Math.ceil(remoteParticipantList.length / TILES_PER_PAGE),
  );
  const safePage = Math.min(galleryPage, totalPages - 1);

  const visibleRemoteParticipants = useMemo(
    () =>
      remoteParticipantList.slice(
        safePage * TILES_PER_PAGE,
        (safePage + 1) * TILES_PER_PAGE,
      ),
    [remoteParticipantList, safePage],
  );

  const activePinnedId = useMemo(
    () =>
      pinnedTileId === "local" ||
      remoteParticipantList.some((p) => p.socketId === pinnedTileId)
        ? pinnedTileId
        : null,
    [pinnedTileId, remoteParticipantList],
  );

  const visibleSidebarParticipants = useMemo(
    () =>
      remoteParticipantList
        .filter((p) => p.socketId !== activePinnedId)
        .slice(0, MAX_SIDEBAR_TILES),
    [remoteParticipantList, activePinnedId],
  );

  // ── 0. MODAL OVERLAY FOR ENDED / KICKED MEETINGS ──
  if (modalNotice) {
    const isLoggedIn = Boolean(localStorage.getItem("token"));
    return (
      <div className="vm-lobby-wrapper">
        <div className="vm-waiting-card">
          <div className="vm-lobby-badge">Session Ended</div>
          <h2>{modalNotice.title}</h2>
          <p>{modalNotice.message}</p>
          <div className="vm-ended-actions">
            {modalNotice.showVault && (
              <button
                type="button"
                className="vm-lobby-join-btn"
                onClick={() => navigate(`/vault/${getRoomCode()}`)}
              >
                Open Meeting Summary (Vault) →
              </button>
            )}
            <button
              type="button"
              className="vm-btn-leave-lobby"
              onClick={() => navigate(isLoggedIn ? "/home" : "/")}
            >
              {isLoggedIn ? "Back to Dashboard" : "Back to Home"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── -1. COMPLETED OR INVALID MEETING LINK VIEW ──
  if (meetingClosedInfo) {
    const isLoggedIn = Boolean(localStorage.getItem("token"));
    const isCompleted = meetingClosedInfo.reason === "completed";
    return (
      <div className="vm-lobby-wrapper">
        <div className="vm-waiting-card">
          <div className="vm-lobby-badge">
            {isCompleted ? "Meeting Ended" : "Invalid Link"}
          </div>
          <h2>{meetingClosedInfo.title || "Meeting Unavailable"}</h2>
          <p>{meetingClosedInfo.message}</p>
          <div className="vm-ended-actions">
            {isCompleted && isLoggedIn && (
              <button
                type="button"
                className="vm-lobby-join-btn"
                onClick={() => navigate(`/vault/${getRoomCode()}`)}
              >
                Open Meeting Summary (Vault) →
              </button>
            )}
            <button
              type="button"
              className="vm-btn-leave-lobby"
              onClick={() => navigate(isLoggedIn ? "/home" : "/")}
            >
              {isLoggedIn ? "Back to Dashboard" : "Back to Home"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── 1. SCHEDULED MEETING NOT STARTED YET VIEW ──
  if (scheduledInfo) {
    return (
      <div className="vm-lobby-wrapper">
        <div className="vm-waiting-card">
          <div className="vm-lobby-badge">Scheduled Session</div>
          <h2>{scheduledInfo.title || meetingTitle}</h2>
          <p>{scheduledInfo.message}</p>
          <div className="vm-schedule-readout">
            <span>
              Starts at:{" "}
              <strong>
                {new Date(scheduledInfo.scheduledAt).toLocaleString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: true,
                })}
              </strong>
            </span>
            {countdownText && (
              <span className="vm-countdown-pill">
                Opens in {countdownText}
              </span>
            )}
          </div>
          <div style={{ display: "flex", gap: "8px", marginTop: "8px" }}>
            <button
              type="button"
              className="vm-lobby-join-btn"
              style={{ padding: "0 16px", height: "36px" }}
              onClick={() => {
                setScheduledInfo(null);
                connectToSocketServer();
              }}
            >
              Retry now
            </button>
            <button
              type="button"
              className="vm-btn-leave-lobby"
              onClick={handleLeaveOnly}
            >
              Back to dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (rejoining) {
    return (
      <div className="vm-lobby-wrapper">
        <div className="vm-waiting-card">
          <div className="vm-waiting-spinner" />
          <h2>Reconnecting to meeting...</h2>
          <p>
            Restoring your session in room <strong>{getRoomCode()}</strong>.
          </p>
        </div>
      </div>
    );
  }

  // ── 2. WAITING ROOM VIEW ──
  if (waitingForApproval) {
    return (
      <div className="vm-lobby-wrapper">
        <div className="vm-waiting-card">
          <div className="vm-waiting-spinner" />
          <h2>Waiting for the Organizer</h2>
          <p>
            You have requested to join room <strong>{getRoomCode()}</strong> as{" "}
            <strong>{username}</strong>. The meeting Organizer will let you in
            shortly.
          </p>
          <button
            type="button"
            className="vm-btn-leave-lobby"
            onClick={handleLeaveOnly}
          >
            Cancel & Leave
          </button>
        </div>
      </div>
    );
  }

  // ── 3. PRE-JOIN LOBBY VIEW ──
  // ── 3. PRE-JOIN LOBBY VIEW ──
  if (askForUsername) {
    const isLoggedIn = Boolean(localStorage.getItem("token"));
    const hasDeviceOptions =
      devices.audioinput.length > 1 || devices.videoinput.length > 1;

    return (
      <div className="vm-lobby-wrapper">
        <div className="vm-lobby-container">
          <div className="vm-lobby-preview">
            <video
              ref={localVideoref}
              autoPlay
              muted
              playsInline
              className={`vm-lobby-video mirror-video ${!video ? "video-hidden" : ""}`}
            />
            {!video && (
              <div className="vm-lobby-avatar">
                <div className="vm-avatar-circle large">
                  {getInitials(username || "You")}
                </div>
                <span>Camera is off</span>
              </div>
            )}
            <div className="vm-lobby-media-toggles">
              <button
                type="button"
                className={`vm-lobby-pill-btn ${!audio ? "off" : ""}`}
                onClick={() => handleToggleAudio()}
                title={audio ? "Mute Microphone" : "Unmute Microphone"}
              >
                {audio ? (
                  <MicIcon fontSize="small" />
                ) : (
                  <MicOffIcon fontSize="small" />
                )}
                <span>{audio ? "Mic on" : "Mic off"}</span>
              </button>
              <button
                type="button"
                className={`vm-lobby-pill-btn ${!video ? "off" : ""}`}
                onClick={() => handleToggleVideo()}
                title={video ? "Turn Off Camera" : "Turn On Camera"}
              >
                {video ? (
                  <VideocamIcon fontSize="small" />
                ) : (
                  <VideocamOffIcon fontSize="small" />
                )}
                <span>{video ? "Cam on" : "Cam off"}</span>
              </button>
            </div>
          </div>

          <form className="vm-lobby-card" onSubmit={handleConnect}>
            <div className="vm-lobby-badge">
              {location.state?.isNewMeeting
                ? "New NexusMeet Call"
                : `Meeting · ${getRoomCode()}`}
            </div>
            <h1>
              {meetingTitle !== "NexusMeet Session"
                ? meetingTitle
                : "Ready to join?"}
            </h1>
            <p>
              Check your mic and camera, enter your name, and jump right in.
            </p>

            {deniedMessage && (
              <div className="vm-lobby-alert">{deniedMessage}</div>
            )}

            {mediaNotice && (
              <div className="vm-lobby-warn">
                <span>{mediaNotice}</span>
                <button
                  type="button"
                  className="vm-lobby-retry-btn"
                  onClick={() => initLobbyPreview()}
                >
                  Retry
                </button>
              </div>
            )}

            <label className="vm-lobby-label" htmlFor="display-name-input">
              Your name
            </label>
            <input
              id="display-name-input"
              type="text"
              className="vm-lobby-input"
              placeholder="Enter your name"
              value={username}
              onChange={(e) => setCustomUsername(e.target.value)}
              autoFocus
              required
            />

            {hasDeviceOptions && (
              <div className="vm-lobby-device-toggle-wrap">
                <button
                  type="button"
                  className="vm-lobby-link-btn"
                  onClick={() => setShowLobbyDevices((v) => !v)}
                >
                  {showLobbyDevices
                    ? "Hide audio & video settings"
                    : "Switch camera or microphone"}
                </button>

                {showLobbyDevices && (
                  <div className="vm-lobby-devices">
                    {devices.audioinput.length > 0 && (
                      <select
                        aria-label="Lobby Microphone"
                        className="vm-select"
                        value={selectedDevices.audioinput}
                        onChange={(e) =>
                          handleSwitchDevice("audioinput", e.target.value)
                        }
                      >
                        {devices.audioinput.map((d, i) => (
                          <option key={d.deviceId || i} value={d.deviceId}>
                            Mic: {d.label || `Microphone ${i + 1}`}
                          </option>
                        ))}
                      </select>
                    )}
                    {devices.videoinput.length > 0 && (
                      <select
                        aria-label="Lobby Camera"
                        className="vm-select"
                        value={selectedDevices.videoinput}
                        onChange={(e) =>
                          handleSwitchDevice("videoinput", e.target.value)
                        }
                      >
                        {devices.videoinput.map((d, i) => (
                          <option key={d.deviceId || i} value={d.deviceId}>
                            Cam: {d.label || `Camera ${i + 1}`}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              className="vm-lobby-join-btn"
              disabled={!username.trim() || connecting}
            >
              {connecting
                ? "Connecting..."
                : location.state?.isNewMeeting
                  ? "Start Meeting"
                  : "Join Meeting"}
            </button>

            {!isLoggedIn && (
              <p className="vm-lobby-guest-note">
                Joining as a guest.{" "}
                <button
                  type="button"
                  className="vm-lobby-link-btn inline"
                  onClick={() => {
                    sessionStorage.setItem(
                      "postLoginRedirect",
                      window.location.pathname,
                    );
                    navigate("/auth");
                  }}
                >
                  Sign in
                </button>{" "}
                to save meeting summary & history.
              </p>
            )}
          </form>
        </div>
      </div>
    );
  }

  // ── 4. LIVE MEETING WORKSPACE (50-Camera LiveKit SFU Stage) ──
  const micLocked = !isOrganizer && !permissions.allowMic;
  const camLocked = !isOrganizer && !permissions.allowCam;
  const screenLocked = !isOrganizer && !permissions.allowScreen;

  const visibleCount = visibleRemoteParticipants.length + 1;
  const gridCountClass =
    visibleCount <= 9 ? `count-${visibleCount}` : "count-many";

  return (
    <div className="vm-room-container">
      {/* Persistent Off-Screen Container for All 50 LiveKit Audio Streams */}
      <div ref={audioContainerRef} style={{ display: "none" }} />

      {/* Audio Autoplay Unlock Banner */}
      {audioBlocked && (
        <div
          className="vm-audio-banner"
          data-testid="audio-unlock-banner"
          role="alert"
        >
          <VolumeUpIcon fontSize="small" />
          <span>Browser paused meeting audio playback.</span>
          <button
            type="button"
            className="vm-admit-quick-btn"
            onClick={handleUnlockAudio}
          >
            Enable Meeting Audio
          </button>
        </div>
      )}

      {/* Toast Notification Banner */}
      {toastMessage && <div className="vm-toast-banner">{toastMessage}</div>}

      {/* Top Room Header */}
      <header className="vm-room-header">
        <div className="vm-room-info">
          <span className="vm-brand-dot" />
          <span className="vm-room-title">NexusMeet</span>
          <button
            type="button"
            className="vm-room-code-chip"
            onClick={copyMeetingCode}
            title="Copy Full Meeting Link"
          >
            <span>{getRoomCode()}</span>
            <ContentCopyIcon style={{ fontSize: "13px" }} />
            {copiedCode && <span className="copied-tag">Copied link!</span>}
          </button>
          {isOrganizer && <span className="vm-role-pill">Host</span>}
          {!activePinnedId && totalPages > 1 && (
            <div className="vm-room-code-chip vm-page-chip">
              <button
                type="button"
                onClick={() => setGalleryPage((p) => Math.max(0, p - 1))}
                disabled={safePage === 0}
                className="vm-page-arrow"
                aria-label="Previous participant page"
              >
                ‹
              </button>
              <span>
                Page {safePage + 1}/{totalPages}
              </span>
              <button
                type="button"
                onClick={() =>
                  setGalleryPage((p) => Math.min(totalPages - 1, p + 1))
                }
                disabled={safePage >= totalPages - 1}
                className="vm-page-arrow"
                aria-label="Next participant page"
              >
                ›
              </button>
            </div>
          )}
          {activePinnedId && (
            <button
              type="button"
              className="vm-header-unpin-chip"
              onClick={() => setPinnedTileId(null)}
            >
              <PinSvgIcon filled />
              <span>Exit pinned view (Gallery)</span>
            </button>
          )}
        </div>

        {/* Waiting Room Quick Alert for Organizer */}
        {isOrganizer && waitingList.length > 0 && (
          <div className="vm-waiting-alert-bar">
            <span>
              <strong>{waitingList.length}</strong> waiting in lobby
            </span>
            <button
              type="button"
              className="vm-admit-quick-btn"
              onClick={() => handleWaitingDecision(null, "admit-all")}
            >
              Admit All
            </button>
            <button
              type="button"
              className="vm-view-waiting-btn"
              onClick={() => setActiveSidePanel("host")}
            >
              Review
            </button>
          </div>
        )}
      </header>

      {/* Main Content Stage */}
      <div className="vm-main-stage">
        <div
          className={showCodeArena ? "vm-stage-with-code" : "vm-stage-wrapper"}
        >
          {showCodeArena && (
            <Suspense
              fallback={
                <div
                  className="ca-shell-loading"
                  role="status"
                  style={{ padding: 24, color: "#94a3b8" }}
                >
                  Loading Code Arena...
                </div>
              }
            >
              <CodeArena
                socketRef={socketRef}
                roomId={getRoomCode()}
                username={username}
                isOrganizer={isOrganizer}
                onClose={handleToggleCodeMode}
              />
            </Suspense>
          )}

          {participants.length <= 1 && !showCodeArena && (
            <div className="vm-solo-invite-pill">
              <span>You&apos;re the only one here</span>
              <button
                type="button"
                className="vm-solo-copy-btn"
                onClick={copyMeetingCode}
              >
                {copiedCode ? "Link copied!" : "Copy invite link"}
              </button>
            </div>
          )}

          <VideoStage
            activePinnedId={activePinnedId}
            gridCountClass={gridCountClass}
            remoteParticipantList={remoteParticipantList}
            visibleRemoteParticipants={visibleRemoteParticipants}
            visibleSidebarParticipants={visibleSidebarParticipants}
            participantMap={participantMap}
            remoteTracksBySocketId={remoteTracksBySocketId}
            activeSpeakerSet={activeSpeakerSet}
            connectionQualities={connectionQualities}
            localLkVideoTrack={localLkVideoTrack}
            fallbackStream={lobbyPreviewStream}
            username={username}
            isOrganizer={isOrganizer}
            localSocketId={socketId}
            audio={audio}
            video={video}
            screen={screen}
            fitContain={fitContain}
            onToggleFit={handleToggleFit}
            onTogglePin={handleTogglePin}
            onModerate={handleModerateParticipant}
            onDirectMessage={openDirectChatWith}
          />
        </div>

        {/* Side Drawer: Chat / Participants / Organizer Controls */}
        {activeSidePanel && (
          <aside className="vm-side-drawer">
            <div className="vm-drawer-tabs">
              <button
                type="button"
                className={`vm-drawer-tab ${
                  activeSidePanel === "people" ? "active" : ""
                }`}
                onClick={() => setActiveSidePanel("people")}
              >
                <span>People ({participants.length})</span>
              </button>

              <button
                type="button"
                className={`vm-drawer-tab ${
                  activeSidePanel === "chat" ? "active" : ""
                }`}
                onClick={() => {
                  setActiveSidePanel("chat");
                  setNewMessages(0);
                }}
              >
                <span>Chat</span>
              </button>

              {isOrganizer && (
                <button
                  type="button"
                  className={`vm-drawer-tab ${
                    activeSidePanel === "host" ? "active" : ""
                  }`}
                  onClick={() => setActiveSidePanel("host")}
                >
                  <span>Host</span>
                  {waitingList.length > 0 && (
                    <span className="vm-tab-badge">{waitingList.length}</span>
                  )}
                </button>
              )}

              <button
                type="button"
                className="vm-drawer-close"
                onClick={() => setActiveSidePanel(null)}
                aria-label="Close drawer"
              >
                <CloseIcon fontSize="small" />
              </button>
            </div>

            {activeSidePanel === "people" && (
              <PeopleDrawer
                sortedParticipants={sortedParticipants}
                socketId={socketId}
                isOrganizer={isOrganizer}
                activePinnedId={activePinnedId}
                onTogglePin={handleTogglePin}
                onModerate={handleModerateParticipant}
                onDirectMessage={openDirectChatWith}
              />
            )}

            {activeSidePanel === "host" && isOrganizer && (
              <HostControlsDrawer
                waitingList={waitingList}
                permissions={permissions}
                onWaitingDecision={handleWaitingDecision}
                onUpdatePermission={handleUpdatePermission}
                onModerate={handleModerateParticipant}
                allowGuestWrite={codePermissions.allowGuestWrite}
                allowGuestRun={codePermissions.allowGuestRun}
                onUpdateCodePermissions={handleUpdateCodePermissions}
              />
            )}

            {activeSidePanel === "chat" && (
              <ChatDrawer
                messages={messages}
                permissions={permissions}
                isOrganizer={isOrganizer}
                socketId={socketId}
                sortedParticipants={sortedParticipants}
                chatTarget={chatTarget}
                onChangeChatTarget={setChatTarget}
                onSendMessage={handleSendMessage}
              />
            )}
          </aside>
        )}
      </div>

      {/* Bottom Floating Control Dock */}
      <ControlDock
        audio={audio}
        video={video}
        screen={screen}
        screenAvailable={screenAvailable}
        micLocked={micLocked}
        camLocked={camLocked}
        screenLocked={screenLocked}
        activeSidePanel={activeSidePanel}
        participantCount={participants.length}
        newMessages={newMessages}
        isOrganizer={isOrganizer}
        waitingCount={waitingList.length}
        showDeviceMenu={showDeviceMenu}
        devices={devices}
        selectedDevices={selectedDevices}
        onToggleAudio={handleToggleAudio}
        onToggleVideo={handleToggleVideo}
        onToggleScreen={handleToggleScreen}
        onToggleSidePanel={handleToggleSidePanel}
        onToggleDeviceMenu={handleToggleDeviceMenu}
        onSwitchDevice={handleSwitchDevice}
        onEndCall={handleControlDockEndClick}
        onCopyInviteLink={copyMeetingCode}
        copiedCode={copiedCode}
        isCodeMode={showCodeArena}
        onToggleCodeMode={handleToggleCodeMode}
      />
      {showEndModal && isOrganizer && (
        <div className="vm-end-backdrop" onClick={() => setShowEndModal(false)}>
          <div
            className="vm-end-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="vm-end-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="vm-end-title">End or leave meeting?</h3>
            <p>
              Ending for all disconnects everyone and saves your code, chat, and
              attendance summary for 48 hours.
            </p>
            <div className="vm-end-actions">
              <button
                type="button"
                className="vm-end-btn-all"
                onClick={() => {
                  setShowEndModal(false);
                  handleEndMeetingForAll();
                }}
              >
                End Meeting for All
              </button>
              <button
                type="button"
                className="vm-end-btn-leave"
                onClick={() => {
                  setShowEndModal(false);
                  handleLeaveOnly();
                }}
              >
                Leave Meeting Only
              </button>
              <button
                type="button"
                className="vm-end-btn-cancel"
                onClick={() => setShowEndModal(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
