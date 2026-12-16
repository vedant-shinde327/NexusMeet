import { User } from "../models/users.model.js";
import { Meeting } from "../models/meeting.model.js";

const VAULT_TTL_MS = 48 * 60 * 60 * 1000;

function isRecordExpired(doc) {
  const now = Date.now();
  if (doc?.expiresAt) {
    return new Date(doc.expiresAt).getTime() <= now;
  }
  const anchor = doc?.vault?.endedAt || doc?.date;
  if (!anchor) return false;
  return now - new Date(anchor).getTime() >= VAULT_TTL_MS;
}

function extractToken(req) {
  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Bearer ")) return authHeader.slice(7).trim();
  return (
    req.headers["x-auth-token"] || req.query.token || req.body?.token || ""
  );
}

const authCache = new Map();
const AUTH_CACHE_TTL_MS = 30_000;

async function authenticateRequest(req) {
  const token = extractToken(req);
  if (!token) {
    return { errorStatus: 401, errorMessage: "Authentication required." };
  }

  const cached = authCache.get(token);
  if (cached && cached.expiresAt > Date.now()) {
    return { user: cached.user, token };
  }

  const user = await User.findOne({ token })
    .select("_id name username tokenExpiry")
    .lean();

  if (!user || (user.tokenExpiry && new Date(user.tokenExpiry) < new Date())) {
    authCache.delete(token);
    return {
      errorStatus: 401,
      errorMessage: "Invalid or expired session. Please sign in again.",
    };
  }

  if (authCache.size > 1000) authCache.clear();
  authCache.set(token, { user, expiresAt: Date.now() + AUTH_CACHE_TTL_MS });
  return { user, token };
}

function resolveUserVaultRole(meetings, user, token) {
  const normUsername = String(user.username || "")
    .trim()
    .toLowerCase();
  const normName = String(user.name || "")
    .trim()
    .toLowerCase();

  // Pick the primary meeting record that holds the populated vault
  const primary =
    meetings.find(
      (m) =>
        m.vault?.endedAt ||
        m.vault?.codeUsed ||
        m.vault?.chatSnapshot?.length > 0,
    ) || meetings[0];

  const isOrganizer = meetings.some(
    (m) =>
      (m.organizerToken && m.organizerToken === token) ||
      (m.user_id &&
        String(m.user_id).toLowerCase() === normUsername &&
        m.isOrganizer !== false),
  );

  // Check if user attended via vault.attendeeUsernames OR has this meeting in their own DB history
  const attendeeSet = new Set(
    (primary?.vault?.attendeeUsernames || []).map((u) =>
      String(u).trim().toLowerCase(),
    ),
  );
  const inHistory = meetings.some(
    (m) => m.user_id && String(m.user_id).toLowerCase() === normUsername,
  );
  const isAttendee =
    isOrganizer ||
    inHistory ||
    (normUsername && attendeeSet.has(normUsername)) ||
    (normName && attendeeSet.has(normName));

  return { primary, isOrganizer, isAttendee };
}

// GET /api/vault/:roomId
export const getMeetingVault = async (req, res) => {
  try {
    const auth = await authenticateRequest(req);
    if (auth.errorStatus) {
      return res.status(auth.errorStatus).json({ message: auth.errorMessage });
    }
    const { user, token } = auth;
    const roomId = String(req.params.roomId || "").trim();
    if (!roomId)
      return res.status(400).json({ message: "Meeting code is required." });

    const meetings = await Meeting.find({ meetingCode: roomId })
      .sort({ date: -1 })
      .lean();
    if (!meetings.length) {
      return res.status(404).json({ message: "Meeting vault not found." });
    }

    const { primary, isOrganizer, isAttendee } = resolveUserVaultRole(
      meetings,
      user,
      token,
    );
    if (!isAttendee) {
      return res.status(403).json({
        message:
          "Access denied. Only verified participants of this session can open its Vault.",
      });
    }

    if (isRecordExpired(primary)) {
      return res.status(410).json({
        message:
          "This Post-Meeting Vault has expired after 48 hours and is no longer available.",
      });
    }

    const rawVault = primary.vault || {};

    // SECURITY: Build response explicitly and STRIP host-only fields for non-organizers
    const sanitizedVault = {
      startedAt: rawVault.startedAt || primary.date,
      endedAt: rawVault.endedAt || null,
      durationSec: rawVault.durationSec || 0,
      codeUsed: Boolean(rawVault.codeUsed),
      codeLanguage: rawVault.codeLanguage || "javascript",
      finalCode: rawVault.finalCode || "",
      executionHistory: rawVault.executionHistory || [],
      interviewModeUsed: Boolean(rawVault.interviewModeUsed),
      meetingNotes: rawVault.meetingNotes || "",
      sharedLinks: rawVault.sharedLinks || [],
      chatSnapshot: rawVault.chatSnapshot || [],
      attendance: rawVault.attendance || [],
      // Only attached for the Organizer
      ...(isOrganizer
        ? {
            integrityEvents: rawVault.integrityEvents || [],
            hostPrivateNotes: rawVault.hostPrivateNotes || "",
          }
        : {}),
    };

    return res.status(200).json({
      meetingCode: primary.meetingCode,
      title: primary.title || `Session ${primary.meetingCode}`,
      status: primary.status || "completed",
      date: primary.date,
      isOrganizer,
      vault: sanitizedVault,
    });
  } catch (err) {
    console.error("[vault.controller] getMeetingVault error:", err.message);
    return res
      .status(500)
      .json({ message: "Failed to load Post-Meeting Vault." });
  }
};

// PATCH /api/vault/:roomId/notes (Host-Only)
export const updateVaultNotes = async (req, res) => {
  try {
    const auth = await authenticateRequest(req);
    if (auth.errorStatus) {
      return res.status(auth.errorStatus).json({ message: auth.errorMessage });
    }
    const { user, token } = auth;
    const roomId = String(req.params.roomId || "").trim();
    const { meetingNotes, hostPrivateNotes } = req.body || {};

    const meetings = await Meeting.find({ meetingCode: roomId }).lean();
    if (!meetings.length) {
      return res.status(404).json({ message: "Meeting vault not found." });
    }

    const { isOrganizer } = resolveUserVaultRole(meetings, user, token);
    if (!isOrganizer) {
      return res
        .status(403)
        .json({ message: "Only the Organizer can edit Vault notes." });
    }

    const patch = {};
    if (typeof meetingNotes === "string") {
      patch["vault.meetingNotes"] = meetingNotes.slice(0, 20000);
    }
    if (typeof hostPrivateNotes === "string") {
      patch["vault.hostPrivateNotes"] = hostPrivateNotes.slice(0, 20000);
    }

    if (Object.keys(patch).length === 0) {
      return res
        .status(400)
        .json({ message: "No valid notes fields provided." });
    }

    await Meeting.updateMany({ meetingCode: roomId }, { $set: patch });
    return res.status(200).json({ message: "Vault notes saved." });
  } catch (err) {
    console.error("[vault.controller] updateVaultNotes error:", err.message);
    return res.status(500).json({ message: "Failed to save Vault notes." });
  }
};

// GET /api/vault/user/list (Lightweight summary badges for /history)
export const listUserVaults = async (req, res) => {
  try {
    const auth = await authenticateRequest(req);
    if (auth.errorStatus) {
      return res.status(auth.errorStatus).json({ message: auth.errorMessage });
    }
    const { user } = auth;

    const normUsername = String(user.username || "")
      .trim()
      .toLowerCase();
    const normName = String(user.name || "")
      .trim()
      .toLowerCase();
    const identityMatches = [
      ...new Set([normUsername, normName].filter(Boolean)),
    ];

    const docs = await Meeting.aggregate([
      {
        $match: {
          $or: [
            { user_id: user.username },
            { "vault.attendeeUsernames": { $in: identityMatches } },
          ],
        },
      },
      { $sort: { date: -1 } },
      { $limit: 50 },
      {
        $project: {
          meetingCode: 1,
          title: 1,
          status: 1,
          date: 1,
          codeUsed: { $ifNull: ["$vault.codeUsed", false] },
          codeLanguage: { $ifNull: ["$vault.codeLanguage", null] },
          durationSec: { $ifNull: ["$vault.durationSec", 0] },
          endedAt: "$vault.endedAt",
          interviewModeUsed: { $ifNull: ["$vault.interviewModeUsed", false] },
          attendeesCount: { $size: { $ifNull: ["$vault.attendance", []] } },
          linksCount: { $size: { $ifNull: ["$vault.sharedLinks", []] } },
          runsCount: { $size: { $ifNull: ["$vault.executionHistory", []] } },
        },
      },
    ]);

    const map = new Map();
    for (const d of docs) {
      const existing = map.get(d.meetingCode);
      const hasVault = Boolean(
        d.endedAt || d.codeUsed || d.status === "completed",
      );
      if (!existing || (hasVault && !existing.hasVault)) {
        map.set(d.meetingCode, {
          meetingCode: d.meetingCode,
          title: d.title || `Session ${d.meetingCode}`,
          status: d.status || "active",
          date: d.date,
          hasVault,
          summary: {
            codeUsed: Boolean(d.codeUsed),
            codeLanguage: d.codeLanguage || null,
            durationSec: d.durationSec || 0,
            attendeesCount: d.attendeesCount || 0,
            linksCount: d.linksCount || 0,
            runsCount: d.runsCount || 0,
            interviewModeUsed: Boolean(d.interviewModeUsed),
          },
        });
      }
    }

    return res.status(200).json({ vaults: Array.from(map.values()) });
  } catch (err) {
    console.error("[vault.controller] listUserVaults error:", err.message);
    return res.status(500).json({ message: "Failed to load vault list." });
  }
};

// DELETE /api/vault/:roomId (Deletes the requesting user's DB record & detaches them from the vault)
export const deleteMeetingHistory = async (req, res) => {
  try {
    const auth = await authenticateRequest(req);
    if (auth.errorStatus) {
      return res.status(auth.errorStatus).json({ message: auth.errorMessage });
    }
    const { user, token } = auth;
    const roomId = String(req.params.roomId || "").trim();
    const recordId = req.query.recordId ? String(req.query.recordId).trim() : null;

    if (!roomId) {
      return res.status(400).json({ message: "Meeting code is required." });
    }

    const normUsername = String(user.username || "").trim().toLowerCase();
    const normName = String(user.name || "").trim().toLowerCase();

    const ownershipFilter = {
      meetingCode: roomId,
      $or: [
        { user_id: user.username },
        { organizerToken: token },
      ],
    };
    if (recordId) {
      ownershipFilter.$or.push({ _id: recordId, user_id: user.username });
    }

    const deleted = await Meeting.deleteMany(ownershipFilter);

    const pullNames = [...new Set([normUsername, normName].filter(Boolean))];
    if (pullNames.length > 0) {
      await Meeting.updateMany(
        { meetingCode: roomId },
        { $pull: { "vault.attendeeUsernames": { $in: pullNames } } },
      );
    }

    return res.status(200).json({
      message: "Session deleted from history and database.",
      deletedCount: deleted.deletedCount,
    });
  } catch (err) {
    console.error("[vault.controller] deleteMeetingHistory error:", err.message);
    return res.status(500).json({ message: "Failed to delete session record." });
  }
};
