import { User } from "../models/users.model.js";
import { Meeting } from "../models/meeting.model.js";
import { invalidateAuthToken } from "../middleware/requireAuth.js";
import httpStatus from "http-status";
import bcrypt from "bcrypt";
import crypto from "crypto";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const login = async (req, res) => {
  try {
    const cleanUsername = String(req.body?.username || "").trim();
    const password = String(req.body?.password || "");

    if (!cleanUsername || !password) {
      return res
        .status(httpStatus.BAD_REQUEST)
        .json({ message: "Username and password are required." });
    }

    const user = await User.findOne({ username: cleanUsername });
    if (!user) {
      return res
        .status(httpStatus.UNAUTHORIZED)
        .json({ message: "Invalid username or password." });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res
        .status(httpStatus.UNAUTHORIZED)
        .json({ message: "Invalid username or password." });
    }

    // Evict previous session token from cache before issuing a fresh one
    if (user.token) {
      invalidateAuthToken(user.token);
    }

    const token = crypto.randomBytes(32).toString("hex");
    user.token = token;
    user.tokenExpiry = new Date(Date.now() + SESSION_TTL_MS);
    await user.save();

    return res.status(httpStatus.OK).json({
      token,
      name: user.name,
      username: user.username,
    });
  } catch (e) {
    console.error("[user.controller] login error:", e.message);
    return res
      .status(httpStatus.INTERNAL_SERVER_ERROR)
      .json({ message: "Login failed. Please try again." });
  }
};

const register = async (req, res) => {
  try {
    const cleanName = String(req.body?.name || "").trim();
    const cleanUsername = String(req.body?.username || "").trim();
    const password = String(req.body?.password || "");

    if (!cleanName || !cleanUsername || !password) {
      return res
        .status(httpStatus.BAD_REQUEST)
        .json({ message: "Name, username, and password are required." });
    }
    if (cleanUsername.length < 3 || cleanUsername.length > 40) {
      return res
        .status(httpStatus.BAD_REQUEST)
        .json({ message: "Username must be between 3 and 40 characters." });
    }
    if (password.length < 6) {
      return res
        .status(httpStatus.BAD_REQUEST)
        .json({ message: "Password must be at least 6 characters." });
    }

    const existingUser = await User.findOne({ username: cleanUsername })
      .select("_id")
      .lean();
    if (existingUser) {
      return res
        .status(httpStatus.CONFLICT)
        .json({ message: "Username is already taken." });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    await User.create({
      name: cleanName.slice(0, 80),
      username: cleanUsername,
      password: hashedPassword,
    });

    return res
      .status(httpStatus.CREATED)
      .json({ message: "User registered successfully." });
  } catch (e) {
    console.error("[user.controller] register error:", e.message);
    return res
      .status(httpStatus.INTERNAL_SERVER_ERROR)
      .json({ message: "Registration failed. Please try again." });
  }
};

// POST /api/auth/logout (Protected by requireAuth)
const logout = async (req, res) => {
  try {
    const token = req.authToken;
    invalidateAuthToken(token);
    await User.updateOne(
      { _id: req.user._id },
      { $set: { token: null, tokenExpiry: null } },
    );
    return res.status(httpStatus.OK).json({ message: "Logged out." });
  } catch (e) {
    console.error("[user.controller] logout error:", e.message);
    return res
      .status(httpStatus.INTERNAL_SERVER_ERROR)
      .json({ message: "Failed to log out." });
  }
};

// GET /api/auth/get_all_activity (Protected by requireAuth)
const getUserHistory = async (req, res) => {
  try {
    const user = req.user;
    const token = req.authToken;

    const normUsername = String(user.username || "")
      .trim()
      .toLowerCase();
    const normName = String(user.name || "")
      .trim()
      .toLowerCase();
    const identityMatches = [
      ...new Set([normUsername, normName].filter(Boolean)),
    ];

    const meetings = await Meeting.find({
      $and: [
        {
          $or: [
            { user_id: user.username },
            { organizerToken: token },
            { "vault.attendeeUsernames": { $in: identityMatches } },
          ],
        },
        {
          $or: [
            { expiresAt: { $exists: false } },
            { expiresAt: { $gt: new Date() } },
          ],
        },
      ],
    })
      .select(
        "-organizerToken -vault.chatSnapshot -vault.finalCode -vault.executionHistory -vault.integrityEvents -vault.hostPrivateNotes",
      )
      .sort({ date: -1 })
      .limit(100)
      .lean();

    return res.status(httpStatus.OK).json(meetings);
  } catch (e) {
    console.error("[user.controller] getUserHistory error:", e.message);
    return res
      .status(httpStatus.INTERNAL_SERVER_ERROR)
      .json({ message: "Failed to load activity history." });
  }
};

// POST /api/auth/add_to_activity (Protected by requireAuth)
const addToHistory = async (req, res) => {
  try {
    const cleanCode = String(req.body?.meeting_code || "").trim();
    if (!cleanCode) {
      return res
        .status(httpStatus.BAD_REQUEST)
        .json({ message: "meeting_code is required." });
    }

    await Meeting.findOneAndUpdate(
      { user_id: req.user.username, meetingCode: cleanCode },
      {
        $set: { date: new Date() },
        $setOnInsert: {
          user_id: req.user.username,
          meetingCode: cleanCode,
          expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
        },
      },
      { upsert: true, returnDocument: "after" },
    );

    return res
      .status(httpStatus.CREATED)
      .json({ message: "Added to history." });
  } catch (e) {
    console.error("[user.controller] addToHistory error:", e.message);
    return res
      .status(httpStatus.INTERNAL_SERVER_ERROR)
      .json({ message: "Failed to save history." });
  }
};

// GET /api/auth/get_user_profile (Protected by requireAuth — 0 extra DB queries when cached)
const getUserProfile = async (req, res) => {
  return res.status(httpStatus.OK).json({
    name: req.user.name,
    username: req.user.username,
  });
};

// PUT /api/auth/update_user_profile (Protected by requireAuth)
const updateUserProfile = async (req, res) => {
  try {
    const { name, username } = req.body || {};
    const user = await User.findById(req.user._id);
    if (!user) {
      return res
        .status(httpStatus.NOT_FOUND)
        .json({ message: "User not found." });
    }

    if (name && String(name).trim()) {
      user.name = String(name).trim().slice(0, 80);
    }

    const nextUsername = username ? String(username).trim() : "";
    if (nextUsername && nextUsername !== user.username) {
      if (nextUsername.length < 3 || nextUsername.length > 40) {
        return res
          .status(httpStatus.BAD_REQUEST)
          .json({ message: "Username must be between 3 and 40 characters." });
      }
      const existingUser = await User.findOne({ username: nextUsername })
        .select("_id")
        .lean();
      if (existingUser) {
        return res
          .status(httpStatus.CONFLICT)
          .json({ message: "Username is already taken." });
      }
      user.username = nextUsername;
    }

    await user.save();
    invalidateAuthToken(req.authToken);

    return res.status(httpStatus.OK).json({
      message: "Profile updated successfully.",
      user: {
        name: user.name,
        username: user.username,
      },
    });
  } catch (e) {
    console.error("[user.controller] updateUserProfile error:", e.message);
    return res
      .status(httpStatus.INTERNAL_SERVER_ERROR)
      .json({ message: "Failed to update profile." });
  }
};

// PUT /api/auth/change_password (Protected by requireAuth + loginLimiter)
const changePassword = async (req, res) => {
  try {
    const currentPassword = String(req.body?.currentPassword || "");
    const newPassword = String(req.body?.newPassword || "");

    if (!currentPassword || !newPassword) {
      return res
        .status(httpStatus.BAD_REQUEST)
        .json({ message: "Current and new password are required." });
    }
    if (newPassword.length < 6) {
      return res
        .status(httpStatus.BAD_REQUEST)
        .json({ message: "New password must be at least 6 characters." });
    }

    const user = await User.findById(req.user._id);
    if (!user) {
      return res
        .status(httpStatus.NOT_FOUND)
        .json({ message: "User not found." });
    }

    const isPasswordValid = await bcrypt.compare(
      currentPassword,
      user.password,
    );
    if (!isPasswordValid) {
      return res
        .status(httpStatus.UNAUTHORIZED)
        .json({ message: "Current password is incorrect." });
    }

    // Rotate session token & evict old token so any compromised session dies immediately
    invalidateAuthToken(req.authToken);
    const nextToken = crypto.randomBytes(32).toString("hex");
    user.password = await bcrypt.hash(newPassword, 10);
    user.token = nextToken;
    user.tokenExpiry = new Date(Date.now() + SESSION_TTL_MS);
    await user.save();

    return res.status(httpStatus.OK).json({
      message: "Password updated successfully.",
      token: nextToken,
    });
  } catch (e) {
    console.error("[user.controller] changePassword error:", e.message);
    return res
      .status(httpStatus.INTERNAL_SERVER_ERROR)
      .json({ message: "Failed to change password." });
  }
};

export {
  register,
  login,
  logout,
  getUserHistory,
  addToHistory,
  getUserProfile,
  updateUserProfile,
  changePassword,
};
