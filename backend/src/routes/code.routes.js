import { Router } from "express";
import { runCode } from "../controllers/code.controller.js";
import { requireAuth } from "../middleware/requireAuth.js";

const router = Router();
router.post("/execute", requireAuth, runCode);

export default router;
