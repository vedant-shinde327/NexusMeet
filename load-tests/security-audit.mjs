import fs from "fs";
import { io } from "socket.io-client";

const BASE_URL = process.env.BASE_URL || "http://localhost:8000";
const RUN_ID = Date.now().toString().slice(-6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function registerAndLogin(fullName, username, password) {
  const regRes = await fetch(`${BASE_URL}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: fullName, username, password }),
  });
  if (!regRes.ok && regRes.status !== 302 && regRes.status !== 409) {
    throw new Error(
      `Register failed for ${username}: HTTP ${regRes.status} ${await regRes.text()}`,
    );
  }

  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (!loginRes.ok) {
    throw new Error(
      `Login failed for ${username}: HTTP ${loginRes.status} ${await loginRes.text()}`,
    );
  }
  const data = await loginRes.json();
  if (!data.token) {
    throw new Error(`No token returned from login for ${username}`);
  }
  return data.token;
}

function connectSocket() {
  return new Promise((resolve, reject) => {
    const s = io(BASE_URL, {
      transports: ["websocket"],
      extraHeaders: { Origin: "http://localhost:5173" },
      reconnection: false,
      timeout: 10_000,
    });
    const t = setTimeout(() => {
      s.close();
      reject(new Error("Socket connect timeout"));
    }, 10_000);
    s.once("connect", () => {
      clearTimeout(t);
      resolve(s);
    });
    s.once("connect_error", (err) => {
      clearTimeout(t);
      reject(err);
    });
  });
}

async function run() {
  const checks = [];
  const record = (id, name, passed, detail) => {
    checks.push({ id, name, passed: Boolean(passed), detail });
    console.log(`[${passed ? "PASS" : "FAIL"}] ${id}: ${name} — ${detail}`);
  };

  // Provision 3 isolated accounts: Host, Admitted Participant, Uninvited Attacker
  const hostUser = `sec_host_${RUN_ID}`;
  const partUser = `sec_part_${RUN_ID}`;
  const attackerUser = `sec_atk_${RUN_ID}`;

  const [hostToken, partToken, attackerToken] = await Promise.all([
    registerAndLogin("Sec Host", hostUser, "SecPass@123"),
    registerAndLogin("Sec Participant", partUser, "SecPass@123"),
    registerAndLogin("Sec Attacker", attackerUser, "SecPass@123"),
  ]);

  // Create a room with waiting room disabled
  const createRes = await fetch(`${BASE_URL}/api/meeting/create`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: hostToken,
      username: hostUser,
      organizerName: "Sec Host",
      title: "Security Audit Room",
      isScheduled: false,
      waitingRoomEnabled: false,
    }),
  });
  const { meetingCode: roomCode } = await createRes.json();

  // SEC-01: HTTP Security Headers
  const poweredBy = createRes.headers.get("x-powered-by");
  const noSniff = createRes.headers.get("x-content-type-options");
  record(
    "SEC-01",
    "HTTP Security Headers (Helmet)",
    !poweredBy && noSniff === "nosniff",
    `x-powered-by=${poweredBy || "none"}, x-content-type-options=${noSniff || "missing"}`,
  );

  // Connect Host + Participant via Socket.IO
  const hostSock = await connectSocket();
  const partSock = await connectSocket();
  let hostReceivedPrematureEnd = false;

  hostSock.on("meeting-ended-by-host", () => {
    hostReceivedPrematureEnd = true;
  });

  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("Host join timeout")), 10_000);
    hostSock.once("join-accepted", () => {
      clearTimeout(t);
      resolve();
    });
    hostSock.emit("request-join-call", {
      path: `http://localhost:5173/meeting/${roomCode}`,
      name: "Sec Host",
      token: hostToken,
      isNewMeeting: true,
    });
  });

  await new Promise((resolve, reject) => {
    const t = setTimeout(
      () => reject(new Error("Participant join timeout")),
      10_000,
    );
    partSock.once("join-accepted", () => {
      clearTimeout(t);
      resolve();
    });
    partSock.emit("request-join-call", {
      path: `http://localhost:5173/meeting/${roomCode}`,
      name: "Sec Participant",
      userKey: partUser,
      token: partToken,
      isNewMeeting: false,
    });
  });

  // SEC-02: Participant tries to spoof Host's end-meeting-for-all socket event
  partSock.emit("host-moderate-participant", {
    targetSocketId: null,
    action: "end-meeting-for-all",
  });
  await sleep(700);
  record(
    "SEC-02",
    "Socket Role Guard (Guest cannot emit end-meeting-for-all)",
    !hostReceivedPrematureEnd,
    hostReceivedPrematureEnd
      ? "CRITICAL: Guest terminated Host meeting!"
      : "Server ignored unauthorized host-moderate-participant event",
  );

  // Now Host legitimately ends meeting for all so Vault is written
  hostSock.emit("host-moderate-participant", {
    targetSocketId: null,
    action: "end-meeting-for-all",
  });
  await sleep(1200);
  hostSock.close();
  partSock.close();

  // Host saves both shared and private notes to verify isolation
  const hostNotesRes = await fetch(
    `${BASE_URL}/api/vault/${roomCode}/notes?token=${encodeURIComponent(hostToken)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        meetingNotes: "Public action item",
        hostPrivateNotes: "TOP_SECRET_HOST_EVALUATION",
      }),
    },
  );
  if (!hostNotesRes.ok) {
    throw new Error(`Host notes save failed: HTTP ${hostNotesRes.status}`);
  }

  // SEC-03: Unauthenticated Vault access rejected (401)
  const unauthGet = await fetch(`${BASE_URL}/api/vault/${roomCode}`);
  const unauthPatch = await fetch(`${BASE_URL}/api/vault/${roomCode}/notes`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ meetingNotes: "hack" }),
  });
  const unauthDel = await fetch(`${BASE_URL}/api/vault/${roomCode}`, {
    method: "DELETE",
  });
  record(
    "SEC-03",
    "Unauthenticated Access Rejected (401)",
    unauthGet.status === 401 &&
      unauthPatch.status === 401 &&
      unauthDel.status === 401,
    `GET=${unauthGet.status}, PATCH=${unauthPatch.status}, DELETE=${unauthDel.status}`,
  );

  // SEC-04: Forged / invalid token rejected (401)
  const badTokRes = await fetch(
    `${BASE_URL}/api/vault/${roomCode}?token=forged_invalid_token_12345`,
  );
  record(
    "SEC-04",
    "Invalid/Forged Token Rejected (401)",
    badTokRes.status === 401,
    `HTTP ${badTokRes.status}`,
  );

  // SEC-05: Admitted Participant cannot tamper with Host notes (403)
  const partPatch = await fetch(
    `${BASE_URL}/api/vault/${roomCode}/notes?token=${encodeURIComponent(partToken)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        meetingNotes: "Tampered by participant",
        hostPrivateNotes: "Overwritten",
      }),
    },
  );
  record(
    "SEC-05",
    "Participant Blocked from Editing Vault Notes (403)",
    partPatch.status === 403,
    `HTTP ${partPatch.status}`,
  );

  // SEC-06: Participant Vault response strips host-only fields server-side
  const partVaultRes = await fetch(
    `${BASE_URL}/api/vault/${roomCode}?token=${encodeURIComponent(partToken)}`,
  );
  const partVaultText = await partVaultRes.text();
  const hostVaultRes = await fetch(
    `${BASE_URL}/api/vault/${roomCode}?token=${encodeURIComponent(hostToken)}`,
  );
  const hostVaultText = await hostVaultRes.text();
  const hostHasPrivate = hostVaultText.includes("TOP_SECRET_HOST_EVALUATION");
  const partStripped =
    partVaultRes.status === 200 &&
    !partVaultText.includes("TOP_SECRET_HOST_EVALUATION") &&
    !partVaultText.includes("hostPrivateNotes") &&
    !partVaultText.includes("integrityEvents");
  record(
    "SEC-06",
    "Server-Side Stripping of Host Telemetry & Private Notes",
    hostHasPrivate && partStripped,
    `hostHasPrivate=${hostHasPrivate}, participantStatus=${partVaultRes.status}, strippedClean=${partStripped}`,
  );

  // SEC-07: BOLA / IDOR Read — Uninvited 3rd user blocked (403)
  const atkGet = await fetch(
    `${BASE_URL}/api/vault/${roomCode}?token=${encodeURIComponent(attackerToken)}`,
  );
  record(
    "SEC-07",
    "BOLA Read Guard (Uninvited Account Blocked with 403)",
    atkGet.status === 403,
    `HTTP ${atkGet.status}`,
  );

  // SEC-08: BOLA / IDOR Delete — Uninvited 3rd user cannot wipe Host's Vault
  const atkDel = await fetch(
    `${BASE_URL}/api/vault/${roomCode}?token=${encodeURIComponent(attackerToken)}`,
    { method: "DELETE" },
  );
  const atkDelBody = await atkDel.json().catch(() => ({}));
  const hostStillHasVault = await fetch(
    `${BASE_URL}/api/vault/${roomCode}?token=${encodeURIComponent(hostToken)}`,
  );
  record(
    "SEC-08",
    "BOLA Delete Isolation (Attacker Cannot Delete Host Vault)",
    (atkDelBody.deletedCount || 0) === 0 && hostStillHasVault.status === 200,
    `attackerDeletedCount=${atkDelBody.deletedCount ?? "n/a"}, hostVaultAfterAttack=HTTP ${hostStillHasVault.status}`,
  );

  // SEC-09: Authorized Host Delete actually removes DB record & subsequent GET returns 404
  const hostDel = await fetch(
    `${BASE_URL}/api/vault/${roomCode}?token=${encodeURIComponent(hostToken)}`,
    { method: "DELETE" },
  );
  const hostDelBody = await hostDel.json().catch(() => ({}));
  const postDelGet = await fetch(
    `${BASE_URL}/api/vault/${roomCode}?token=${encodeURIComponent(hostToken)}`,
  );
  record(
    "SEC-09",
    "Host Delete Permanently Removes Record (deletedCount >= 1 & 404 after)",
    hostDel.status === 200 &&
      (hostDelBody.deletedCount || 0) >= 1 &&
      postDelGet.status === 404,
    `DELETE=HTTP ${hostDel.status} (deletedCount=${hostDelBody.deletedCount}), followUpGET=HTTP ${postDelGet.status}`,
  );

  const passedCount = checks.filter((c) => c.passed).length;
  const summary = {
    executedAt: new Date().toISOString(),
    roomCode,
    total: checks.length,
    passed: passedCount,
    failed: checks.length - passedCount,
    allPassed: passedCount === checks.length,
    checks,
  };

  fs.writeFileSync("security-summary.json", JSON.stringify(summary, null, 2));
  console.log(
    `\nSecurity Audit Complete: ${passedCount}/${checks.length} passed. Wrote load-tests/security-summary.json`,
  );

  if (!summary.allPassed) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error("Security audit crashed:", err);
  process.exit(1);
});
