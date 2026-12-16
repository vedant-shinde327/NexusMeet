import fs from "fs";

const k6Exists = fs.existsSync("k6-summary.json");
const sockExists = fs.existsSync("socket-summary.json");

if (!k6Exists || !sockExists) {
  console.error("Run both k6 and socket-stress.mjs first.");
  process.exit(1);
}

const k6 = JSON.parse(fs.readFileSync("k6-summary.json", "utf-8"));
const sock = JSON.parse(fs.readFileSync("socket-summary.json", "utf-8"));

const dur =
  k6.metrics?.http_req_duration?.values || k6.metrics?.http_req_duration || {};
const reqs = k6.metrics?.http_reqs?.values || k6.metrics?.http_reqs || {};
const failed =
  k6.metrics?.http_req_failed?.values || k6.metrics?.http_req_failed || {};

const failRatePct = ((failed.rate ?? failed.value ?? 0) * 100).toFixed(2);
const p95Ms = Number(dur["p(95)"] || 0).toFixed(2);
const medMs = Number(dur.med || 0).toFixed(2);
const maxMs = Number(dur.max || 0).toFixed(2);
const rps = Number(reqs.rate || 0).toFixed(2);
const totalReqs = reqs.count || 0;

const k6Passed = Number(p95Ms) < 400 && Number(failRatePct) < 1;
const overallPassed = k6Passed && sock.passed;

const lines = [
  "# NexusMeet QA Test Report — Phase 2 (API Load & 50-User Socket Stress)",
  "",
  `- **Execution Date:** ${new Date().toLocaleString("en-IN")}`,
  `- **Target Backend:** \`http://localhost:8000\``,
  `- **Release Gate Verdict:** **${overallPassed ? "PASS — Ready for Phase 3 (LiveKit SFU & Frontend Memory Audit)" : "FAIL — Bottleneck or Limit Breach Detected"}**`,
  "",
  "## 2A. REST API Load Test (Grafana k6 — 10 → 30 → 60 VUs)",
  "",
  "| Metric | Result | SLA Gate | Status |",
  "| :--- | :--- | :--- | :--- |",
  `| Total HTTP Requests | ${totalReqs} (${rps} req/s) | Informational | INFO |`,
  `| Error Rate (\`http_req_failed\`) | ${failRatePct}% | < 1.00% | ${Number(failRatePct) < 1 ? "PASS" : "FAIL"} |`,
  `| Median Latency (\`p50\`) | ${medMs} ms | Informational | INFO |`,
  `| Tail Latency (\`p95\`) | ${p95Ms} ms | < 400 ms | ${Number(p95Ms) < 400 ? "PASS" : "FAIL"} |`,
  `| Peak Latency (\`max\`) | ${maxMs} ms | Informational | INFO |`,
  "",
  "## 2B. Socket.IO 50-Participant Room Stress Test",
  "",
  "| Check | Result | Expected | Status |",
  "| :--- | :--- | :--- | :--- |",
  `| Active Users Admitted | ${sock.totalAdmitted} | 50 | ${sock.totalAdmitted === 50 ? "PASS" : "FAIL"} |`,
  `| 51st User Rejected (\`join-denied\`) | ${sock.cap51Rejected} | true | ${sock.cap51Rejected ? "PASS" : "FAIL"} |`,
  `| Join Latency (\`p50 / p95 / max\`) | ${sock.joinLatencyMs.p50} / ${sock.joinLatencyMs.p95} / ${sock.joinLatencyMs.max} ms | < 500 ms p95 | ${sock.joinLatencyMs.p95 < 500 ? "PASS" : "FAIL"} |`,
  `| Chat Fan-Out Deliveries | ${sock.chatBroadcast.delivered} / ${sock.chatBroadcast.expectedMin} | >= ${sock.chatBroadcast.expectedMin} | ${sock.chatBroadcast.delivered >= sock.chatBroadcast.expectedMin ? "PASS" : "FAIL"} |`,
  `| Chat Broadcast Latency (\`p50 / p95\`) | ${sock.chatBroadcast.p50Ms} / ${sock.chatBroadcast.p95Ms} ms | < 250 ms p95 | ${sock.chatBroadcast.p95Ms < 250 ? "PASS" : "FAIL"} |`,
  `| End-Meeting Broadcast Received | ${sock.endMeetingReceived} / 50 | 50 | ${sock.endMeetingReceived === 50 ? "PASS" : "FAIL"} |`,
  `| Unexpected Disconnects | ${sock.unexpectedDisconnects} | 0 | ${sock.unexpectedDisconnects === 0 ? "PASS" : "FAIL"} |`,
  `| Vault Persistence (50 Attendees / 15 Chats) | HTTP ${sock.vaultVerification.httpStatus} (${sock.vaultVerification.savedAttendees} / ${sock.vaultVerification.savedChats}) | 200 (50 / 15) | ${sock.vaultVerification.httpStatus === 200 && sock.vaultVerification.savedAttendees === 50 && sock.vaultVerification.savedChats === 15 ? "PASS" : "FAIL"} |`,
];

fs.writeFileSync("QA_REPORT_PHASE2.md", lines.join("\n"), "utf-8");
console.log("Generated load-tests/QA_REPORT_PHASE2.md");
