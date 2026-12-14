// backend/src/controllers/code.controller.js
import { User } from "../models/users.model.js";
import { Meeting } from "../models/meeting.model.js";
import {
  executeSandboxedCode,
  SUPPORTED_LANGUAGES,
} from "../services/codeRunner.service.js";
import { checkRoomCodeAccess } from "./socketManagers.js";

const COOLDOWN_MS = 3000;
const MAX_CODE_LENGTH = 65536;
const lastRunByUser = new Map();

export const runCode = async (req, res) => {
  try {
    const { token, roomId, socketId, language, code, stdin = "" } = req.body;

    if (!token) {
      return res
        .status(401)
        .json({ message: "Authentication token required." });
    }
    const user = await User.findOne({ token }).lean();
    if (
      !user ||
      (user.tokenExpiry && new Date(user.tokenExpiry) < new Date())
    ) {
      return res.status(401).json({ message: "Invalid or expired session." });
    }

    // Verify Host status (in-memory Socket room first, MongoDB Meeting fallback)
    if (roomId) {
      let { allowed } = checkRoomCodeAccess(roomId, user, socketId);

      if (!allowed) {
        const meeting = await Meeting.findOne({ meetingCode: roomId }).lean();
        if (
          meeting &&
          (meeting.organizerToken === token ||
            meeting.user_id === user.username)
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

    const now = Date.now();
    const prevRun = lastRunByUser.get(user.username) || 0;
    if (now - prevRun < COOLDOWN_MS) {
      const waitSec = Math.ceil((COOLDOWN_MS - (now - prevRun)) / 1000);
      return res
        .status(429)
        .json({ message: `Please wait ${waitSec}s before running again.` });
    }
    lastRunByUser.set(user.username, now);

    const result = await executeSandboxedCode({ language, code, stdin });
    return res.status(200).json({
      ...result,
      executedBy: user.name || user.username,
      ranAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[code.controller] runCode error:", err.message);
    return res
      .status(502)
      .json({ message: err.message || "Code execution failed." });
  }
};
