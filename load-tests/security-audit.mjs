import fs from "fs";
import { io } from "socket.io-client";

const BASE_URL = process.env.BASE_URL || "http://localhost:8000";
const RUN_ID = Date.now().toString().slice(-6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const authHeaders = (token, json = false) => ({
  Authorization: `Bearer ${token}`,
  ...(json ? { "Content-Type": "application/json" } : {}),
});

async function registerAndLogin(fullName, username, password) {
  const regRes = await fetch(`${BASE_URL}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: fullName, username, password }),
  });
  if (!regRes.ok && regRes.status !== 409) {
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
  if (!data.token) throw new Error(`No token returned for ${username}`);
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

  const hostUser = `sec_host_${RUN_ID}`;
  const partUser = `sec_part_${RUN_ID}`;
  const attackerUser = `sec_atk_${RUN_ID}`;

  const [hostToken, partToken, attackerToken] = await Promise.all([
    registerAndLogin("Sec Host", hostUser, "SecPass@123"),
    registerAndLogin("Sec Participant", partUser, "SecPass@123"),
    registerAndLogin("Sec Attacker", attackerUser, "SecPass@123"),
  ]);

  // Create room using Authorization: Bearer header
  const createRes = await fetch(`${BASE_URL}/api/meeting/create`, {
    method: "POST",
    headers: authHeaders(hostToken, true),
    body: JSON.stringify({
      organizerName: "Sec Host",
      title: "Security Audit Room",
      isScheduled: false,
      waitingRoomEnabled: false,
    }),
  });
  if (!createRes.ok) {
    throw new Error(
      `Create meeting failed: HTTP ${createRes.status} ${await createRes.text()}`,
    );
  }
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

  // Participant also writes a history row (tests the old participant->host escalation bug)
  await fetch(`${BASE_URL}/api/auth/add_to_activity`, {
    method: "POST",
    headers: authHeaders(partToken, true),
    body: JSON.stringify({ meeting_code: roomCode }),
  });

  // SEC-02: Socket role guard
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

  // Host ends meeting cleanly
  hostSock.emit("host-moderate-participant", {
    targetSocketId: null,
    action: "end-meeting-for-all",
  });
  await sleep(1200);
  hostSock.close();
  partSock.close();

  // Host saves shared + private notes
  const hostNotesRes = await fetch(`${BASE_URL}/api/vault/${roomCode}/notes`, {
    method: "PATCH",
    headers: authHeaders(hostToken, true),
    body: JSON.stringify({
      meetingNotes: "Public action item",
      hostPrivateNotes: "TOP_SECRET_HOST_EVALUATION",
    }),
  });
  if (!hostNotesRes.ok) {
    throw new Error(`Host notes save failed: HTTP ${hostNotesRes.status}`);
  }

  // SEC-03: Unauthenticated access rejected (401)
  const unauthGet = await fetch(`${BASE_URL}/api/vault/${roomCode}`);
  const unauthPatch = await fetch(`${BASE_URL}/api/vault/${roomCode}/notes`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ meetingNotes: "hack" }),
  });
  const unauthDel = await fetch(`${BASE_URL}/api/vault/${roomCode}`, {
    method: "DELETE",
  });
  const unauthCreate = await fetch(`${BASE_URL}/api/meeting/create`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: "fake_token_bypass", title: "Spam" }),
  });
  record(
    "SEC-03",
    "Unauthenticated & Forged-Body Access Rejected (401)",
    unauthGet.status === 401 &&
      unauthPatch.status === 401 &&
      unauthDel.status === 401 &&
      unauthCreate.status === 401,
    `GET=${unauthGet.status}, PATCH=${unauthPatch.status}, DELETE=${unauthDel.status}, CREATE=${unauthCreate.status}`,
  );

  // SEC-04: Forged Bearer token rejected (401)
  const badTokRes = await fetch(`${BASE_URL}/api/vault/${roomCode}`, {
    headers: authHeaders("forged_invalid_token_12345"),
  });
  record(
    "SEC-04",
    "Invalid/Forged Bearer Token Rejected (401)",
    badTokRes.status === 401,
    `HTTP ${badTokRes.status}`,
  );

  // SEC-05: Admitted Participant (even with add_to_activity row) cannot edit Host notes (403)
  const partPatch = await fetch(`${BASE_URL}/api/vault/${roomCode}/notes`, {
    method: "PATCH",
    headers: authHeaders(partToken, true),
    body: JSON.stringify({
      meetingNotes: "Tampered by participant",
      hostPrivateNotes: "Overwritten",
    }),
  });
  record(
    "SEC-05",
    "Participant Blocked from Editing Vault Notes (403)",
    partPatch.status === 403,
    `HTTP ${partPatch.status}`,
  );

  // SEC-06: Participant Vault strips host-only fields server-side
  const partVaultRes = await fetch(`${BASE_URL}/api/vault/${roomCode}`, {
    headers: authHeaders(partToken),
  });
  const partVaultText = await partVaultRes.text();
  const hostVaultRes = await fetch(`${BASE_URL}/api/vault/${roomCode}`, {
    headers: authHeaders(hostToken),
  });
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

  // SEC-07: BOLA Read Guard
  const atkGet = await fetch(`${BASE_URL}/api/vault/${roomCode}`, {
    headers: authHeaders(attackerToken),
  });
  record(
    "SEC-07",
    "BOLA Read Guard (Uninvited Account Blocked with 403)",
    atkGet.status === 403,
    `HTTP ${atkGet.status}`,
  );

  // SEC-08: BOLA Delete Isolation
  const atkDel = await fetch(`${BASE_URL}/api/vault/${roomCode}`, {
    method: "DELETE",
    headers: authHeaders(attackerToken),
  });
  const atkDelBody = await atkDel.json().catch(() => ({}));
  const hostStillHasVault = await fetch(`${BASE_URL}/api/vault/${roomCode}`, {
    headers: authHeaders(hostToken),
  });
  record(
    "SEC-08",
    "BOLA Delete Isolation (Attacker Cannot Delete Host Vault)",
    (atkDelBody.deletedCount || 0) === 0 && hostStillHasVault.status === 200,
    `attackerDeletedCount=${atkDelBody.deletedCount ?? "n/a"}, hostVaultAfterAttack=HTTP ${hostStillHasVault.status}`,
  );

  // SEC-09: Valid token in URL query string MUST be rejected (401)
  const queryTokRes = await fetch(
    `${BASE_URL}/api/vault/${roomCode}?token=${encodeURIComponent(hostToken)}`,
  );
  record(
    "SEC-09",
    "Query-String Token Rejected (Header-Only Auth Enforced)",
    queryTokRes.status === 401,
    `HTTP ${queryTokRes.status}`,
  );

  // SEC-10: Participant history MUST NOT leak Host's organizerToken
  const partHistRes = await fetch(`${BASE_URL}/api/auth/get_all_activity`, {
    headers: authHeaders(partToken),
  });
  const partHistText = await partHistRes.text();
  const leakedHostToken =
    partHistText.includes(hostToken) || partHistText.includes("organizerToken");
  record(
    "SEC-10",
    "History Endpoint Strips Host organizerToken (No Account Takeover)",
    partHistRes.status === 200 && !leakedHostToken,
    `HTTP ${partHistRes.status}, leakedHostToken=${leakedHostToken}`,
  );

  // SEC-11: Authorized Host Delete removes record + Logout invalidates token immediately
  const hostDel = await fetch(`${BASE_URL}/api/vault/${roomCode}`, {
    method: "DELETE",
    headers: authHeaders(hostToken),
  });
  const hostDelBody = await hostDel.json().catch(() => ({}));
  await fetch(`${BASE_URL}/api/vault/${roomCode}`, {
    method: "DELETE",
    headers: authHeaders(partToken),
  });
  const postDelGet = await fetch(`${BASE_URL}/api/vault/${roomCode}`, {
    headers: authHeaders(hostToken),
  });
  await fetch(`${BASE_URL}/api/auth/logout`, {
    method: "POST",
    headers: authHeaders(hostToken),
  });
  const postLogoutRes = await fetch(`${BASE_URL}/api/auth/get_user_profile`, {
    headers: authHeaders(hostToken),
  });
  record(
    "SEC-11",
    "Host Delete + Immediate Server-Side Logout Invalidation",
    hostDel.status === 200 &&
      (hostDelBody.deletedCount || 0) >= 1 &&
      postDelGet.status === 404 &&
      postLogoutRes.status === 401,
    `DELETE=${hostDel.status} (count=${hostDelBody.deletedCount}), postDelGET=${postDelGet.status}, postLogoutProfile=${postLogoutRes.status}`,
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
    `\nSecurity Audit Complete: ${passedCount}/${checks.length} passed.`,
  );
  if (!summary.allPassed) process.exitCode = 1;
}

run().catch((err) => {
  console.error("Security audit crashed:", err);
  process.exit(1);
});
