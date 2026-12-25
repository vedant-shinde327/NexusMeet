import { AccessToken } from "livekit-server-sdk";
import { Server } from "socket.io";
import * as Y from "yjs";
import { verifySessionToken } from "../middleware/requireAuth.js";
import { Meeting } from "../models/meeting.model.js";
import { createSocketRateLimiter } from "../utils/socketRateLimiter.js";

const socketLimiter = createSocketRateLimiter();

const MAX_PARTICIPANTS_PER_ROOM = 50;
const MAX_CHAT_HISTORY = 500;
const EARLY_JOIN_WINDOW_MS = 5 * 60 * 1000;
const EMPTY_ROOM_GRACE_MS = 2 * 60 * 1000;

const PROD_ORIGINS = (
  process.env.FRONTEND_URL || "https://nexusmeetfrontend-wyus.onrender.com"
)
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

const DEV_ORIGINS =
  process.env.NODE_ENV === "production"
    ? []
    : [
        "http://localhost:5173",
        "http://localhost:5174",
        "http://localhost:4173",
      ];

const ALLOWED_ORIGINS = [...new Set([...PROD_ORIGINS, ...DEV_ORIGINS])];

const MAX_CHAT_LEN = 2000;
const MAX_YJS_UPDATE_BYTES = 64 * 1024;
const MAX_YJS_DOC_CHARS = 150_000;
const MAX_AWARENESS_BYTES = 16 * 1024;
const ALLOWED_INTEGRITY_TYPES = new Set([
  "tab_hidden",
  "window_blur",
  "large_paste",
]);

const rooms = {};
const roomLoadPromises = {};
const socketToRoom = {};
const syncTimers = {};

const emptyRoomTimers = {};

const cancelEmptyRoomTimer = (roomId) => {
  if (emptyRoomTimers[roomId]) {
    clearTimeout(emptyRoomTimers[roomId]);
    delete emptyRoomTimers[roomId];
  }
};

const STARTER_SNIPPETS = {
  javascript: `// NexusMeet Collaborative Code Arena (JavaScript)\nfunction solve(input) {\n  console.log("Hello from NexusMeet!", input);\n}\n\nsolve("Ready to code");\n`,
  python: `# NexusMeet Collaborative Code Arena (Python)\ndef solve():\n    print("Hello from NexusMeet!")\n\nif __name__ == "__main__":\n    solve()\n`,
  cpp: `// NexusMeet Collaborative Code Arena (C++)\n#include <iostream>\nusing namespace std;\n\nint main() {\n    cout << "Hello from NexusMeet!" << endl;\n    return 0;\n}\n`,
  java: `// NexusMeet Collaborative Code Arena (Java)\npublic class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello from NexusMeet!");\n    }\n}\n`,
  c: `// NexusMeet Collaborative Code Arena (C)\n#include <stdio.h>\n\nint main() {\n    printf("Hello from NexusMeet!\\n");\n    return 0;\n}\n`,
};

const URL_REGEX = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi;
const MAX_CHAT_SNAPSHOT = 500;
const MAX_SHARED_LINKS = 100;

function extractUrls(text = "") {
  const matches = String(text).match(URL_REGEX) || [];
  return matches
    .map((u) => u.replace(/[.,);:!?]+$/, ""))
    .filter((u) => u.length >= 10 && u.length <= 2048);
}

function resolveParticipantName(participant, fallback = "") {
  const candidate =
    participant?.displayName ||
    participant?.name ||
    participant?.username ||
    participant?.userName ||
    fallback;
  return String(candidate || "").trim();
}

function ensureRoomVaultTrackers(room) {
  if (!room.vaultTrackers) {
    room.vaultTrackers = {
      startedAt: new Date(),
      attendanceMap: new Map(),
      attendeeUsernames: new Set(),
      chatLog: [],
      sharedLinksMap: new Map(),
    };
  } else {
    if (!room.vaultTrackers.attendanceMap)
      room.vaultTrackers.attendanceMap = new Map();
    if (!room.vaultTrackers.attendeeUsernames)
      room.vaultTrackers.attendeeUsernames = new Set();
    if (!room.vaultTrackers.chatLog) room.vaultTrackers.chatLog = [];
    if (!room.vaultTrackers.sharedLinksMap)
      room.vaultTrackers.sharedLinksMap = new Map();
  }
  return room.vaultTrackers;
}

function recordAttendanceJoin(
  room,
  socketId,
  { username, displayName, isOrganizer = false } = {},
) {
  try {
    if (!room || !socketId) return;
    const trackers = ensureRoomVaultTrackers(room);
    const stored = room.participants?.[socketId];

    const resolvedDisplay =
      String(displayName || "").trim() ||
      resolveParticipantName(stored) ||
      String(username || "").trim() ||
      `Guest-${String(socketId).slice(-4)}`;

    const resolvedUser =
      String(username || "").trim() ||
      String(stored?.accountUsername || stored?.username || "").trim() ||
      resolvedDisplay;

    const role = isOrganizer ? "Host" : "Participant";
    const normUser = resolvedUser.toLowerCase();
    const normDisplay = resolvedDisplay.toLowerCase();

    // Separate key per role (and per socketId for anonymous guests) so 2 users NEVER merge into 1
    const isGenericGuest =
      !normUser || normUser === "guest" || normUser.startsWith("guest-");
    const key = isGenericGuest
      ? `socket:${socketId}`
      : `${role.toLowerCase()}:${normUser}`;

    if (normUser && !isGenericGuest) trackers.attendeeUsernames.add(normUser);
    if (normDisplay && normDisplay !== "guest")
      trackers.attendeeUsernames.add(normDisplay);

    const now = new Date();
    let entry = trackers.attendanceMap.get(key);
    if (!entry) {
      entry = {
        username: resolvedUser,
        displayName: resolvedDisplay,
        role,
        firstJoinedAt: now,
        lastLeftAt: null,
        totalSec: 0,
        activeSockets: new Map(),
      };
      trackers.attendanceMap.set(key, entry);
    } else {
      // Upgrade display name if a real name arrives later
      if (resolvedDisplay && !resolvedDisplay.startsWith("Guest-")) {
        entry.displayName = resolvedDisplay;
      }
      if (isOrganizer) entry.role = "Host";
    }

    if (!entry.activeSockets.has(socketId)) {
      entry.activeSockets.set(socketId, Date.now());
    }
  } catch (err) {
    console.error("[recordAttendanceJoin] error (non-fatal):", err.message);
  }
}

function recordAttendanceLeave(room, socketId) {
  try {
    const trackers = room?.vaultTrackers;
    if (!trackers?.attendanceMap || !socketId) return;
    const nowMs = Date.now();

    for (const entry of trackers.attendanceMap.values()) {
      if (entry.activeSockets.has(socketId)) {
        const joinedMs = entry.activeSockets.get(socketId);
        entry.activeSockets.delete(socketId);
        const elapsedSec = Math.max(1, Math.round((nowMs - joinedMs) / 1000));
        entry.totalSec += elapsedSec;
        entry.lastLeftAt = new Date(nowMs);
      }
    }
  } catch (err) {
    console.error("[recordAttendanceLeave] error (non-fatal):", err.message);
  }
}

function recordChatMessage(room, sender, message) {
  if (!room || !message) return;
  const trackers = ensureRoomVaultTrackers(room);
  const cleanMsg = String(message).trim();
  if (!cleanMsg) return;

  const timestamp = new Date();
  trackers.chatLog.push({
    sender: String(sender || "Guest").slice(0, 80),
    message: cleanMsg.slice(0, 2000),
    timestamp,
  });
  if (trackers.chatLog.length > MAX_CHAT_SNAPSHOT) {
    trackers.chatLog.shift();
  }

  for (const url of extractUrls(cleanMsg)) {
    if (
      !trackers.sharedLinksMap.has(url) &&
      trackers.sharedLinksMap.size < MAX_SHARED_LINKS
    ) {
      trackers.sharedLinksMap.set(url, {
        url,
        sharedBy: String(sender || "Guest").slice(0, 80),
        sharedAt: timestamp,
      });
    }
  }
}

async function persistRoomVault(roomId, room, { markCompleted = false } = {}) {
  if (!room) return;
  // CRITICAL: Once End Meeting for All saves the Vault, do not let later disconnects overwrite it
  if (room.vaultFinalized && !markCompleted) return;
  if (markCompleted) room.vaultFinalized = true;

  const now = new Date();
  const nowMs = now.getTime();
  const trackers = room.vaultTrackers;

  const startedAt = trackers?.startedAt || now;
  const meetingDurationSec = Math.max(
    1,
    Math.round((nowMs - startedAt.getTime()) / 1000),
  );

  const attendanceEntries = trackers?.attendanceMap
    ? Array.from(trackers.attendanceMap.values())
    : [];

  const attendance = attendanceEntries.map((entry) => {
    let extraActiveSec = 0;
    for (const joinedMs of entry.activeSockets.values()) {
      extraActiveSec = Math.max(
        extraActiveSec,
        Math.round((nowMs - joinedMs) / 1000),
      );
    }
    const durationSec = Math.min(
      meetingDurationSec,
      entry.totalSec + extraActiveSec,
    );
    const attendancePercent = Math.min(
      100,
      Math.round((durationSec / meetingDurationSec) * 100),
    );
    return {
      username: entry.username || entry.displayName || "Participant",
      displayName: entry.displayName || entry.username || "Participant",
      role: entry.role || "Participant",
      firstJoinedAt: entry.firstJoinedAt || startedAt,
      lastLeftAt: entry.activeSockets.size > 0 ? now : entry.lastLeftAt || now,
      durationSec,
      attendancePercent,
      status: attendancePercent >= 75 ? "Present" : "Partial",
    };
  });

  attendance.sort((a, b) => {
    if (a.role !== b.role) return a.role === "Host" ? -1 : 1;
    return b.durationSec - a.durationSec;
  });

  const updateSet = {
    expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
    "vault.startedAt": startedAt,
    "vault.endedAt": now,
    "vault.durationSec": meetingDurationSec,
    "vault.attendeeUsernames": trackers?.attendeeUsernames
      ? Array.from(trackers.attendeeUsernames)
      : [],
    "vault.attendance": attendance,
    "vault.chatSnapshot": Array.isArray(trackers?.chatLog)
      ? trackers.chatLog
      : [],
    "vault.sharedLinks": trackers?.sharedLinksMap
      ? Array.from(trackers.sharedLinksMap.values())
      : [],
  };

  if (room.code && room.code.yDoc) {
    try {
      updateSet["vault.codeUsed"] = true;
      updateSet["vault.codeLanguage"] = room.code.language;
      updateSet["vault.finalCode"] = room.code.yDoc
        .getText("monaco")
        .toString();
      updateSet["vault.executionHistory"] = room.code.executionHistory || [];
      updateSet["vault.interviewModeUsed"] = Boolean(room.code.interviewMode);
      updateSet["vault.integrityEvents"] = room.code.integrityEvents || [];
    } catch (err) {
      console.error("[persistRoomVault] yDoc read skipped:", err.message);
    }
  }

  if (markCompleted) {
    updateSet.status = "completed";
    updateSet.isScheduled = false;
  }
  try {
    const res = await Meeting.updateMany(
      { meetingCode: roomId },
      { $set: updateSet },
    );
    console.log(
      `[persistRoomVault] room=${roomId} matched=${res.matchedCount} attendees=${attendance.length} codeUsed=${Boolean(updateSet["vault.codeUsed"])}`,
    );
  } catch (err) {
    console.error(
      `[persistRoomVault] DB write failed for ${roomId}:`,
      err.message,
    );
  }
}

export function checkRoomCodeAccess(roomId, user, socketId) {
  const room = rooms[roomId];
  if (!room) return { allowed: true, isOrganizer: false };

  const normalize = (v) =>
    String(v || "")
      .trim()
      .toLowerCase();
  const dbUsername = normalize(user?.username);
  const dbName = normalize(user?.name);
  const userToken = user?.token;

  // Match by in-memory organizer token or live organizer socket ID
  const matchesToken = Boolean(
    userToken && room.organizerToken && room.organizerToken === userToken,
  );
  const matchesSocketId = Boolean(
    socketId && room.organizerSocketId && socketId === room.organizerSocketId,
  );

  // Use Object.entries so we inspect the actual socketId key (`sid`), not just `p.socketId`
  const matchesParticipant = Object.entries(room.participants || {}).some(
    ([sid, p]) => {
      const isHostEntry =
        sid === room.organizerSocketId || Boolean(p?.isOrganizer);
      if (!isHostEntry) return false;

      const pName = normalize(p?.username || p?.name);
      return (
        (socketId && sid === socketId) ||
        (userToken && p?.token === userToken) ||
        (dbUsername && pName === dbUsername) ||
        (dbName && pName === dbName)
      );
    },
  );

  if (matchesToken || matchesSocketId || matchesParticipant) {
    return { allowed: true, isOrganizer: true };
  }

  return {
    allowed: Boolean(room.code?.allowGuestRun),
    isOrganizer: false,
  };
}

function isRoomHost(room, socket) {
  if (!room || !socket) return false;
  return (
    socket.id === room.organizerSocketId ||
    Boolean(room.participants?.[socket.id]?.isOrganizer)
  );
}

function toUint8Array(data) {
  if (!data) return null;
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (Array.isArray(data)) return new Uint8Array(data);
  if (data.type === "Buffer" && Array.isArray(data.data))
    return new Uint8Array(data.data);
  if (typeof data === "object") return new Uint8Array(Object.values(data));
  return null;
}

function ensureRoomCodeState(room) {
  if (!room.code) {
    const yDoc = new Y.Doc();
    yDoc.getText("monaco").insert(0, STARTER_SNIPPETS.javascript);
    room.code = {
      isOpen: false,
      language: "javascript",
      allowGuestWrite: false,
      allowGuestRun: false,
      interviewMode: false,
      yDoc,
      lastOutput: null,
      executionHistory: [],
      integrityEvents: [],
    };
  }
  return room.code;
}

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
        organizerToken: dbMeeting?.organizerToken || null,
        organizerName: dbMeeting?.organizerName || "Organizer",
        admittedKeys: new Set(),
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
    cancelEmptyRoomTimer(roomId);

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
      accountUsername = null,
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
      accountUsername: accountUsername || null,
      isOrganizer: Boolean(isOrganizer),
      audio: Boolean(finalAudio),
      video: Boolean(finalVideo),
      screen: false,
    };

    // RESTORED: Actually register the participant in the room!
    room.participants[socket.id] = participantObj;
    if (isOrganizer) {
      room.organizerSocketId = socket.id;
    }

    if (userKey) {
      if (!room.admittedKeys) room.admittedKeys = new Set();
      room.admittedKeys.add(String(userKey).trim().toLowerCase());
    }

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

    // Record Vault attendance ONCE using the real fields (userKey + name)
    recordAttendanceJoin(room, socket.id, {
      username:
        participantObj.accountUsername ||
        participantObj.userKey ||
        participantObj.name,
      displayName: participantObj.name,
      isOrganizer: participantObj.isOrganizer,
    });

    console.log(
      `[admit] room=${roomId} count=${Object.keys(room.participants).length} users=`,
      Object.values(room.participants).map((p) => p.name),
    );
  };

  io.on("connection", (socket) => {
    socket.on("request-join-call", async (payload) => {
      if (!socketLimiter.allow(socket, "join", { limit: 6, windowMs: 30_000 }))
        return;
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

      let accountUsername = null;
      if (token) {
        try {
          const auth = await verifySessionToken(token);
          if (!auth.errorStatus && auth.user) {
            if (auth.user.username) {
              userKey = auth.user.username;
              accountUsername = auth.user.username;
            }
            if ((!name || name === "Participant") && auth.user.name) {
              name = auth.user.name;
            }
          }
        } catch (err) {
          console.error("Token lookup error in socket:", err.message);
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

      const alreadyAdmitted = Boolean(
        userKey && room.admittedKeys?.has(String(userKey).trim().toLowerCase()),
      );

      if (
        isOrganizer ||
        !room.permissions.waitingRoomEnabled ||
        alreadyAdmitted
      ) {
        await admitParticipantToRoom(socket, roomId, {
          name,
          userKey,
          accountUsername,
          isOrganizer,
          audio: initialAudio,
          video: initialVideo,
          reclaimedOrganizer,
        });
        return;
      }

      cancelEmptyRoomTimer(roomId);

      room.waitingList[socket.id] = {
        socketId: socket.id,
        name,
        userKey,
        accountUsername,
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
      if (
        !socketLimiter.allow(socket, "signal", { limit: 60, windowMs: 10_000 })
      )
        return;
      const myRoom = socketToRoom[socket.id];
      if (!myRoom || !toId || socketToRoom[toId] !== myRoom) return;
      io.to(toId).emit("signal", socket.id, message);
    });

    // Delta-only broadcast for high-frequency mic/cam/screen toggles
    socket.on("media-state-change", ({ audio, video, screen } = {}) => {
      const roomId = socketToRoom[socket.id];
      const room = rooms[roomId];
      if (
        !socketLimiter.allow(socket, "media", { limit: 25, windowMs: 10_000 })
      )
        return;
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

    socket.on(
      "host-moderate-participant",
      async ({ targetSocketId, action } = {}) => {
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
          await persistRoomVault(roomId, room, { markCompleted: true });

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
          cancelEmptyRoomTimer(roomId);
          if (syncTimers[roomId]) {
            clearTimeout(syncTimers[roomId]);
            delete syncTimers[roomId];
          }
          if (syncTimers[roomId]) {
            clearTimeout(syncTimers[roomId]);
            delete syncTimers[roomId];
          }
          if (room.code?.yDoc) {
            room.code.yDoc.destroy();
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

          if (target.userKey) {
            room.admittedKeys?.delete(
              String(target.userKey).trim().toLowerCase(),
            );
          }

          io.to(targetSocketId).emit("kicked-from-room", {
            message: "You have been removed from the meeting by the Organizer.",
          });
          io.to(roomId).emit("user-left", targetSocketId);
        }
      },
    );

    socket.on("chat-message", (data, senderName, options = {}) => {
      if (!socketLimiter.allow(socket, "chat", { limit: 12, windowMs: 10_000 }))
        return;
      const roomId = socketToRoom[socket.id];
      const room = rooms[roomId];
      if (!room || !room.participants[socket.id]) return;

      const cleanData = String(data ?? "")
        .trim()
        .slice(0, MAX_CHAT_LEN);
      if (!cleanData) return;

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
      } else if (
        requestedToSocketId &&
        requestedToSocketId !== "everyone" &&
        room.participants[requestedToSocketId]
      ) {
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
        data: cleanData,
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
      recordChatMessage(room, msgPayload.sender, cleanData);

      if (scope === "direct" && recipientSocketId) {
        io.to(recipientSocketId).emit(
          "chat-message",
          cleanData,
          msgPayload.sender,
          socket.id,
          msgPayload,
        );
        if (recipientSocketId !== socket.id) {
          io.to(socket.id).emit(
            "chat-message",
            cleanData,
            msgPayload.sender,
            socket.id,
            msgPayload,
          );
        }
      } else {
        io.to(roomId).emit(
          "chat-message",
          cleanData,
          msgPayload.sender,
          socket.id,
          msgPayload,
        );
      }
    });

    socket.on("disconnect", () => {
      // Always clean up per-socket rate-limiter state before any early return
      socketLimiter.cleanup(socket.id);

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

      recordAttendanceLeave(room, socket.id);

      const isRoomEmpty =
        Object.keys(room.participants).length === 0 &&
        Object.keys(room.waitingList).length === 0;

      if (isRoomEmpty) {
        // Save a non-finalized backup immediately without locking the room
        persistRoomVault(roomId, room, { markCompleted: false });

        // Delay room destruction & completion so refreshes/reconnections don't kill the call
        cancelEmptyRoomTimer(roomId);
        emptyRoomTimers[roomId] = setTimeout(() => {
          delete emptyRoomTimers[roomId];
          const currentRoom = rooms[roomId];
          if (!currentRoom) return;

          const stillEmpty =
            Object.keys(currentRoom.participants).length === 0 &&
            Object.keys(currentRoom.waitingList).length === 0;
          if (!stillEmpty) return;

          if (syncTimers[roomId]) {
            clearTimeout(syncTimers[roomId]);
            delete syncTimers[roomId];
          }
          delete rooms[roomId];

          const isFutureScheduled =
            Boolean(currentRoom.isScheduled) &&
            currentRoom.scheduledAt &&
            Date.now() < new Date(currentRoom.scheduledAt).getTime();

          persistRoomVault(roomId, currentRoom, {
            markCompleted: !isFutureScheduled,
          }).finally(() => {
            if (currentRoom.code?.yDoc) {
              currentRoom.code.yDoc.destroy();
            }
          });
        }, EMPTY_ROOM_GRACE_MS);
      } else if (wasOrganizer) {
        scheduleRoomSync(io, roomId);
      } else if (wasWaiting) {
        notifyHostWaitingList(io, room);
      }
    });

    // HOST-ONLY: Open or close Code Arena for the whole room
    socket.on("code:toggle-mode", ({ roomId, isOpen }) => {
      const room = rooms[roomId];
      if (!room) {
        console.warn(
          `[code:toggle-mode] BLOCKED: room "${roomId}" not found. Active rooms:`,
          Object.keys(rooms),
        );
        return;
      }
      const participant = room.participants?.[socket.id];
      if (!participant) {
        console.warn(
          `[code:toggle-mode] BLOCKED: socket ${socket.id} not in room.participants`,
        );
        return;
      }
      if (!isRoomHost(room, socket)) {
        console.warn(
          `[code:toggle-mode] BLOCKED: socket ${socket.id} is not host. organizerSocketId=${room.organizerSocketId}`,
        );
        return;
      }

      // Keep organizerSocketId synced if host matched via participant.isOrganizer
      room.organizerSocketId = socket.id;
      socket.join(roomId);

      const codeState = ensureRoomCodeState(room);
      codeState.isOpen = Boolean(isOpen);

      io.to(roomId).emit("code:mode-updated", {
        isOpen: codeState.isOpen,
        language: codeState.language,
        allowGuestWrite: codeState.allowGuestWrite,
        allowGuestRun: codeState.allowGuestRun,
        interviewMode: codeState.interviewMode,
        toggledBy: resolveParticipantName(participant, "Host"),
      });
    });

    // Late-joiner check: tells a newly joined user if Code Arena is already open
    socket.on("code:get-mode", ({ roomId }) => {
      const room = rooms[roomId];
      if (!room || !room.participants?.[socket.id]) return;
      socket.join(roomId);
      if (!room.code) return;

      socket.emit("code:mode-updated", {
        isOpen: room.code.isOpen,
        language: room.code.language,
        allowGuestWrite: room.code.allowGuestWrite,
        allowGuestRun: room.code.allowGuestRun,
        interviewMode: room.code.interviewMode,
        toggledBy: null, // silent sync on join (no toast)
      });
    });

    // Full CRDT state snapshot when CodeArena mounts or reconnects
    socket.on("code:sync-request", ({ roomId } = {}) => {
      if (
        !socketLimiter.allow(socket, "code_sync", {
          limit: 10,
          windowMs: 30_000,
        })
      )
        return;
      const room = rooms[roomId];
      if (!room || !room.participants?.[socket.id]) return;

      socket.join(roomId);
      const codeState = ensureRoomCodeState(room);
      const fullUpdate = Y.encodeStateAsUpdate(codeState.yDoc);

      socket.emit("code:sync-response", {
        update: Buffer.from(fullUpdate),
        language: codeState.language,
        allowGuestWrite: codeState.allowGuestWrite,
        allowGuestRun: codeState.allowGuestRun,
        interviewMode: codeState.interviewMode,
        lastOutput: codeState.lastOutput,
        integrityEvents: isRoomHost(room, socket)
          ? codeState.integrityEvents
          : [],
      });
    });

    // Relay binary Yjs CRDT delta immediately (O(1) broadcast, bounded size)
    socket.on("code:yjs-update", ({ roomId, update } = {}) => {
      if (!socketLimiter.allow(socket, "yjs", { limit: 150, windowMs: 10_000 }))
        return;
      const room = rooms[roomId];
      if (!room || !room.participants?.[socket.id]) return;
      const codeState = ensureRoomCodeState(room);

      const isHost = isRoomHost(room, socket);
      if (!isHost && !codeState.allowGuestWrite) return;

      try {
        const uint8 = toUint8Array(update);
        if (!uint8 || uint8.length === 0 || uint8.length > MAX_YJS_UPDATE_BYTES)
          return;
        if (codeState.yDoc.getText("monaco").length > MAX_YJS_DOC_CHARS) return;

        Y.applyUpdate(codeState.yDoc, uint8);
        socket
          .to(roomId)
          .emit("code:yjs-update", { update: Buffer.from(uint8) });
      } catch (err) {
        console.error("[code:yjs-update] failed:", err.message);
      }
    });

    // Relay live remote cursor & selection awareness
    socket.on("code:awareness-update", ({ roomId, update } = {}) => {
      if (
        !socketLimiter.allow(socket, "awareness", {
          limit: 120,
          windowMs: 10_000,
        })
      )
        return;
      const room = rooms[roomId];
      if (!room || !room.participants?.[socket.id]) return;
      const uint8 = toUint8Array(update);
      if (!uint8 || uint8.length === 0 || uint8.length > MAX_AWARENESS_BYTES)
        return;
      socket
        .to(roomId)
        .emit("code:awareness-update", { update: Buffer.from(uint8) });
    });

    // Language switch + optional starter template reset
    socket.on(
      "code:change-language",
      ({ roomId, language, loadTemplate = false } = {}) => {
        if (
          !socketLimiter.allow(socket, "code_lang", {
            limit: 10,
            windowMs: 30_000,
          })
        )
          return;
        const room = rooms[roomId];
        if (!room || !room.participants?.[socket.id]) return;
        if (!STARTER_SNIPPETS[language]) return;
        const codeState = ensureRoomCodeState(room);

        if (!isRoomHost(room, socket) && !codeState.allowGuestWrite) return;

        codeState.language = language;
        if (loadTemplate) {
          const yText = codeState.yDoc.getText("monaco");
          codeState.yDoc.transact(() => {
            yText.delete(0, yText.length);
            yText.insert(0, STARTER_SNIPPETS[language]);
          });
          const fullUpdate = Y.encodeStateAsUpdate(codeState.yDoc);
          io.to(roomId).emit("code:yjs-update", {
            update: Buffer.from(fullUpdate),
          });
        }

        io.to(roomId).emit("code:language-updated", {
          language,
          changedBy: room.participants[socket.id].name || "Participant",
        });
      },
    );

    // Broadcast sandbox run output to all participants
    socket.on("code:broadcast-output", ({ roomId, result } = {}) => {
      if (
        !socketLimiter.allow(socket, "code_output", {
          limit: 15,
          windowMs: 60_000,
        })
      )
        return;
      const room = rooms[roomId];
      if (!room || !room.participants?.[socket.id] || !result) return;
      const codeState = ensureRoomCodeState(room);

      if (!isRoomHost(room, socket) && !codeState.allowGuestRun) return;

      const sanitizedResult = {
        ...result,
        language: String(result.language || codeState.language).slice(0, 32),
        executedBy: String(
          result.executedBy ||
            room.participants[socket.id].name ||
            "Participant",
        ).slice(0, 80),
        stdout: String(result.stdout || "").slice(0, 16384),
        stderr: String(result.stderr || "").slice(0, 16384),
        exitCode: Number.isFinite(Number(result.exitCode))
          ? Number(result.exitCode)
          : 0,
      };

      codeState.lastOutput = sanitizedResult;

      const executedCode =
        typeof result.code === "string" && result.code.trim()
          ? result.code.slice(0, 65536)
          : codeState.yDoc.getText("monaco").toString().slice(0, 65536);

      codeState.executionHistory.push({
        language: sanitizedResult.language,
        executedBy: sanitizedResult.executedBy,
        code: executedCode,
        stdout: sanitizedResult.stdout,
        stderr: sanitizedResult.stderr,
        exitCode: sanitizedResult.exitCode,
        ranAt: new Date(),
      });
      if (codeState.executionHistory.length > 15)
        codeState.executionHistory.shift();

      io.to(roomId).emit("code:output-updated", { result: sanitizedResult });
    });

    // HOST-ONLY: Toggle Guest Write, Guest Run, and Interview Mode
    socket.on(
      "code:host-settings",
      ({ roomId, allowGuestWrite, allowGuestRun, interviewMode } = {}) => {
        if (
          !socketLimiter.allow(socket, "code_settings", {
            limit: 20,
            windowMs: 30_000,
          })
        )
          return;
        const room = rooms[roomId];
        if (!room || !isRoomHost(room, socket)) return;
        const codeState = ensureRoomCodeState(room);

        if (typeof allowGuestWrite === "boolean")
          codeState.allowGuestWrite = allowGuestWrite;
        if (typeof allowGuestRun === "boolean")
          codeState.allowGuestRun = allowGuestRun;
        if (typeof interviewMode === "boolean")
          codeState.interviewMode = interviewMode;

        io.to(roomId).emit("code:settings-updated", {
          allowGuestWrite: codeState.allowGuestWrite,
          allowGuestRun: codeState.allowGuestRun,
          interviewMode: codeState.interviewMode,
        });
      },
    );

    // Candidate telemetry -> Validated & routed exclusively to Organizer
    socket.on("interview:signal", ({ roomId, type, detail = "" } = {}) => {
      if (
        !socketLimiter.allow(socket, "interview_sig", {
          limit: 20,
          windowMs: 60_000,
        })
      )
        return;
      if (!ALLOWED_INTEGRITY_TYPES.has(type)) return;
      const room = rooms[roomId];
      if (!room || !room.participants?.[socket.id]) return;
      if (isRoomHost(room, socket)) return;
      const codeState = room.code;
      if (!codeState?.interviewMode) return;

      const event = {
        username: room.participants[socket.id].name || "Participant",
        type,
        detail: String(detail).slice(0, 120),
        timestamp: new Date().toISOString(),
      };
      codeState.integrityEvents.push(event);
      if (codeState.integrityEvents.length > 50)
        codeState.integrityEvents.shift();

      if (room.organizerSocketId) {
        io.to(room.organizerSocketId).emit("interview:signal-received", event);
      }
    });
  });

  return io;
};

export const flushAllActiveRoomsOnShutdown = async (ioInstance) => {
  const entries = Object.entries(rooms);

  // Clear all pending timers first so nothing holds the Node event loop open
  for (const roomId of Object.keys(emptyRoomTimers)) {
    cancelEmptyRoomTimer(roomId);
  }
  for (const roomId of Object.keys(syncTimers)) {
    clearTimeout(syncTimers[roomId]);
    delete syncTimers[roomId];
  }

  if (entries.length === 0) return;

  console.log(`[shutdown] Flushing ${entries.length} active room(s) to Vault...`);

  await Promise.allSettled(
    entries.map(async ([roomId, room]) => {
      // Close out open attendance intervals so final durationSec is accurate
      for (const sid of Object.keys(room.participants || {})) {
        recordAttendanceLeave(room, sid);
      }

      // Mark completed so users see a finalized Vault instead of rejoining a wiped room
      await persistRoomVault(roomId, room, { markCompleted: true });

      if (room.code?.yDoc) {
        room.code.yDoc.destroy();
      }
      delete rooms[roomId];
    }),
  );

  if (ioInstance) {
    ioInstance.emit("meeting-ended-by-host", {
      message:
        "Server restarted for a scheduled update. Your code, chat, and attendance have been saved to the Vault.",
    });
  }
};

export default connectToSocket;
