import fs from "fs";
import { io } from "socket.io-client";

const BASE_URL = process.env.BASE_URL || "http://localhost:8000";
const TOKEN = process.env.QA_TOKEN || "";
const TARGET_GUESTS = 49; // 1 Host + 49 Guests = 50 (MAX_PARTICIPANTS_PER_ROOM)
const CHAT_BURST_COUNT = 15;
const MEDIA_BURST_COUNT = 20;

if (!TOKEN) {
  console.error("Missing QA_TOKEN. Run: set QA_TOKEN=your_token_here");
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function percentile(arr, p) {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.ceil((p / 100) * sorted.length) - 1,
  );
  return Number(sorted[idx].toFixed(2));
}

function connectSocket() {
  return new Promise((resolve, reject) => {
    const socket = io(BASE_URL, {
      transports: ["websocket"],
      extraHeaders: { Origin: "http://localhost:5173" },
      reconnection: false,
      timeout: 10_000,
    });
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error("Socket connect timeout"));
    }, 10_000);

    socket.once("connect", () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once("connect_error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function run() {
  const startedAt = Date.now();
  const sockets = [];
  const joinLatencies = [];
  const chatLatencies = [];
  let unexpectedDisconnects = 0;
  let endedReceivedCount = 0;
  let chatDeliveredTotal = 0;
  let mediaDeliveredTotal = 0;

  // 1. Create a room with waiting room disabled so all 49 guests enter immediately
  const createRes = await fetch(`${BASE_URL}/api/meeting/create`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: TOKEN,
      title: "Socket.IO 50-User Stress Room",
      isScheduled: false,
      waitingRoomEnabled: false,
    }),
  });
  if (!createRes.ok) {
    throw new Error(`Failed to create stress room: HTTP ${createRes.status}`);
  }
  const { meetingCode: roomCode } = await createRes.json();
  console.log(`[1/6] Created stress room: ${roomCode}`);

  // 2. Host joins first
  const hostSocket = await connectSocket();
  sockets.push(hostSocket);
  await new Promise((resolve, reject) => {
    const t = setTimeout(
      () => reject(new Error("Host join-accepted timeout")),
      10_000,
    );
    hostSocket.once("join-accepted", () => {
      clearTimeout(t);
      resolve();
    });
    hostSocket.emit("request-join-call", {
      path: `http://localhost:5173/meeting/${roomCode}`,
      name: "Stress Host",
      token: TOKEN,
      isNewMeeting: true,
      audio: true,
      video: true,
    });
  });
  hostSocket.on("meeting-ended-by-host", () => {
    endedReceivedCount += 1;
  });
  console.log("[2/6] Host admitted.");

  // 3. Stagger-join 49 guests (50 total active participants)
  let admittedGuests = 0;
  for (let i = 1; i <= TARGET_GUESTS; i++) {
    const s = await connectSocket();
    sockets.push(s);

    const t0 = performance.now();
    await new Promise((resolve, reject) => {
      const t = setTimeout(
        () => reject(new Error(`Guest ${i} join timeout`)),
        10_000,
      );
      s.once("join-accepted", () => {
        clearTimeout(t);
        joinLatencies.push(performance.now() - t0);
        admittedGuests += 1;
        resolve();
      });
      s.once("join-denied", (p) => {
        clearTimeout(t);
        reject(new Error(`Guest ${i} unexpectedly denied: ${p?.message}`));
      });
      s.emit("request-join-call", {
        path: `http://localhost:5173/meeting/${roomCode}`,
        name: `LoadGuest ${i}`,
        userKey: `load_guest_${i}`,
        isNewMeeting: false,
        audio: false,
        video: false,
      });
    });

    s.on("meeting-ended-by-host", () => {
      endedReceivedCount += 1;
    });
    s.on("participant-media-updated", () => {
      mediaDeliveredTotal += 1;
    });
    s.on("chat-message", (data) => {
      chatDeliveredTotal += 1;
      const match = String(data).match(/ts:(\d+)/);
      if (match) {
        chatLatencies.push(Date.now() - Number(match[1]));
      }
    });
    s.on("disconnect", (reason) => {
      if (reason !== "io client disconnect") unexpectedDisconnects += 1;
    });

    await sleep(35);
  }
  console.log(
    `[3/6] Admitted ${admittedGuests}/${TARGET_GUESTS} guests (50 total).`,
  );

  // 4. Verify 51st participant is rejected by MAX_PARTICIPANTS_PER_ROOM cap
  const overflowSocket = await connectSocket();
  const overflowDenied = await new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), 5_000);
    overflowSocket.once("join-denied", () => {
      clearTimeout(t);
      resolve(true);
    });
    overflowSocket.once("join-accepted", () => {
      clearTimeout(t);
      resolve(false);
    });
    overflowSocket.emit("request-join-call", {
      path: `http://localhost:5173/meeting/${roomCode}`,
      name: "Overflow Guest 51",
      userKey: "load_guest_51",
      isNewMeeting: false,
    });
  });
  overflowSocket.close();
  console.log(`[4/6] 51st user capacity guard enforced: ${overflowDenied}`);

  // 5. Fire chat + media broadcast storm across all 50 active sockets
  for (let i = 0; i < CHAT_BURST_COUNT; i++) {
    const sender = sockets[(i % (sockets.length - 1)) + 1];
    sender.emit(
      "chat-message",
      `Load msg #${i + 1} ts:${Date.now()}`,
      `LoadGuest ${i + 1}`,
    );
    await sleep(40);
  }
  for (let i = 0; i < MEDIA_BURST_COUNT; i++) {
    const sender = sockets[(i % (sockets.length - 1)) + 1];
    sender.emit("media-state-change", { audio: i % 2 === 0 });
    await sleep(25);
  }
  await sleep(600);
  console.log(
    `[5/6] Broadcast storm complete (chat deliveries=${chatDeliveredTotal}, media deliveries=${mediaDeliveredTotal}).`,
  );

  // 6. End meeting for all & verify 50-row Vault persistence
  hostSocket.emit("host-moderate-participant", {
    targetSocketId: null,
    action: "end-meeting-for-all",
  });
  await sleep(1500);

  const vaultRes = await fetch(
    `${BASE_URL}/api/vault/${roomCode}?token=${encodeURIComponent(TOKEN)}`,
  );
  const vaultData = vaultRes.ok ? await vaultRes.json() : null;
  const savedAttendees = vaultData?.vault?.attendance?.length || 0;
  const savedChats = vaultData?.vault?.chatSnapshot?.length || 0;

  // Clean up all client sockets + delete test vault doc
  sockets.forEach((s) => s.close());
  await fetch(
    `${BASE_URL}/api/vault/${roomCode}?token=${encodeURIComponent(TOKEN)}`,
    { method: "DELETE" },
  ).catch(() => {});

  const expectedChatDeliveries = CHAT_BURST_COUNT * TARGET_GUESTS; // 49 guests listening
  const summary = {
    roomCode,
    durationSec: Number(((Date.now() - startedAt) / 1000).toFixed(2)),
    totalAdmitted: admittedGuests + 1,
    targetCapacity: TARGET_GUESTS + 1,
    cap51Rejected: overflowDenied,
    joinLatencyMs: {
      p50: percentile(joinLatencies, 50),
      p95: percentile(joinLatencies, 95),
      max: percentile(joinLatencies, 100),
    },
    chatBroadcast: {
      sent: CHAT_BURST_COUNT,
      delivered: chatDeliveredTotal,
      expectedMin: expectedChatDeliveries,
      p50Ms: percentile(chatLatencies, 50),
      p95Ms: percentile(chatLatencies, 95),
      maxMs: percentile(chatLatencies, 100),
    },
    mediaBroadcastDeliveries: mediaDeliveredTotal,
    endMeetingReceived: endedReceivedCount,
    unexpectedDisconnects,
    vaultVerification: {
      httpStatus: vaultRes.status,
      savedAttendees,
      savedChats,
    },
    passed:
      admittedGuests + 1 === 50 &&
      overflowDenied &&
      endedReceivedCount === 50 &&
      unexpectedDisconnects === 0 &&
      vaultRes.status === 200 &&
      savedAttendees === 50 &&
      savedChats === CHAT_BURST_COUNT,
  };

  fs.writeFileSync("socket-summary.json", JSON.stringify(summary, null, 2));
  console.log("[6/6] Wrote load-tests/socket-summary.json");
  console.log(JSON.stringify(summary, null, 2));

  if (!summary.passed) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error("Socket stress test crashed:", err);
  process.exit(1);
});
