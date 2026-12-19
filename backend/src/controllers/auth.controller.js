import { OAuth2Client } from "google-auth-library";
import bcrypt from "bcrypt";
import crypto from "crypto";
import httpStatus from "http-status";
import { User } from "../models/users.model.js";
import { invalidateAuthToken } from "../middleware/requireAuth.js";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const googleLogin = async (req, res) => {
  const { token } = req.body || {};

  if (!process.env.GOOGLE_CLIENT_ID) {
    console.error("[auth.controller] GOOGLE_CLIENT_ID is not configured.");
    return res
      .status(httpStatus.INTERNAL_SERVER_ERROR)
      .json({ message: "Google sign-in is not configured on this server." });
  }

  if (!token || typeof token !== "string") {
    return res
      .status(httpStatus.BAD_REQUEST)
      .json({ message: "Google credential token is required." });
  }

  try {
    const ticket = await client.verifyIdToken({
      idToken: token,
      audience: process.env.GOOGLE_CLIENT_ID,
    });

    const payload = ticket.getPayload();
    if (!payload?.email || !payload.email_verified) {
      return res
        .status(httpStatus.UNAUTHORIZED)
        .json({ message: "Google account email is not verified." });
    }

    const cleanEmail = String(payload.email).trim().toLowerCase();
    const cleanName = String(payload.name || cleanEmail.split("@")[0])
      .trim()
      .slice(0, 80);

    let user = await User.findOne({ username: cleanEmail });

    if (!user) {
      const randomSecret = crypto.randomBytes(32).toString("hex");
      const hashedPassword = await bcrypt.hash(randomSecret, 10);
      user = new User({
        name: cleanName,
        username: cleanEmail,
        password: hashedPassword,
      });
    } else if (user.token) {
      invalidateAuthToken(user.token);
    }

    const appToken = crypto.randomBytes(32).toString("hex");
    user.token = appToken;
    user.tokenExpiry = new Date(Date.now() + SESSION_TTL_MS);
    await user.save();

    return res.status(httpStatus.OK).json({
      token: appToken,
      name: user.name,
      username: user.username,
    });
  } catch (error) {
    console.error("[auth.controller] Google auth error:", error.message);
    return res
      .status(httpStatus.UNAUTHORIZED)
      .json({ message: "Invalid or expired Google authentication token." });
  }
};

export { googleLogin };
