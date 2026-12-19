export function createSocketRateLimiter() {
  // Map<socketId, { buckets: Map<string, { count: number, resetAt: number }>, strikes: number }>
  const state = new Map();

  function allow(socket, eventName, { limit, windowMs, maxStrikes = 5 }) {
    const now = Date.now();
    let entry = state.get(socket.id);
    if (!entry) {
      entry = { buckets: new Map(), strikes: 0 };
      state.set(socket.id, entry);
    }

    let bucket = entry.buckets.get(eventName);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 1, resetAt: now + windowMs };
      entry.buckets.set(eventName, bucket);
      return true;
    }

    bucket.count += 1;
    if (bucket.count <= limit) {
      return true;
    }

    entry.strikes += 1;
    console.warn(
      `[socket-rate-limit] blocked event=${eventName} socket=${socket.id} strikes=${entry.strikes}/${maxStrikes}`,
    );

    if (entry.strikes >= maxStrikes) {
      console.warn(`[socket-rate-limit] kicking abusive socket=${socket.id}`);
      socket.emit("rate-limit-exceeded", {
        message: "Disconnected due to excessive event flooding.",
      });
      state.delete(socket.id);
      socket.disconnect(true);
    }
    return false;
  }

  function cleanup(socketId) {
    state.delete(socketId);
  }

  return { allow, cleanup };
}
