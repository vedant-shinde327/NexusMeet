import { Router } from "express";
import {
  createMeeting,
  getUpcomingMeetings,
  completeMeeting,
  getMeetingDetails,
  deleteScheduledMeeting,
} from "../controllers/meeting.controller.js";
import { requireAuth } from "../middleware/requireAuth.js";

const router = Router();

// Public Pre-Join Lobby check
router.get("/details/:code", getMeetingDetails);

// Protected organizer routes
router.post("/create", requireAuth, createMeeting);
router.get("/scheduled", requireAuth, getUpcomingMeetings);
router.post("/complete/:code", requireAuth, completeMeeting);
router.delete("/:code", requireAuth, deleteScheduledMeeting);

export default router;
