import { User } from "../models/users.model.js";

const AUTH_CACHE_TTL_MS = 30_000;
const AUTH_CACHE_MAX_SIZE = 1000;
const authCache = new Map();

/**
 * Extracts bearer token strictly from HTTP headers.
 * Intentionally rejects req.query.token so session credentials never leak
 * into Render access logs, browser history, or Referer headers.
 */
export function extractBearerToken(req) {
  const authHeader = String(req.headers.authorization || "").trim();
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }
  const altHeader = String(req.headers["x-auth-token"] || "").trim();
  return altHeader || "";
}

/**
 * Shared cached token verification used by Express middleware and Socket.IO.
 */
export async function verifySessionToken(token) {
  const cleanToken = String(token || "").trim();
  if (!cleanToken) {
    return {
      errorStatus: 401,
      errorMessage: "Authentication required.",
    };
  }

  const now = Date.now();
  const cached = authCache.get(cleanToken);
  if (cached && cached.expiresAt > now) {
    if (
      cached.user.tokenExpiry &&
      new Date(cached.user.tokenExpiry).getTime() <= now
    ) {
      authCache.delete(cleanToken);
    } else {
      return { user: cached.user, token: cleanToken };
    }
  }

  const user = await User.findOne({ token: cleanToken })
    .select("_id name username email tokenExpiry")
    .lean();

  if (
    !user ||
    (user.tokenExpiry && new Date(user.tokenExpiry).getTime() <= now)
  ) {
    authCache.delete(cleanToken);
    return {
      errorStatus: 401,
      errorMessage: "Invalid or expired session. Please sign in again.",
    };
  }

  if (authCache.size >= AUTH_CACHE_MAX_SIZE) {
    const oldestKey = authCache.keys().next().value;
    if (oldestKey) authCache.delete(oldestKey);
  }
  authCache.set(cleanToken, { user, expiresAt: now + AUTH_CACHE_TTL_MS });

  return { user, token: cleanToken };
}

export function invalidateAuthToken(token) {
  if (token) authCache.delete(String(token).trim());
}

/**
 * Express middleware for all protected REST routes.
 * Attaches req.user and req.authToken; returns 401 on missing/invalid/expired tokens.
 */
export async function requireAuth(req, res, next) {
  try {
    const token = extractBearerToken(req);
    const result = await verifySessionToken(token);
    if (result.errorStatus) {
      return res
        .status(result.errorStatus)
        .json({ message: result.errorMessage });
    }
    req.user = result.user;
    req.authToken = result.token;
    return next();
  } catch (err) {
    console.error("[requireAuth] error:", err.message);
    return res.status(500).json({ message: "Authentication check failed." });
  }
}
