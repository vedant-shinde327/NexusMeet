import dns from "node:dns";
import dotenv from "dotenv";
dotenv.config();

// Apply public DNS workaround ONLY in local development (never override cloud DNS on Render)
if (process.env.NODE_ENV !== "production") {
  dns.setServers(["1.1.1.1", "8.8.8.8"]);
  dns.setDefaultResultOrder("ipv4first");
}

import express from "express";
import { createServer } from "node:http";
import mongoose from "mongoose";
import cors from "cors";
import helmet from "helmet";
import connectToSocket, {
  flushAllActiveRoomsOnShutdown,
} from "./src/controllers/socketManagers.js";
import authRoutes from "./src/routes/users.route.js";
import meetingRoutes from "./src/routes/meeting.route.js";
import codeRoutes from "./src/routes/code.routes.js";
import vaultRoutes from "./src/routes/vault.routes.js";
import {
  globalApiLimiter,
  loginLimiter,
  registerLimiter,
  codeExecuteLimiter,
  meetingCreateLimiter,
} from "./src/middleware/rateLimiters.js";

const app = express();
const server = createServer(app);

const PROD_ORIGINS = (
  process.env.FRONTEND_URL || "https://nexusmeetfrontend-wyus.onrender.com"
)
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

const DEV_ORIGINS =
  process.env.NODE_ENV === "production"
    ? []
    : [
        "http://localhost:5173",
        "http://localhost:5174",
        "http://localhost:4173",
      ];

const ALLOWED_ORIGINS = [...new Set([...PROD_ORIGINS, ...DEV_ORIGINS])];

app.set("trust proxy", 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || ALLOWED_ORIGINS.includes(origin)) {
        callback(null, true);
      } else {
        const err = new Error("Not allowed by CORS");
        err.statusCode = 403;
        callback(err);
      }
    },
    credentials: true,
    allowedHeaders: ["Content-Type", "Authorization", "X-Auth-Token"],
  }),
);

const io = connectToSocket(server);
let isShuttingDown = false;

app.set("port", process.env.PORT || 8000);

// Strict route limiters BEFORE body parsing
app.use("/api/auth/login", loginLimiter);
app.use("/api/auth/register", registerLimiter);
app.use("/api/auth/google-login", loginLimiter);
app.use("/api/auth/change_password", loginLimiter);
app.use("/api/meeting/create", meetingCreateLimiter);
app.use("/api/code/execute", codeExecuteLimiter);

app.use("/api", globalApiLimiter);

app.use(express.json({ limit: "200kb" }));
app.use(express.urlencoded({ limit: "200kb", extended: true }));

// Health check for Render / UptimeRobot (returns 503 if DB is down or draining)
const healthHandler = (_req, res) => {
  const dbConnected = mongoose.connection.readyState === 1;
  const healthy = dbConnected && !isShuttingDown;
  return res.status(healthy ? 200 : 503).json({
    status: isShuttingDown ? "shutting_down" : dbConnected ? "ok" : "degraded",
    service: "NexusMeet Backend",
    uptime: Math.round(process.uptime()),
    dbState: mongoose.connection.readyState,
  });
};

app.get("/", healthHandler);
app.get("/health", healthHandler);

app.use("/api/auth", authRoutes);
app.use("/api/meeting", meetingRoutes);
app.use("/api/code", codeRoutes);
app.use("/api/vault", vaultRoutes);

// Global JSON error handler (prevents raw HTML stack traces on CORS / bad JSON)
app.use((err, _req, res, _next) => {
  if (err?.type === "entity.too.large") {
    return res.status(413).json({ message: "Request payload too large." });
  }
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.status(400).json({ message: "Malformed JSON request body." });
  }
  const status = err?.statusCode || 500;
  if (status >= 500) {
    console.error("[express] unhandled error:", err?.message || err);
  }
  return res.status(status).json({
    message: status === 403 ? "Origin not allowed." : "Internal server error.",
  });
});

const start = async () => {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is missing in environment variables.");
    }

    const connectionDB = await mongoose.connect(process.env.MONGO_URI, {
      maxPoolSize: 20,
      minPoolSize: 5,
      family: 4,
      serverSelectionTimeoutMS: 5000,
    });

    console.log(`MONGO connected DB Host: ${connectionDB.connection.host}`);

    server.listen(app.get("port"), () => {
      console.log(`Server is running on port ${app.get("port")}`);
    });

    const shutdown = async (signal) => {
      if (isShuttingDown) return;
      isShuttingDown = true;
      console.log(
        `[shutdown] Received ${signal}. Flushing state and closing...`,
      );

      const forceTimer = setTimeout(() => {
        console.error("[shutdown] Timed out after 10s; forcing exit.");
        process.exit(1);
      }, 10_000);
      forceTimer.unref();

      try {
        await flushAllActiveRoomsOnShutdown(io);

        // Give clients ~250ms to receive the restart notice before dropping sockets
        await new Promise((r) => setTimeout(r, 250));

        // io.close() closes both Socket.IO and the attached HTTP server
        await new Promise((resolve) => {
          io.close(() => resolve());
        });

        await mongoose.connection.close();
        clearTimeout(forceTimer);
        console.log("[shutdown] Clean exit complete.");
        process.exit(0);
      } catch (err) {
        console.error("[shutdown] Cleanup failed:", err.message);
        process.exit(1);
      }
    };

    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));
  } catch (error) {
    console.error("Server startup failed:", error.message);
    process.exit(1);
  }
};

start();
