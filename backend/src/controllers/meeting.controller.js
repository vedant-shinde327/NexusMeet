import crypto from "crypto";
import { Meeting } from "../models/meeting.model.js";

const generateMeetCode = () => {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  const seg = (len) =>
    Array.from(crypto.randomBytes(len))
      .map((b) => chars[b % chars.length])
      .join("");
  return `${seg(3)}-${seg(4)}-${seg(3)}`;
};

// POST /api/meeting/create (Protected by requireAuth)
export const createMeeting = async (req, res) => {
  try {
    const authUser = req.user;
    const authToken = req.authToken;
    const {
      organizerName: reqOrganizerName,
      title,
      scheduledAt,
      isScheduled,
      waitingRoomEnabled,
    } = req.body || {};

    let meetingCode = generateMeetCode();
    let exists = await Meeting.exists({ meetingCode });
    while (exists) {
      meetingCode = generateMeetCode();
      exists = await Meeting.exists({ meetingCode });
    }

    const parsedSchedule = scheduledAt ? new Date(scheduledAt) : new Date();
    const validSchedule = Number.isNaN(parsedSchedule.getTime())
      ? new Date()
      : parsedSchedule;

    const scheduledFlag = Boolean(isScheduled);
    const cleanOrganizerName = String(
      reqOrganizerName || authUser.name || authUser.username,
    )
      .trim()
      .slice(0, 80);
    const cleanTitle = String(title || "NexusMeet Session")
      .trim()
      .slice(0, 120);

    const newMeeting = await Meeting.create({
      user_id: authUser.username,
      organizerToken: authToken,
      organizerName: cleanOrganizerName || "Organizer",
      meetingCode,
      title: cleanTitle || "NexusMeet Session",
      scheduledAt: validSchedule,
      isScheduled: scheduledFlag,
      waitingRoomEnabled:
        waitingRoomEnabled !== undefined ? Boolean(waitingRoomEnabled) : true,
      status: scheduledFlag ? "upcoming" : "live",
    });

    return res.status(201).json({
      _id: newMeeting._id,
      meetingCode: newMeeting.meetingCode,
      title: newMeeting.title,
      scheduledAt: newMeeting.scheduledAt,
      isScheduled: newMeeting.isScheduled,
      waitingRoomEnabled: newMeeting.waitingRoomEnabled,
      status: newMeeting.status,
      organizerName: newMeeting.organizerName,
      organizerUsername: newMeeting.user_id,
    });
  } catch (error) {
    console.error("[meeting.controller] createMeeting error:", error.message);
    return res.status(500).json({ message: "Failed to create meeting." });
  }
};

// GET /api/meeting/scheduled (Protected by requireAuth)
export const getUpcomingMeetings = async (req, res) => {
  try {
    const authUser = req.user;
    const authToken = req.authToken;
    const cutoff = new Date(Date.now() - 6 * 60 * 60 * 1000);

    const meetings = await Meeting.find({
      $and: [
        {
          $or: [{ user_id: authUser.username }, { organizerToken: authToken }],
        },
        { isScheduled: true },
        { status: "upcoming" },
        { scheduledAt: { $gte: cutoff } },
      ],
    })
      .select(
        "meetingCode title scheduledAt isScheduled waitingRoomEnabled status organizerName",
      )
      .sort({ scheduledAt: 1 })
      .limit(30)
      .lean();

    return res.status(200).json(meetings);
  } catch (error) {
    console.error(
      "[meeting.controller] getUpcomingMeetings error:",
      error.message,
    );
    return res.status(500).json({ message: "Failed to fetch schedule." });
  }
};

// POST /api/meeting/complete/:code (Protected by requireAuth)
export const completeMeeting = async (req, res) => {
  try {
    const cleanCode = String(req.params.code || "").trim();
    if (!cleanCode) {
      return res.status(400).json({ message: "Invalid meeting code." });
    }

    const result = await Meeting.updateMany(
      {
        meetingCode: cleanCode,
        $or: [
          { user_id: req.user.username },
          { organizerToken: req.authToken },
        ],
      },
      {
        $set: {
          status: "completed",
          isScheduled: false,
        },
      },
    );

    if (result.matchedCount === 0) {
      return res
        .status(404)
        .json({ message: "Meeting not found or not owned by you." });
    }

    return res.status(200).json({ message: "Meeting marked as completed." });
  } catch (error) {
    console.error("[meeting.controller] completeMeeting error:", error.message);
    return res.status(500).json({ message: "Failed to complete meeting." });
  }
};

// GET /api/meeting/details/:code (Public — Pre-Join Lobby check)
export const getMeetingDetails = async (req, res) => {
  try {
    const cleanCode = String(req.params.code || "").trim();
    if (!cleanCode) {
      return res.status(400).json({ message: "Invalid meeting link." });
    }

    const docs = await Meeting.find({ meetingCode: cleanCode })
      .select(
        "meetingCode title organizerName scheduledAt isScheduled waitingRoomEnabled status expiresAt",
      )
      .sort({ date: -1 })
      .limit(10)
      .lean();

    if (!docs.length) {
      return res.status(404).json({
        exists: false,
        status: "invalid",
        message: "Invalid meeting link. This meeting does not exist.",
      });
    }

    const completed = docs.find((d) => d.status === "completed");
    if (completed) {
      return res.status(200).json({
        exists: true,
        status: "completed",
        title: completed.title || "NexusMeet Session",
        message: "This meeting has already ended.",
      });
    }

    const meeting = docs[0];
    return res.status(200).json({
      exists: true,
      status: meeting.status || "active",
      title: meeting.title || "NexusMeet Session",
      scheduledAt: meeting.scheduledAt || null,
      isScheduled: Boolean(meeting.isScheduled),
      organizerName: meeting.organizerName || "Organizer",
    });
  } catch (err) {
    console.error("[meeting.controller] getMeetingDetails error:", err.message);
    return res.status(500).json({ message: "Failed to check meeting link." });
  }
};

// DELETE /api/meeting/:code (Protected by requireAuth)
export const deleteScheduledMeeting = async (req, res) => {
  try {
    const cleanCode = String(req.params.code || "").trim();
    if (!cleanCode) {
      return res.status(400).json({ message: "Invalid meeting code." });
    }

    const result = await Meeting.updateMany(
      {
        meetingCode: cleanCode,
        $or: [
          { user_id: req.user.username },
          { organizerToken: req.authToken },
        ],
      },
      {
        $set: {
          status: "completed",
          isScheduled: false,
        },
      },
    );

    if (result.matchedCount === 0) {
      return res
        .status(404)
        .json({ message: "Scheduled meeting not found or not owned by you." });
    }

    return res.status(200).json({ message: "Scheduled meeting removed." });
  } catch (error) {
    console.error(
      "[meeting.controller] deleteScheduledMeeting error:",
      error.message,
    );
    return res.status(500).json({ message: "Failed to delete meeting." });
  }
};
