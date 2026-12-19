import server from "../environment.js";

let lastWarmupAt = 0;

export function warmupBackend() {
  const now = Date.now();
  if (now - lastWarmupAt < 30_000) return;
  lastWarmupAt = now;

  try {
    fetch(`${server}/`, {
      method: "GET",
      mode: "cors",
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Ignore warm-up network errors
  }
}
