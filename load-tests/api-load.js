import http from "k6/http";
import { check, group, sleep } from "k6";

const BASE_URL = __ENV.BASE_URL || "http://localhost:8000";
const TOKEN = __ENV.QA_TOKEN || "";

export const options = {
  stages: [
    { duration: "15s", target: 10 }, // Smoke & connection pool warm-up
    { duration: "30s", target: 30 }, // Average concurrent load
    { duration: "30s", target: 60 }, // Stress peak
    { duration: "15s", target: 0 }, // Graceful ramp-down
  ],
  thresholds: {
    http_req_failed: ["rate<0.01"], // Less than 1% failed requests
    http_req_duration: ["p(95)<400"], // 95% of responses under 400ms
    "http_req_duration{endpoint:meeting_details}": ["p(95)<300"],
    "http_req_duration{endpoint:vault_list}": ["p(95)<500"],
  },
};

export function setup() {
  if (!TOKEN) {
    throw new Error("Missing QA_TOKEN. Run: set QA_TOKEN=your_token_here");
  }

  const res = http.post(
    `${BASE_URL}/api/meeting/create`,
    JSON.stringify({
      token: TOKEN,
      title: "k6 Load Test Room",
      isScheduled: false,
      waitingRoomEnabled: false,
    }),
    { headers: { "Content-Type": "application/json" } },
  );

  if (res.status < 200 || res.status >= 300) {
    throw new Error(
      `setup() failed to create room: HTTP ${res.status} ${res.body}`,
    );
  }

  const body = res.json();
  return { roomCode: body.meetingCode };
}

export default function (data) {
  const encodedToken = encodeURIComponent(TOKEN);

  group("Meeting Details (Public)", () => {
    const res = http.get(`${BASE_URL}/api/meeting/details/${data.roomCode}`, {
      tags: { endpoint: "meeting_details" },
    });
    check(res, { "details 200": (r) => r.status === 200 });
  });

  group("User Profile", () => {
    const res = http.get(
      `${BASE_URL}/api/auth/get_user_profile?token=${encodedToken}`,
      { tags: { endpoint: "user_profile" } },
    );
    check(res, { "profile 200": (r) => r.status === 200 });
  });

  group("Scheduled Meetings", () => {
    const res = http.get(
      `${BASE_URL}/api/meeting/scheduled?token=${encodedToken}`,
      { tags: { endpoint: "scheduled_meetings" } },
    );
    check(res, { "scheduled 200": (r) => r.status === 200 });
  });

  group("Vault Summary List", () => {
    const res = http.get(
      `${BASE_URL}/api/vault/user/list?token=${encodedToken}`,
      { tags: { endpoint: "vault_list" } },
    );
    check(res, { "vault list 200": (r) => r.status === 200 });
  });

  sleep(0.5);
}

export function teardown(data) {
  if (data?.roomCode && TOKEN) {
    http.del(
      `${BASE_URL}/api/meeting/${data.roomCode}?token=${encodeURIComponent(TOKEN)}`,
    );
  }
}
