import CallEndIcon from "@mui/icons-material/CallEnd";
import ChatIcon from "@mui/icons-material/Chat";
import CheckIcon from "@mui/icons-material/Check";
import CloseIcon from "@mui/icons-material/Close";
import CodeIcon from "@mui/icons-material/Code";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import LockIcon from "@mui/icons-material/Lock";
import LogoutIcon from "@mui/icons-material/Logout";
import MicIcon from "@mui/icons-material/Mic";
import PersonIcon from "@mui/icons-material/Person";
import RestoreIcon from "@mui/icons-material/Restore";
import VideocamIcon from "@mui/icons-material/Videocam";
import axios from "axios";
import { useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import AuthContext from "../contexts/AuthContext";
import server from "../environment";
import { warmupBackend } from "../utils/warmupBackend";
import withAuth, { clearAuthSession } from "../utils/withAuth";
import "./Home.css";

const getScheduleStorageKey = () => {
  const token = localStorage.getItem("token");
  return token ? `nexus_scheduled_${token}` : null;
};

const getLocalTodayDate = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const getDefaultFutureTime = () => {
  const future = new Date(Date.now() + 30 * 60 * 1000);
  const hrs = String(future.getHours()).padStart(2, "0");
  const mins = String(future.getMinutes()).padStart(2, "0");
  return `${hrs}:${mins}`;
};

const formatLiveCountdown = (isoString, nowMs) => {
  if (!isoString) return "";
  const diff = new Date(isoString).getTime() - nowMs;
  if (diff <= 0) return "Starting now";

  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  if (days > 0) {
    return `${days}d ${String(hrs).padStart(2, "0")}h ${String(mins).padStart(2, "0")}m`;
  }
  return `${String(hrs).padStart(2, "0")}h ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
};

function Home() {
  const navigate = useNavigate();
  const [meetingInput, setMeetingInput] = useState("");
  const { userData, setUserData, addToUserHistory, getUserProfile } =
    useContext(AuthContext);

  const [scheduledMeetings, setScheduledMeetings] = useState(() => {
    try {
      localStorage.removeItem("nexus_scheduled_meetings");
      const storageKey = getScheduleStorageKey();
      if (!storageKey) return [];
      const cached = localStorage.getItem(storageKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore cache error
    }
    return [];
  });

  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [createdMeetingModal, setCreatedMeetingModal] = useState(null);
  const [scheduleTitle, setScheduleTitle] = useState("");
  const [scheduleDate, setScheduleDate] = useState(getLocalTodayDate);
  const [scheduleTime, setScheduleTime] = useState(getDefaultFutureTime);
  const [scheduleWaitingRoom, setScheduleWaitingRoom] = useState(true);
  const [creating, setCreating] = useState(false);
  const [actionError, setActionError] = useState("");
  const [copiedKey, setCopiedKey] = useState(null);
  const [currentTime, setCurrentTime] = useState(() => Date.now());

  const displayName =
    userData?.name || localStorage.getItem("userName") || "Organizer";
  const firstName = displayName.trim().split(/\s+/)[0] || "there";
  const currentUsername =
    userData?.username || localStorage.getItem("userName") || "";

  const syncMeetingsState = (list) => {
    const cutoff = Date.now() - 6 * 60 * 60 * 1000;
    const map = new Map();

    list.forEach((item) => {
      if (
        !item ||
        !item.meetingCode ||
        !item.isScheduled ||
        item.status === "completed" ||
        item.status === "history"
      ) {
        return;
      }
      const timeMs = new Date(
        item.scheduledAt || item.createdAt || Date.now(),
      ).getTime();
      if (timeMs >= cutoff) {
        map.set(item.meetingCode, item);
      }
    });

    const sorted = Array.from(map.values()).sort(
      (a, b) =>
        new Date(a.scheduledAt || 0).getTime() -
        new Date(b.scheduledAt || 0).getTime(),
    );

    setScheduledMeetings(sorted);
    try {
      const storageKey = getScheduleStorageKey();
      if (storageKey) {
        localStorage.setItem(storageKey, JSON.stringify(sorted));
      }
    } catch {
      // Ignore quota errors
    }
  };

  const loadScheduledMeetings = async () => {
    try {
      const token = localStorage.getItem("token");
      if (!token) {
        setScheduledMeetings([]);
        return;
      }
      const res = await axios.get(`${server}/api/meeting/scheduled`, {
        params: { token, _t: Date.now() },
      });
      if (Array.isArray(res.data)) {
        syncMeetingsState(res.data);
      }
    } catch (e) {
      console.error("Failed to load scheduled meetings:", e);
    }
  };

  useEffect(() => {
    warmupBackend();
    let isMounted = true;

    const initDashboard = async () => {
      try {
        if (!userData) {
          const profile = await getUserProfile();
          if (profile && isMounted) {
            setUserData(profile);
            if (profile.name) {
              localStorage.setItem("userName", profile.name);
            }
          }
        }
      } catch (e) {
        console.error("Failed to load user data:", e);
      }

      if (isMounted) {
        loadScheduledMeetings();
      }
    };

    initDashboard();
    return () => {
      isMounted = false;
    };
  }, []);

  // Tick every 1s when a scheduled meeting exists (live countdown), otherwise every 30s for clock
  useEffect(() => {
    const intervalMs = scheduledMeetings.length > 0 ? 1000 : 30000;
    const timer = setInterval(() => setCurrentTime(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [scheduledMeetings.length]);

  // Close open modals on Escape
  useEffect(() => {
    if (!showScheduleModal && !createdMeetingModal) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setShowScheduleModal(false);
        setCreatedMeetingModal(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showScheduleModal, createdMeetingModal]);

  const extractRoomCode = (rawInput) => {
    const trimmed = rawInput.trim();
    if (!trimmed) return "";
    try {
      if (trimmed.includes("/meeting/")) {
        const after = trimmed.split("/meeting/")[1];
        return after.split(/[?#/\s]/)[0];
      }
      if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
        const url = new URL(trimmed);
        const segments = url.pathname.split("/").filter(Boolean);
        return segments[segments.length - 1] || "";
      }
    } catch {
      // Fallback to raw string
    }
    return trimmed;
  };

  const buildFullMeetingLink = (code) =>
    `${window.location.origin}/meeting/${code}`;

  const handleCopyText = (text, key) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2000);
  };

  const createInstantMeeting = async () => {
    setActionError("");
    setCreating(true);
    try {
      const token = localStorage.getItem("token");
      const response = await axios.post(`${server}/api/meeting/create`, {
        token,
        username: currentUsername,
        organizerName: displayName,
        title: `${displayName}'s Instant Room`,
        isScheduled: false,
        waitingRoomEnabled: true,
      });

      const createdItem = {
        meetingCode: response.data.meetingCode,
        title: response.data.title || `${displayName}'s Instant Room`,
        scheduledAt: response.data.scheduledAt || new Date().toISOString(),
        isScheduled: false,
      };

      setCreatedMeetingModal({
        ...createdItem,
        fullLink: buildFullMeetingLink(createdItem.meetingCode),
      });
    } catch (e) {
      console.error(e);
      setActionError(
        e.response?.data?.message ||
          "Could not create meeting room. Check your connection and try again.",
      );
    } finally {
      setCreating(false);
    }
  };

  const handleCreateScheduledMeeting = async (e) => {
    e.preventDefault();
    if (!scheduleDate || !scheduleTime) return;

    setActionError("");
    setCreating(true);
    try {
      const token = localStorage.getItem("token");
      const [year, month, day] = scheduleDate.split("-").map(Number);
      const [hours, minutes] = scheduleTime.split(":").map(Number);
      const combinedDate = new Date(year, month - 1, day, hours, minutes, 0);

      const cleanTitle =
        scheduleTitle.trim() || `${displayName}'s Scheduled Meeting`;

      const response = await axios.post(`${server}/api/meeting/create`, {
        token,
        username: currentUsername,
        organizerName: displayName,
        title: cleanTitle,
        scheduledAt: combinedDate.toISOString(),
        isScheduled: true,
        waitingRoomEnabled: scheduleWaitingRoom,
      });

      const createdItem = {
        meetingCode: response.data.meetingCode,
        title: response.data.title || cleanTitle,
        scheduledAt: response.data.scheduledAt || combinedDate.toISOString(),
        isScheduled: true,
      };

      syncMeetingsState([...scheduledMeetings, createdItem]);
      setShowScheduleModal(false);
      setScheduleTitle("");

      setCreatedMeetingModal({
        ...createdItem,
        fullLink: buildFullMeetingLink(createdItem.meetingCode),
      });
    } catch (err) {
      console.error("Error scheduling meeting:", err);
      setActionError(
        err.response?.data?.message ||
          "Could not schedule meeting. Please try again.",
      );
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteScheduled = async (code) => {
    const remaining = scheduledMeetings.filter((m) => m.meetingCode !== code);
    syncMeetingsState(remaining);

    try {
      const token = localStorage.getItem("token");
      await axios.delete(`${server}/api/meeting/${code}`, {
        params: { token, username: currentUsername },
      });
    } catch (e) {
      console.error("Failed to remove scheduled meeting:", e);
    }
  };

  const handleStartScheduledRoom = async (code) => {
    try {
      await addToUserHistory(code);
    } catch {
      // Ignore history log errors
    }
    navigate(`/meeting/${code}`, {
      state: { isNewMeeting: true },
    });
  };

  const handleLogout = () => {
    clearAuthSession();
    setUserData(null);
    navigate("/auth");
  };

  const handleJoinVideoCall = async (e) => {
    if (e) e.preventDefault();
    const cleanCode = extractRoomCode(meetingInput);
    if (!cleanCode) return;
    try {
      await addToUserHistory(cleanCode);
    } catch {
      // Proceed even if history log fails
    }
    navigate(`/meeting/${encodeURIComponent(cleanCode)}`);
  };

  const getUserInitials = (name) => {
    if (!name || name === "Organizer") return "NM";
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return name.substring(0, 2).toUpperCase();
  };

  const formatScheduleTimestamp = (isoString) => {
    if (!isoString) return "";
    const d = new Date(isoString);
    return d.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  };

  const getRelativeStatus = (isoString) => {
    if (!isoString) return { label: "Ready", isReady: true };
    const diffMs = new Date(isoString).getTime() - currentTime;
    const diffMins = Math.round(diffMs / 60000);

    if (diffMins <= 5) {
      return { label: "Ready to start", isReady: true };
    }
    if (diffMins < 60) {
      return { label: `In ${diffMins}m`, isReady: false };
    }
    const hrs = Math.floor(diffMins / 60);
    const remMins = diffMins % 60;
    return {
      label: remMins > 0 ? `In ${hrs}h ${remMins}m` : `In ${hrs}h`,
      isReady: false,
    };
  };

  const initials = getUserInitials(displayName);
  const nextScheduled = scheduledMeetings[0] || null;
  const nextCountdown = nextScheduled
    ? formatLiveCountdown(nextScheduled.scheduledAt, currentTime)
    : "";
  const nextStatus = nextScheduled
    ? getRelativeStatus(nextScheduled.scheduledAt)
    : null;

  const formattedClock = new Date(currentTime).toLocaleString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });

  return (
    <div className="home-container">
      <header className="home-nav">
        <div className="navHeader" onClick={() => navigate("/home")}>
          <div className="nav-logo-box">
            <img
              src="/favicon.svg"
              alt="NexusMeet"
              className="NexusLogo"
              width="20"
              height="20"
            />
          </div>
          <h2 className="NexusHeading">NexusMeet</h2>
        </div>

        <div className="nav-actions">
          <button
            type="button"
            className="nav-btn"
            onClick={() => navigate("/profile")}
          >
            <PersonIcon style={{ fontSize: 18 }} />
            <span>Profile</span>
          </button>

          <button
            type="button"
            className="nav-btn"
            onClick={() => navigate("/history")}
          >
            <RestoreIcon style={{ fontSize: 18 }} />
            <span>History</span>
          </button>

          <button
            type="button"
            className="nav-btn logout-btn"
            onClick={handleLogout}
          >
            <LogoutIcon style={{ fontSize: 18 }} />
            <span>Sign out</span>
          </button>
        </div>
      </header>

      <main className="meetContainer">
        {/* Top Greeting Header */}
        <div className="home-welcome-bar">
          <div>
            <h1 className="dashboard-title">Welcome back, {firstName}</h1>
            <p className="subTitle">
              Launch an instant room, schedule a time-locked call, or paste a
              meeting code to join.
            </p>
          </div>
          <div className="home-clock-pill">
            <span className="badge-dot" />
            <span>{formattedClock}</span>
          </div>
        </div>

        {/* ── Left Column: Start a Session Launcher + Upcoming List ── */}
        <section className="leftPanel" aria-label="Start or join a meeting">
          <div className="dashboard-card">
            <div className="home-card-label">Start a session</div>

            <div className="home-quick-actions">
              <button
                type="button"
                className="home-action-tile primary"
                onClick={createInstantMeeting}
                disabled={creating}
              >
                <span className="home-tile-icon primary">
                  <VideocamIcon style={{ fontSize: 22 }} />
                </span>
                <span className="home-tile-body">
                  <strong className="home-tile-title">
                    {creating ? "Creating room..." : "New instant meeting"}
                  </strong>
                  <span className="home-tile-desc">
                    Generate a shareable link and enter immediately
                  </span>
                </span>
              </button>

              <button
                type="button"
                className="home-action-tile"
                onClick={() => {
                  setActionError("");
                  setScheduleDate(getLocalTodayDate());
                  setScheduleTime(getDefaultFutureTime());
                  setShowScheduleModal(true);
                }}
              >
                <span className="home-tile-icon">
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                    <line x1="16" y1="2" x2="16" y2="6" />
                    <line x1="8" y1="2" x2="8" y2="6" />
                    <line x1="3" y1="10" x2="21" y2="10" />
                  </svg>
                </span>
                <span className="home-tile-body">
                  <strong className="home-tile-title">
                    Schedule for later
                  </strong>
                  <span className="home-tile-desc">
                    Set a date, time, and waiting room access
                  </span>
                </span>
              </button>
            </div>

            {actionError && (
              <div className="profile-feedback error" role="alert">
                {actionError}
              </div>
            )}

            <div className="dashboard-divider">
              <span>or join an existing room</span>
            </div>

            <form className="action-row" onSubmit={handleJoinVideoCall}>
              <input
                type="text"
                className="dashboard-native-input"
                placeholder="Paste meeting link or room code"
                aria-label="Meeting link or room code"
                value={meetingInput}
                onChange={(e) => setMeetingInput(e.target.value)}
              />
              <button
                type="submit"
                className="dash-btn-primary"
                disabled={!meetingInput.trim()}
              >
                Join room
              </button>
            </form>

            <div className="home-feature-pills">
              <span className="home-feature-pill">
                <span className="home-pill-dot" /> Live Code Arena built in
              </span>
              <span className="home-feature-pill">
                <span className="home-pill-dot" /> Guests join via 1 link
              </span>
              <span className="home-feature-pill">
                <span className="home-pill-dot" /> 48h auto-saved Vaults
              </span>
            </div>

            {/* Upcoming Scheduled Meetings Ledger */}
            <div className="scheduled-list-section">
              <div className="scheduled-list-header">
                <span>Upcoming scheduled rooms</span>
                <span className="scheduled-count">
                  {scheduledMeetings.length}
                </span>
              </div>

              {scheduledMeetings.length === 0 ? (
                <div className="scheduled-empty-box">
                  No upcoming meetings scheduled. Click{" "}
                  <strong>Schedule for later</strong> above to create a
                  time-locked room link.
                </div>
              ) : (
                <div className="scheduled-items">
                  {scheduledMeetings.map((item) => {
                    const fullLink = buildFullMeetingLink(item.meetingCode);
                    const isCopied = copiedKey === item.meetingCode;
                    const status = getRelativeStatus(item.scheduledAt);

                    return (
                      <div key={item.meetingCode} className="scheduled-row">
                        <div className="scheduled-row-info">
                          <div className="scheduled-title-line">
                            <span className="scheduled-row-title">
                              {item.title}
                            </span>
                            <span
                              className={`scheduled-status-pill ${
                                status.isReady ? "ready" : "upcoming"
                              }`}
                            >
                              {status.label}
                            </span>
                          </div>
                          <span className="scheduled-row-meta">
                            {formatScheduleTimestamp(item.scheduledAt)} ·{" "}
                            {item.meetingCode}
                          </span>
                        </div>

                        <div className="scheduled-row-actions">
                          <button
                            type="button"
                            className="history-action-btn"
                            onClick={() =>
                              handleCopyText(fullLink, item.meetingCode)
                            }
                            title="Copy full meeting link"
                          >
                            {isCopied ? (
                              <>
                                <CheckIcon
                                  style={{ fontSize: 13, color: "#10b981" }}
                                />
                                <span className="copied-text">Copied</span>
                              </>
                            ) : (
                              <>
                                <ContentCopyIcon style={{ fontSize: 13 }} />
                                <span>Copy</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            className="history-rejoin-btn"
                            onClick={() =>
                              handleStartScheduledRoom(item.meetingCode)
                            }
                          >
                            Start
                          </button>

                          <button
                            type="button"
                            className="scheduled-delete-btn"
                            title="Remove room from list"
                            aria-label={`Remove ${item.title}`}
                            onClick={() =>
                              handleDeleteScheduled(item.meetingCode)
                            }
                          >
                            <CloseIcon style={{ fontSize: 14 }} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ── Right Column: Studio Preview Card with User Identity & Live Countdown ── */}
        <aside className="rightPanel" aria-label="Studio workspace preview">
          <div className="home-spotlight-mockup">
            <div className="spotlight-top-bar">
              <div className="spotlight-badge-secure">
                <LockIcon style={{ fontSize: 13 }} />
                <span>LiveKit SFU · Ready</span>
              </div>
              <div className="spotlight-latency">
                <span className="latency-dot" />
                <span>
                  {nextScheduled
                    ? nextStatus?.isReady
                      ? "Room open"
                      : `Next in ${nextCountdown}`
                    : "Standby"}
                </span>
              </div>
            </div>

            <div className="spotlight-main-stage">
              <div className="spotlight-avatar-wrap">
                <div className="spotlight-avatar-initials">{initials}</div>
              </div>

              <div className="spotlight-speaker-info">
                <span className="spotlight-name">{displayName}</span>
                <span className="spotlight-role">
                  {currentUsername
                    ? `@${currentUsername} · Host`
                    : "Meeting Host"}
                </span>
              </div>

              <div className="spotlight-telemetry-pill">
                <CodeIcon style={{ fontSize: 14 }} />
                <span>Video + Collaborative Code Arena</span>
              </div>

              <div className="spotlight-thumb-tile">
                <div className="thumb-avatar">G</div>
                <span className="thumb-name">Guest</span>
                <span className="thumb-mic">
                  <MicIcon style={{ fontSize: 11 }} />
                </span>
              </div>
            </div>

            {/* Live Next Scheduled Meeting Countdown Strip (Appears automatically when a meeting is scheduled) */}
            {nextScheduled && (
              <div className="spotlight-countdown-bar">
                <div className="spotlight-countdown-info">
                  <span className="spotlight-countdown-eyebrow">
                    Next scheduled room
                  </span>
                  <span className="spotlight-countdown-title">
                    {nextScheduled.title}
                  </span>
                  <span className="spotlight-countdown-meta">
                    {formatScheduleTimestamp(nextScheduled.scheduledAt)} ·{" "}
                    {nextScheduled.meetingCode}
                  </span>
                </div>

                <div className="spotlight-countdown-right">
                  <span
                    className={`spotlight-timer-badge ${
                      nextStatus?.isReady ? "ready" : ""
                    }`}
                  >
                    {nextCountdown}
                  </span>
                  <button
                    type="button"
                    className="spotlight-start-btn"
                    onClick={() =>
                      handleStartScheduledRoom(nextScheduled.meetingCode)
                    }
                  >
                    Start →
                  </button>
                </div>
              </div>
            )}

            <div className="spotlight-control-deck" aria-hidden="true">
              <span className="spotlight-btn">
                <MicIcon style={{ fontSize: 16 }} />
              </span>
              <span className="spotlight-btn">
                <VideocamIcon style={{ fontSize: 16 }} />
              </span>
              <span className="spotlight-btn code-active">
                <CodeIcon style={{ fontSize: 16 }} />
                <span>Code</span>
              </span>
              <span className="spotlight-btn chat">
                <ChatIcon style={{ fontSize: 15 }} />
              </span>
              <span className="spotlight-btn leave">
                <CallEndIcon style={{ fontSize: 16 }} />
              </span>
            </div>
          </div>
        </aside>
      </main>

      {/* ── MODAL 1: Schedule Meeting for Later ── */}
      {showScheduleModal && (
        <div
          className="landing-modal-overlay"
          onClick={() => setShowScheduleModal(false)}
        >
          <div
            className="landing-modal-card schedule-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="schedule-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="landing-modal-header">
              <h3 id="schedule-modal-title">Schedule a meeting</h3>
              <button
                type="button"
                className="landing-modal-close"
                aria-label="Close modal"
                onClick={() => setShowScheduleModal(false)}
              >
                ×
              </button>
            </div>
            <p className="landing-modal-desc">
              Create a dedicated link for a specific date and time. Guests can
              enter 5 minutes before the scheduled start.
            </p>

            <form
              className="schedule-form"
              onSubmit={handleCreateScheduledMeeting}
            >
              <div className="profile-field">
                <label className="profile-label" htmlFor="schedule-title-input">
                  Meeting title
                </label>
                <input
                  id="schedule-title-input"
                  type="text"
                  className="profile-input"
                  placeholder="e.g. Frontend Technical Interview"
                  value={scheduleTitle}
                  onChange={(e) => setScheduleTitle(e.target.value)}
                  autoFocus
                  required
                />
              </div>

              <div className="schedule-datetime-grid">
                <div className="profile-field">
                  <label
                    className="profile-label"
                    htmlFor="schedule-date-input"
                  >
                    Date
                  </label>
                  <input
                    id="schedule-date-input"
                    type="date"
                    className="profile-input home-datetime-input"
                    min={getLocalTodayDate()}
                    value={scheduleDate}
                    onChange={(e) => setScheduleDate(e.target.value)}
                    required
                  />
                </div>

                <div className="profile-field">
                  <label
                    className="profile-label"
                    htmlFor="schedule-time-input"
                  >
                    Start time
                  </label>
                  <input
                    id="schedule-time-input"
                    type="time"
                    className="profile-input home-datetime-input"
                    value={scheduleTime}
                    onChange={(e) => setScheduleTime(e.target.value)}
                    required
                  />
                </div>
              </div>

              <label className="schedule-checkbox-row">
                <input
                  type="checkbox"
                  checked={scheduleWaitingRoom}
                  onChange={(e) => setScheduleWaitingRoom(e.target.checked)}
                />
                <span>Enable Waiting Room (Host must admit guests)</span>
              </label>

              <div className="schedule-modal-actions">
                <button
                  type="button"
                  className="dash-btn-secondary"
                  onClick={() => setShowScheduleModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="dash-btn-primary"
                  disabled={creating}
                >
                  {creating ? "Creating link..." : "Create meeting link"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL 2: Shareable Full Meeting Link Popup ── */}
      {createdMeetingModal && (
        <div
          className="landing-modal-overlay"
          onClick={() => setCreatedMeetingModal(null)}
        >
          <div
            className="landing-modal-card schedule-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="created-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="landing-modal-header">
              <h3 id="created-modal-title">Your meeting link is ready</h3>
              <button
                type="button"
                className="landing-modal-close"
                aria-label="Close modal"
                onClick={() => setCreatedMeetingModal(null)}
              >
                ×
              </button>
            </div>

            <p className="landing-modal-desc">
              {createdMeetingModal.isScheduled ? (
                <>
                  Saved to your <strong>Upcoming scheduled rooms</strong> list
                  with a live countdown. Share the link below and click{" "}
                  <strong>Start</strong> when ready.
                </>
              ) : (
                <>
                  Share this link with anyone you want to invite — guests can
                  join directly in their browser with just their name.
                </>
              )}
            </p>

            <div className="share-link-box">
              <div className="share-meta-row">
                <span className="share-meta-title">
                  {createdMeetingModal.title}
                </span>
                <span className="share-meta-time">
                  {createdMeetingModal.isScheduled
                    ? "Scheduled: "
                    : "Created: "}
                  {formatScheduleTimestamp(createdMeetingModal.scheduledAt)}
                </span>
              </div>

              <div className="share-url-row">
                <input
                  type="text"
                  readOnly
                  className="share-url-input"
                  value={createdMeetingModal.fullLink}
                  onFocus={(e) => e.target.select()}
                />
                <button
                  type="button"
                  className="dash-btn-primary"
                  onClick={() =>
                    handleCopyText(createdMeetingModal.fullLink, "modal-link")
                  }
                >
                  {copiedKey === "modal-link" ? "Copied!" : "Copy link"}
                </button>
              </div>

              <button
                type="button"
                className="share-invite-btn"
                onClick={() => {
                  const inviteText = `${displayName} invited you to a NexusMeet session: "${
                    createdMeetingModal.title
                  }"\nTime: ${formatScheduleTimestamp(
                    createdMeetingModal.scheduledAt,
                  )}\nJoin Link: ${
                    createdMeetingModal.fullLink
                  }\nMeeting Code: ${createdMeetingModal.meetingCode}`;
                  handleCopyText(inviteText, "modal-invite");
                }}
              >
                <ContentCopyIcon style={{ fontSize: 14 }} />
                <span>
                  {copiedKey === "modal-invite"
                    ? "Full invitation copied!"
                    : "Copy full meeting invitation"}
                </span>
              </button>
            </div>

            <div className="schedule-modal-actions">
              <button
                type="button"
                className="dash-btn-secondary"
                onClick={() => setCreatedMeetingModal(null)}
              >
                {createdMeetingModal.isScheduled ? "Done" : "Close"}
              </button>
              <button
                type="button"
                className="dash-btn-primary"
                onClick={() => {
                  const code = createdMeetingModal.meetingCode;
                  setCreatedMeetingModal(null);
                  handleStartScheduledRoom(code);
                }}
              >
                {createdMeetingModal.isScheduled
                  ? "Start room now"
                  : "Enter room now"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const AuthenticatedHome = withAuth(Home);

function HomePage() {
  return <AuthenticatedHome />;
}

export default HomePage;
