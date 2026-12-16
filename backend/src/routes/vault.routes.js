import {Router} from "express";
import { getMeetingVault, updateVaultNotes, listUserVaults, deleteMeetingHistory } from "../controllers/vault.controller.js";

const router = Router();

router.get("/user/list", listUserVaults);
router.get("/:roomId", getMeetingVault);
router.patch("/:roomId/notes", updateVaultNotes);
router.delete("/:roomId", deleteMeetingHistory);

export default router;