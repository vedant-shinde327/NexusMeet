import {Router} from "express";
import {runCode} from "../controllers/code.controller.js";

const router = Router();
router.post("/execute", runCode);
export default router;