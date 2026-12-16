# NexusMeet QA Test Report — Phase 2 (API Load & 50-User Socket Stress)

- **Execution Date:** 17/12/2026, 12:51:40 am
- **Target Backend:** `http://localhost:8000`
- **Release Gate Verdict:** **FAIL — Bottleneck or Limit Breach Detected**

## 2A. REST API Load Test (Grafana k6 — 10 → 30 → 60 VUs)

| Metric | Result | SLA Gate | Status |
| :--- | :--- | :--- | :--- |
| Total HTTP Requests | 6326 (68.02 req/s) | Informational | INFO |
| Error Rate (`http_req_failed`) | 0.00% | < 1.00% | PASS |
| Median Latency (`p50`) | 152.95 ms | Informational | INFO |
| Tail Latency (`p95`) | 886.19 ms | < 400 ms | FAIL |
| Peak Latency (`max`) | 1331.28 ms | Informational | INFO |

## 2B. Socket.IO 50-Participant Room Stress Test

| Check | Result | Expected | Status |
| :--- | :--- | :--- | :--- |
| Active Users Admitted | 50 | 50 | PASS |
| 51st User Rejected (`join-denied`) | true | true | PASS |
| Join Latency (`p50 / p95 / max`) | 66.03 / 151.48 / 180.9 ms | < 500 ms p95 | PASS |
| Chat Fan-Out Deliveries | 735 / 735 | >= 735 | PASS |
| Chat Broadcast Latency (`p50 / p95`) | 5 / 55 ms | < 250 ms p95 | PASS |
| End-Meeting Broadcast Received | 50 / 50 | 50 | PASS |
| Unexpected Disconnects | 0 | 0 | PASS |
| Vault Persistence (50 Attendees / 15 Chats) | HTTP 200 (50 / 15) | 200 (50 / 15) | PASS |