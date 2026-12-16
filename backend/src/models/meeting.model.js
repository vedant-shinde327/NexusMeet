import mongoose, { Schema } from "mongoose";

const executionRecordSchema = new Schema(
  {
    language: { type: String, required: true },
    executedBy: { type: String, required: true },
    stdout: { type: String, default: "" },
    stderr: { type: String, default: "" },
    exitCode: { type: Number, default: 0 },
    ranAt: { type: Date, default: Date.now },
    code: { type: String, default: "" },
  },
  { _id: false },
);

const integrityEventSchema = new Schema(
  {
    username: { type: String, required: true },
    type: {
      type: String,
      enum: ["tab_hidden", "window_blur", "large_paste"],
      required: true,
    },
    detail: { type: String, default: "" },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false },
);

const attendanceRecordSchema = new Schema(
  {
    username: {type: String, required: true},
    displayName: {type: String, required: true},
    role: {type: String, enum: ["Host", "Participant",], default: "Participant"},
    firstJoinedAt: {type: Date, required: true},
    lastLeftAt: {type: Date},
    durationSec: {type: Number, default: 0},
    attendancePercent: {type: Number, default: 0},
    status: {type: String, enum: ["Present", "Partial"], default: "Partial"},
  },
  { _id: false}
);

const meetingSchema = new Schema(
  {
    user_id: {
      type: String,
      required: true,
      index: true,
    },
    organizerToken: {
      type: String,
      default: "",
      index: true,
    },
    organizerName: {
      type: String,
      default: "Organizer",
    },
    meetingCode: {
      type: String,
      required: true,
      index: true,
    },
    title: {
      type: String,
      default: "NexusMeet Session",
      trim: true,
    },
    scheduledAt: {
      type: Date,
      default: () => new Date(),
      index: true,
    },
    isScheduled: {
      type: Boolean,
      default: false,
      index: true,
    },
    waitingRoomEnabled: {
      type: Boolean,
      default: true,
    },
    status: {
      type: String,
      enum: ["upcoming", "live", "completed", "history"],
      default: "history",
      index: true,
    },

    vault: {
      startedAt: {type: Date, default: null},
      endedAt: {type: Date, default: null},
      durationSec: {type: Number, default: 0},
      attendeeUsername: {type: [String], default: []},
      attendance: {type: [attendanceRecordSchema], default: []},

      codeUsed: {type: Boolean, default: false},
      codeLanguage: {type: String, default: "javascript"},
      finalCode: {type: String, default: ""},
      executionHistory: {type: [executionRecordSchema], default: []},
      interviewModeUsed: {type: Boolean, default: false},
      integrityEvents: {type: [integrityEventSchema], default: []},
      meetingNotes: {type: String, default: ""},
      sharedLinks: {type: [{url: String, sharedBy: String, sharedAt: Date}], default: []},
      chatSnapshot: {
        type: [{sender: String, message: String, timestamp: Date}],
        default: [],
      },

      meetingNotes: {type: String, default: ""},
      hostPrivateNotes: {type: String, default: ""},
      sharedLinks: {
        type: [{url: String, sharedBy: String, sharedAt: Date}],
        default: [],
      },
    },

    expiresAt: {
      type: Date,
      default: function() {
        if(this.isScheduled && this.scheduledAt) {
          return new Date(new Date(this.scheduledAt).getTime() + 48 * 60 * 60 * 1000);
        }
        return new Date(Date.now() + 48 * 60 * 60 * 1000);
      },
    },

    date: {
      type: Date,
      default: Date.now,
      required: true,
    },
  },
  { timestamps: true }
);

meetingSchema.index({ user_id: 1, isScheduled: 1, status: 1, scheduledAt: 1 });
meetingSchema.index({ organizerToken: 1, isScheduled: 1, status: 1, scheduledAt: 1 });
meetingSchema.index({ meetingCode: 1, organizerToken: 1 });
meetingSchema.index({ user_id: 1, date: -1 });
meetingSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const Meeting = mongoose.model("Meeting", meetingSchema);
const ExecutionRecord = mongoose.model("ExecutionRecord", executionRecordSchema);
const Event = mongoose.model("Event", integrityEventSchema);
const AttendanceRecord = mongoose.model(
  "AttendanceRecord",
  attendanceRecordSchema,
);

export { Meeting, ExecutionRecord, Event, AttendanceRecord };