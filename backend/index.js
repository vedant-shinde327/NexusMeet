import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);
dns.setDefaultResultOrder("ipv4first");

import dotenv from "dotenv";
dotenv.config();

import express from "express";
import { createServer } from "node:http";
import connectToSocket from "./src/controllers/socketManagers.js";
import mongoose from "mongoose";
import cors from "cors";
import authRoutes from "./src/routes/users.route.js";
import meetingRoutes from "./src/routes/meeting.route.js";
import codeRoutes from "./src/routes/code.routes.js";
import vaultRoutes from "./src/routes/vault.routes.js";
import helmet from "helmet";

const app = express();
const server = createServer(app);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);

connectToSocket(server);

const ALLOWED_ORIGINS = [
  "https://nexusmeetfrontend-wyus.onrender.com",
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:4173",
];

app.set("port", process.env.PORT || 8000);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || ALLOWED_ORIGINS.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error("Not allowed by CORS"));
      }
    },
    credentials: true,
  }),
);
app.use(express.json({ limit: "40kb" }));
app.use(express.urlencoded({ limit: "40kb", extended: true }));

app.get("/", (req, res) => {
  res.status(200).json({
    status: "ok",
    service: "NexusMeet Backend",
    uptime: Math.round(process.uptime()),
    dbState: mongoose.connection.readyState,
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/meeting", meetingRoutes);
app.use("/api/code", codeRoutes);
app.use("/api/vault", vaultRoutes);

const start = async () => {
  try {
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
  } catch (error) {
    console.error("Server startup failed:", error);
  }
};

start();
