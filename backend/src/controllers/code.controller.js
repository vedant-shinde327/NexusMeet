import { Meeting } from "../models/meeting.model.js";
import {
  executeSandboxedCode,
  SUPPORTED_LANGUAGES,
} from "../services/codeRunner.service.js";
import { checkRoomCodeAccess } from "./socketManagers.js";

const COOLDOWN_MS = 3000;
const MAX_CODE_LENGTH = 65536;
const MAX_STDIN_LENGTH = 16384;
const MAX_COOLDOWN_ENTRIES = 2000;
const lastRunByUser = new Map();

export const runCode = async (req, res) => {
  try {
    const user = req.user;
    const token = req.authToken;
    const { roomId, socketId, language, code, stdin = "" } = req.body || {};

    // Verify Host status (in-memory Socket room first, strict organizer DB record fallback)
    if (roomId) {
      const cleanRoomId = String(roomId).trim();
      let { allowed } = checkRoomCodeAccess(
        cleanRoomId,
        { ...user, token },
        socketId,
      );

      if (!allowed) {
        // Strictly check organizer records (non-empty organizerToken) so participant
        // history rows created via add_to_activity can never escalate to Host
        const orgMeeting = await Meeting.findOne({
          meetingCode: cleanRoomId,
          organizerToken: { $nin: [null, ""] },
        })
          .select("organizerToken user_id")
          .lean();

        if (
          orgMeeting &&
          (orgMeeting.organizerToken === token ||
            orgMeeting.user_id === user.username)
        ) {
          allowed = true;
        }
      }

      if (!allowed) {
        return res.status(403).json({
          message: "Host has not enabled code execution for participants.",
        });
      }
    }

    if (!language || !SUPPORTED_LANGUAGES[language]) {
      return res
        .status(400)
        .json({ message: "Unsupported programming language." });
    }
    if (typeof code !== "string" || !code.trim()) {
      return res.status(400).json({ message: "Source code cannot be empty." });
    }
    if (code.length > MAX_CODE_LENGTH) {
      return res
        .status(413)
        .json({ message: "Code exceeds maximum size limit (64 KB)." });
    }

    const safeStdin = typeof stdin === "string" ? stdin : "";
    if (safeStdin.length > MAX_STDIN_LENGTH) {
      return res
        .status(413)
        .json({
          message: "Standard input exceeds maximum size limit (16 KB).",
        });
    }

    const now = Date.now();
    const prevRun = lastRunByUser.get(user.username) || 0;
    if (now - prevRun < COOLDOWN_MS) {
      const waitSec = Math.ceil((COOLDOWN_MS - (now - prevRun)) / 1000);
      return res
        .status(429)
        .json({ message: `Please wait ${waitSec}s before running again.` });
    }

    if (lastRunByUser.size >= MAX_COOLDOWN_ENTRIES) {
      for (const [k, ts] of lastRunByUser.entries()) {
        if (now - ts >= COOLDOWN_MS) lastRunByUser.delete(k);
      }
      if (lastRunByUser.size >= MAX_COOLDOWN_ENTRIES) lastRunByUser.clear();
    }
    lastRunByUser.set(user.username, now);

    const result = await executeSandboxedCode({
      language,
      code,
      stdin: safeStdin,
    });
    return res.status(200).json({
      ...result,
      executedBy: user.name || user.username,
      ranAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[code.controller] runCode error:", err.message);
    return res
      .status(502)
      .json({ message: "Code execution service failed. Please try again." });
  }
};
