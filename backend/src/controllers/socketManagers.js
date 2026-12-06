import { Server } from "socket.io";
import { AccessToken } from "livekit-server-sdk";
import Meeting from "../models/meeting.model.js";
import { User } from "../models/users.model.js";

const MAX_PARTICIPANTS_PER_ROOM = 50;
const MAX_CHAT_HISTORY = 500;
const EARLY_JOIN_WINDOW_MS = 5 * 60 * 1000;

const ALLOWED_ORIGINS = [
  "https://nexusmeetfrontend-wyus.onrender.com",
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:4173",
];

const rooms = {};
const roomLoadPromises = {};
const socketToRoom = {};
const syncTimers = {};

const getRoomPath = (rawPath = "") => {
  try {
    const clean = rawPath.split("?")[0].replace(/\/+$/, "");
    const parts = clean.split("/");
    return parts[parts.length - 1] || clean || "default-room";
  } catch {
    return rawPath || "default-room";
  }
};

// Mints a short-lived LiveKit SFU JWT for the admitted participant
const createLiveKitToken = async (roomId, identity, name) => {
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  const wsUrl = process.env.LIVEKIT_URL;

  if (!apiKey || !apiSecret || !wsUrl) {
    console.warn(
      "⚠️ LIVEKIT_API_KEY, LIVEKIT_API_SECRET, or LIVEKIT_URL missing in backend .env!",
    );
    return { token: null, url: null };
  }

  const at = new AccessToken(apiKey, apiSecret, {
    identity: String(identity),
    name: String(name || "Participant"),
    ttl: "6h",
  });

  at.addGrant({
    roomJoin: true,
    room: String(roomId),
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });

  const jwt = await at.toJwt();
  return { token: jwt, url: wsUrl };
};

// Atomic, race-free room loader prioritizing organizer records over participant history rows
const ensureRoomLoaded = async (roomId) => {
  if (rooms[roomId]) return rooms[roomId];
  if (roomLoadPromises[roomId]) return roomLoadPromises[roomId];

  roomLoadPromises[roomId] = (async () => {
    let dbMeeting = null;
    try {
      dbMeeting = await Meeting.findOne({
        meetingCode: roomId,
        organizerToken: { $ne: "" },
      }).lean();

      if (!dbMeeting) {
        dbMeeting = await Meeting.findOne({
          meetingCode: roomId,
          status: { $ne: "history" },
        }).lean();
      }
    } catch (e) {
      console.error("Meeting DB lookup error:", e);
    }

    if (!rooms[roomId]) {
      rooms[roomId] = {
        roomId,
        title: dbMeeting?.title || "NexusMeet Session",
        scheduledAt: dbMeeting?.scheduledAt
          ? new Date(dbMeeting.scheduledAt)
          : null,
        isScheduled: Boolean(dbMeeting?.isScheduled),
        organizerSocketId: null,
        organizerKey: dbMeeting?.user_id || null,
        organizerName: dbMeeting?.organizerName || "Organizer",
        permissions: {
          allowMic: true,
          allowCam: true,
          allowScreen: true,
          chatMode: "everyone",
          waitingRoomEnabled:
            dbMeeting?.waitingRoomEnabled !== undefined
              ? Boolean(dbMeeting.waitingRoomEnabled)
              : true,
        },
        participants: {},
        waitingList: {},
        messages: [],
      };
    }

    delete roomLoadPromises[roomId];
    return rooms[roomId];
  })();

  return roomLoadPromises[roomId];
};

const notifyHostWaitingList = (io, room) => {
  if (!room?.organizerSocketId) return;
  io.to(room.organizerSocketId).emit(
    "waiting-room-updated",
    Object.values(room.waitingList),
  );
};

// Coalesces structural room updates into a single Socket.io room broadcast per 150ms
const scheduleRoomSync = (io, roomId) => {
  if (syncTimers[roomId]) return;

  syncTimers[roomId] = setTimeout(() => {
    delete syncTimers[roomId];
    const room = rooms[roomId];
    if (!room) return;

    io.to(roomId).emit("room-state-sync", {
      title: room.title,
      scheduledAt: room.scheduledAt,
      organizerSocketId: room.organizerSocketId,
      permissions: room.permissions,
      participants: Object.values(room.participants),
    });

    notifyHostWaitingList(io, room);
  }, 150);
};

export const connectToSocket = (server) => {
  const io = new Server(server, {
    cors: {
      origin: ALLOWED_ORIGINS,
      methods: ["GET", "POST"],
      allowedHeaders: ["*"],
      credentials: true,
    },
    pingTimeout: 30000,
    pingInterval: 10000,
    maxHttpBufferSize: 1e6,
  });

  const admitParticipantToRoom = async (socket, roomId, userMeta) => {
    const room = rooms[roomId];
    if (!room || !socket.connected) return;

    const activeCount = Object.keys(room.participants).length;
    if (activeCount >= MAX_PARTICIPANTS_PER_ROOM && !userMeta.isOrganizer) {
      socket.emit("join-denied", {
        message: `This room has reached its maximum capacity (${MAX_PARTICIPANTS_PER_ROOM} participants).`,
      });
      return;
    }

    const {
      name,
      userKey,
      isOrganizer,
      audio = true,
      video = true,
      reclaimedOrganizer = false,
    } = userMeta;

    const wasWaiting = Boolean(room.waitingList[socket.id]);
    delete room.waitingList[socket.id];
    socketToRoom[socket.id] = roomId;
    await socket.join(roomId);

    const finalAudio = isOrganizer ? audio : room.permissions.allowMic && audio;
    const finalVideo = isOrganizer ? video : room.permissions.allowCam && video;

    const participantObj = {
      socketId: socket.id,
      name: name || "Participant",
      userKey: userKey || socket.id,
      isOrganizer: Boolean(isOrganizer),
      audio: Boolean(finalAudio),
      video: Boolean(finalVideo),
      screen: false,
    };

    room.participants[socket.id] = participantObj;

    const participantList = Object.values(room.participants);
    const waitingArray = Object.values(room.waitingList);

    // Mint LiveKit SFU token for this participant
    let livekitCredentials = { token: null, url: null };
    try {
      livekitCredentials = await createLiveKitToken(
        roomId,
        socket.id,
        name || "Participant",
      );
    } catch (err) {
      console.error("Failed to generate LiveKit token:", err);
    }

    io.to(socket.id).emit("join-accepted", {
      socketId: socket.id,
      title: room.title,
      scheduledAt: room.scheduledAt,
      isOrganizer: Boolean(isOrganizer),
      organizerSocketId: room.organizerSocketId,
      permissions: room.permissions,
      participants: participantList,
      waitingList: isOrganizer ? waitingArray : [],
      livekitToken: livekitCredentials.token,
      livekitUrl: livekitCredentials.url,
      messages: room.messages.filter(
        (m) =>
          m.scope === "everyone" ||
          m.senderSocketId === socket.id ||
          m.toSocketId === socket.id ||
          (isOrganizer && m.scope === "host_only"),
      ),
    });

    // Broadcast O(1) delta to peers already inside the Socket.io room
    socket.to(roomId).emit("user-joined", {
      socketId: socket.id,
      participant: participantObj,
    });

    if (wasWaiting) {
      notifyHostWaitingList(io, room);
    }

    if (reclaimedOrganizer) {
      scheduleRoomSync(io, roomId);
    }
  };

  io.on("connection", (socket) => {
    socket.on("request-join-call", async (payload) => {
      if (!payload) return;
      const rawPath = typeof payload === "string" ? payload : payload?.path;
      const roomId = getRoomPath(rawPath);
      let name = (payload?.name || "Participant").trim();
      let userKey = payload?.userKey || name;
      const token =
        typeof payload === "object" && payload !== null
          ? payload.token || null
          : null;
      const wantsOrganizer = Boolean(payload?.isNewMeeting);
      const initialAudio = payload?.audio !== undefined ? payload.audio : true;
      const initialVideo = payload?.video !== undefined ? payload.video : true;

      if (token) {
        try {
          const dbUser = await User.findOne({ token })
            .select("username name")
            .lean();
          if (dbUser) {
            if (dbUser.username) userKey = dbUser.username;
            if ((!name || name === "Participant") && dbUser.name) {
              name = dbUser.name;
            }
          }
        } catch (err) {
          console.error("Token lookup error in socket:", err);
        }
      }

      // Block completed meetings before loading or creating an in-memory room
      try {
        const completedDoc = await Meeting.findOne({
          meetingCode: roomId,
          status: "completed",
        })
          .select("title status")
          .lean();

        if (completedDoc) {
          socket.emit("meeting-unavailable", {
            reason: "completed",
            title: completedDoc.title || "NexusMeet Session",
            message:
              "This meeting has already ended. Please create a new meeting or request a new link.",
          });
          return;
        }

        // Optional strict check: reject random/fake links not created in DB
        if (!rooms[roomId] && !wantsOrganizer) {
          const existingDoc = await Meeting.findOne({ meetingCode: roomId })
            .select("_id")
            .lean();
          if (!existingDoc) {
            socket.emit("meeting-unavailable", {
              reason: "invalid",
              title: "Invalid Meeting Link",
              message:
                "This meeting link is invalid or does not exist. Check the code and try again.",
            });
            return;
          }
        }
      } catch (err) {
        console.error("Meeting status check error:", err);
      }

      const room = await ensureRoomLoaded(roomId);
      socketToRoom[socket.id] = roomId;

      let isOrganizer = false;
      let reclaimedOrganizer = false;
      const activeOrganizerPresent =
        room.organizerSocketId && room.participants[room.organizerSocketId];

      if (!room.organizerKey || room.organizerKey === "guest-organizer") {
        if (!activeOrganizerPresent) {
          room.organizerKey = userKey;
          room.organizerSocketId = socket.id;
          isOrganizer = true;
        }
      } else if (room.organizerKey === userKey) {
        // Demote any temporary fallback host if the original Organizer rejoined
        Object.values(room.participants).forEach((p) => {
          if (p.socketId !== socket.id && p.isOrganizer) {
            p.isOrganizer = false;
            reclaimedOrganizer = true;
          }
        });
        room.organizerSocketId = socket.id;
        isOrganizer = true;
      } else if (!activeOrganizerPresent && wantsOrganizer) {
        room.organizerKey = userKey;
        room.organizerSocketId = socket.id;
        isOrganizer = true;
      }

      if (room.isScheduled && room.scheduledAt && !isOrganizer) {
        const now = Date.now();
        const startMs = new Date(room.scheduledAt).getTime();
        if (now < startMs - EARLY_JOIN_WINDOW_MS) {
          socket.emit("meeting-not-started", {
            title: room.title,
            scheduledAt: room.scheduledAt,
            organizerName: room.organizerName,
            message:
              "This meeting has not started yet. You can join 5 minutes before the scheduled start time.",
          });
          return;
        }
      }

      if (isOrganizer || !room.permissions.waitingRoomEnabled) {
        await admitParticipantToRoom(socket, roomId, {
          name,
          userKey,
          isOrganizer,
          audio: initialAudio,
          video: initialVideo,
          reclaimedOrganizer,
        });
        return;
      }

      room.waitingList[socket.id] = {
        socketId: socket.id,
        name,
        userKey,
        audio: initialAudio,
        video: initialVideo,
        requestedAt: Date.now(),
      };

      socket.emit("waiting-for-host", {
        title: room.title,
        message: "Waiting for the Organizer to admit you...",
      });

      if (room.organizerSocketId) {
        io.to(room.organizerSocketId).emit("waiting-room-notification", {
          socketId: socket.id,
          name,
          waitingList: Object.values(room.waitingList),
        });
      }
    });

    socket.on("host-handle-waiting", ({ targetSocketId, action } = {}) => {
      const roomId = socketToRoom[socket.id];
      const room = rooms[roomId];
      if (!room || room.organizerSocketId !== socket.id) return;

      if (action === "admit-all") {
        const waitingUsers = Object.values(room.waitingList);
        room.waitingList = {};
        notifyHostWaitingList(io, room);

        waitingUsers.forEach((waitingUser, index) => {
          setTimeout(() => {
            const targetSocket = io.sockets.sockets.get(waitingUser.socketId);
            if (targetSocket && rooms[roomId]) {
              admitParticipantToRoom(targetSocket, roomId, {
                ...waitingUser,
                isOrganizer: false,
              });
            }
          }, index * 20);
        });
        return;
      }

      const waitingUser = room.waitingList[targetSocketId];
      if (!waitingUser) return;

      delete room.waitingList[targetSocketId];

      if (action === "admit") {
        const targetSocket = io.sockets.sockets.get(targetSocketId);
        if (targetSocket) {
          admitParticipantToRoom(targetSocket, roomId, {
            ...waitingUser,
            isOrganizer: false,
          });
        }
      } else if (action === "deny") {
        delete socketToRoom[targetSocketId];
        io.to(targetSocketId).emit("join-denied", {
          message: "The Organizer declined your request to join this meeting.",
        });
      }

      notifyHostWaitingList(io, room);
    });

    socket.on("signal", (toId, message) => {
      io.to(toId).emit("signal", socket.id, message);
    });

    // Delta-only broadcast for high-frequency mic/cam/screen toggles
    socket.on("media-state-change", ({ audio, video, screen } = {}) => {
      const roomId = socketToRoom[socket.id];
      const room = rooms[roomId];
      if (!room || !room.participants[socket.id]) return;

      const participant = room.participants[socket.id];
      const isHost = participant.isOrganizer;
      let clearedScreenSocketId = null;

      if (audio !== undefined) {
        participant.audio = isHost
          ? Boolean(audio)
          : Boolean(audio && room.permissions.allowMic);
      }
      if (video !== undefined) {
        participant.video = isHost
          ? Boolean(video)
          : Boolean(video && room.permissions.allowCam);
      }
      if (screen !== undefined) {
        const nextScreen = isHost
          ? Boolean(screen)
          : Boolean(screen && room.permissions.allowScreen);

        if (nextScreen) {
          Object.values(room.participants).forEach((p) => {
            if (p.socketId !== socket.id && p.screen) {
              p.screen = false;
              clearedScreenSocketId = p.socketId;
            }
          });
        }
        participant.screen = nextScreen;
      }

      io.to(roomId).emit("participant-media-updated", {
        socketId: socket.id,
        audio: participant.audio,
        video: participant.video,
        screen: participant.screen,
        clearedScreenSocketId,
      });
    });

    socket.on("host-update-permissions", (newPermissions = {}) => {
      const roomId = socketToRoom[socket.id];
      const room = rooms[roomId];
      if (!room || room.organizerSocketId !== socket.id) return;

      room.permissions = {
        ...room.permissions,
        ...newPermissions,
      };

      Object.values(room.participants).forEach((p) => {
        if (p.isOrganizer) return;

        if (!room.permissions.allowMic && p.audio) {
          p.audio = false;
          io.to(p.socketId).emit("host-enforced-action", {
            type: "force-mute-mic",
            reason: "Organizer disabled participant microphones.",
          });
        }

        if (!room.permissions.allowCam && p.video) {
          p.video = false;
          io.to(p.socketId).emit("host-enforced-action", {
            type: "force-disable-cam",
            reason: "Organizer disabled participant cameras.",
          });
        }

        if (!room.permissions.allowScreen && p.screen) {
          p.screen = false;
          io.to(p.socketId).emit("host-enforced-action", {
            type: "force-stop-screen",
            reason: "Organizer disabled participant screen sharing.",
          });
        }
      });

      scheduleRoomSync(io, roomId);
    });

    socket.on("host-moderate-participant", ({ targetSocketId, action } = {}) => {
      const roomId = socketToRoom[socket.id];
      const room = rooms[roomId];
      if (!room || room.organizerSocketId !== socket.id) return;

      if (action === "mute-all") {
        Object.values(room.participants).forEach((p) => {
          if (!p.isOrganizer) {
            p.audio = false;
            io.to(p.socketId).emit("host-enforced-action", {
              type: "force-mute-mic",
              reason: "Organizer muted everyone.",
            });
          }
        });
        scheduleRoomSync(io, roomId);
        return;
      }

      if (action === "end-meeting-for-all") {
        Meeting.updateMany(
          { meetingCode: roomId },
          { $set: { status: "completed", isScheduled: false } },
        ).catch(() => {});

        io.to(roomId).emit("meeting-ended-by-host", {
          message: "The Organizer has ended the meeting for everyone.",
        });
        Object.keys(room.participants).forEach((sid) => {
          io.sockets.sockets.get(sid)?.leave(roomId);
          delete socketToRoom[sid];
        });
        Object.keys(room.waitingList).forEach((sid) => {
          io.to(sid).emit("meeting-ended-by-host", {
            message: "The meeting has ended.",
          });
          delete socketToRoom[sid];
        });
        if (syncTimers[roomId]) {
          clearTimeout(syncTimers[roomId]);
          delete syncTimers[roomId];
        }
        delete rooms[roomId];
        return;
      }

      const target = room.participants[targetSocketId];
      if (!target || target.isOrganizer) return;

      if (action === "mute-mic") {
        target.audio = false;
        io.to(targetSocketId).emit("host-enforced-action", {
          type: "force-mute-mic",
          reason: "The Organizer muted your microphone.",
        });
        io.to(roomId).emit("participant-media-updated", {
          socketId: targetSocketId,
          audio: target.audio,
          video: target.video,
          screen: target.screen,
        });
      } else if (action === "disable-cam") {
        target.video = false;
        io.to(targetSocketId).emit("host-enforced-action", {
          type: "force-disable-cam",
          reason: "The Organizer turned off your camera.",
        });
        io.to(roomId).emit("participant-media-updated", {
          socketId: targetSocketId,
          audio: target.audio,
          video: target.video,
          screen: target.screen,
        });
      } else if (action === "stop-screen") {
        target.screen = false;
        io.to(targetSocketId).emit("host-enforced-action", {
          type: "force-stop-screen",
          reason: "The Organizer stopped your screen share.",
        });
        io.to(roomId).emit("participant-media-updated", {
          socketId: targetSocketId,
          audio: target.audio,
          video: target.video,
          screen: target.screen,
        });
      } else if (action === "kick") {
        delete room.participants[targetSocketId];
        delete socketToRoom[targetSocketId];
        io.sockets.sockets.get(targetSocketId)?.leave(roomId);

        io.to(targetSocketId).emit("kicked-from-room", {
          message: "You have been removed from the meeting by the Organizer.",
        });
        io.to(roomId).emit("user-left", targetSocketId);
      }
    });

    socket.on("chat-message", (data, senderName, options = {}) => {
      const roomId = socketToRoom[socket.id];
      const room = rooms[roomId];
      if (!room || !room.participants[socket.id]) return;

      const sender = room.participants[socket.id];
      const isHost = sender.isOrganizer;
      const { chatMode } = room.permissions;

      if (chatMode === "disabled" && !isHost) {
        socket.emit("host-enforced-action", {
          type: "chat-blocked",
          reason: "Chat is currently disabled by the Organizer.",
        });
        return;
      }

      const requestedToSocketId = options?.toSocketId || null;
      let scope = "everyone";
      let recipientSocketId = null;
      let recipientName = "Everyone";

      if (chatMode === "host_only" && !isHost) {
        scope = "direct";
        recipientSocketId = room.organizerSocketId;
        recipientName =
          room.participants[room.organizerSocketId]?.name || "Organizer";
      } else if (requestedToSocketId && requestedToSocketId !== "everyone") {
        scope = "direct";
        recipientSocketId = requestedToSocketId;
        recipientName =
          room.participants[requestedToSocketId]?.name || "Participant";
      }

      const msgPayload = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        sender: sender.name || senderName || "Participant",
        senderSocketId: socket.id,
        isOrganizer: isHost,
        data,
        scope,
        toSocketId: recipientSocketId,
        toName: recipientName,
        timestamp: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };

      if (room.messages.length >= MAX_CHAT_HISTORY) {
        room.messages.shift();
      }
      room.messages.push(msgPayload);

      if (scope === "direct" && recipientSocketId) {
        io.to(recipientSocketId).emit(
          "chat-message",
          data,
          msgPayload.sender,
          socket.id,
          msgPayload,
        );
        if (recipientSocketId !== socket.id) {
          io.to(socket.id).emit(
            "chat-message",
            data,
            msgPayload.sender,
            socket.id,
            msgPayload,
          );
        }
      } else {
        io.to(roomId).emit(
          "chat-message",
          data,
          msgPayload.sender,
          socket.id,
          msgPayload,
        );
      }
    });

    socket.on("disconnect", () => {
      const roomId = socketToRoom[socket.id];
      delete socketToRoom[socket.id];
      if (!roomId || !rooms[roomId]) return;

      const room = rooms[roomId];
      const wasWaiting = Boolean(room.waitingList[socket.id]);
      delete room.waitingList[socket.id];

      let wasOrganizer = false;
      if (room.participants[socket.id]) {
        wasOrganizer = room.organizerSocketId === socket.id;
        delete room.participants[socket.id];
        socket.leave(roomId);

        socket.to(roomId).emit("user-left", socket.id);

        if (wasOrganizer) {
          const remainingIds = Object.keys(room.participants);
          if (remainingIds.length > 0) {
            const nextHostSid = remainingIds[0];
            room.organizerSocketId = nextHostSid;
            room.participants[nextHostSid].isOrganizer = true;
          } else {
            room.organizerSocketId = null;
          }
        }
      }

      if (
        Object.keys(room.participants).length === 0 &&
        Object.keys(room.waitingList).length === 0
      ) {
        if (syncTimers[roomId]) {
          clearTimeout(syncTimers[roomId]);
          delete syncTimers[roomId];
        }
        delete rooms[roomId];
        Meeting.updateMany(
          { meetingCode: roomId },
          { $set: { status: "completed", isScheduled: false } },
        ).catch(() => {});
      } else if (wasOrganizer) {
        scheduleRoomSync(io, roomId);
      } else if (wasWaiting) {
        notifyHostWaitingList(io, room);
      }
    });
  });

  return io;
};

export default connectToSocket;
