import CheckIcon from "@mui/icons-material/Check";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import HomeIcon from "@mui/icons-material/Home";
import LogoutIcon from "@mui/icons-material/Logout";
import PersonIcon from "@mui/icons-material/Person";
import VideocamIcon from "@mui/icons-material/Videocam";
import axios from "axios";
import { useContext, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import AuthContext from "../contexts/AuthContext";
import server from "../environment";
import withAuth, { clearAuthSession } from "../utils/withAuth";
import "./Home.css";

const RETENTION_MS = 48 * 60 * 60 * 1000;

function getExpiryMs(entry) {
  if (entry?.expiresAt) {
    const t = new Date(entry.expiresAt).getTime();
    if (!Number.isNaN(t)) return t;
  }
  const anchor = entry?.vault?.endedAt || entry?.date;
  if (!anchor) return null;
  const base = new Date(anchor).getTime();
  return Number.isNaN(base) ? null : base + RETENTION_MS;
}

function formatRemaining(expiryMs, nowMs) {
  if (!expiryMs) return "48h auto-delete";
  const diffMs = expiryMs - nowMs;
  if (diffMs <= 0) return "Expired";
  const hours = Math.floor(diffMs / (60 * 60 * 1000));
  const mins = Math.floor((diffMs % (60 * 60 * 1000)) / (60 * 1000));
  if (hours >= 1) return `${hours}h left`;
  return `${Math.max(1, mins)}m left`;
}

function HistoryContent() {
  const { getHistoryOfUser, setUserData } = useContext(AuthContext);

  const [meetings, setMeetings] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const navigate = useNavigate();

  // Re-evaluate 48h auto-expiry every 60s while the page stays open
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const fetchHistory = async () => {
      setLoading(true);
      setError("");
      try {
        const history = await getHistoryOfUser();
        if (Array.isArray(history)) {
          const sorted = [...history].sort(
            (a, b) => new Date(b.date || 0) - new Date(a.date || 0),
          );
          setMeetings(sorted);
        } else {
          setMeetings([]);
        }
      } catch (err) {
        console.error("Failed to fetch meeting history:", err);
        setError("Unable to load session history.");
      } finally {
        setLoading(false);
      }
    };

    fetchHistory();
  }, [getHistoryOfUser]);

  const handleLogout = () => {
    clearAuthSession();
    if (setUserData) setUserData(null);
    navigate("/auth");
  };

  const getRoomCode = (entry) => {
    return entry?.meetingCode || entry?.meeting_code || "unknown";
  };

  const formatDate = (dateString) => {
    if (!dateString) return "—";
    const date = new Date(dateString);
    if (Number.isNaN(date.getTime())) return "—";

    const day = String(date.getDate()).padStart(2, "0");
    const month = date.toLocaleString("en-US", { month: "short" });
    const year = date.getFullYear();
    return `${day} ${month} ${year}`;
  };

  const formatTime = (dateString) => {
    if (!dateString) return "";
    const date = new Date(dateString);
    if (Number.isNaN(date.getTime())) return "";

    return date.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  };

  const handleCopyCode = (code, rowId) => {
    navigator.clipboard.writeText(code);
    setCopiedId(rowId);
    setTimeout(() => {
      setCopiedId((prev) => (prev === rowId ? null : prev));
    }, 1800);
  };

  const handleOpenVault = (code) => {
    if (!code || code === "unknown") return;
    navigate(`/vault/${encodeURIComponent(code)}`);
  };

  const handleDeleteRecord = async (entry, rowId) => {
    const code = getRoomCode(entry);
    const token = localStorage.getItem("token");
    if (!code || code === "unknown" || !token) return;

    setDeletingId(rowId);
    setError("");
    try {
      const query = entry._id
        ? `?recordId=${encodeURIComponent(entry._id)}`
        : "";
      await axios.delete(
        `${server}/api/vault/${encodeURIComponent(code)}${query}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );

      // Remove all rows for this meetingCode from local UI state immediately
      setMeetings((prev) => prev.filter((m) => getRoomCode(m) !== code));
      setConfirmDeleteId(null);
    } catch (err) {
      console.error("Failed to delete meeting history:", err);
      setError(
        err.response?.data?.message || "Failed to delete session record.",
      );
    } finally {
      setDeletingId(null);
    }
  };

  // Deduplicate by meetingCode AND drop expired 48h records
  const activeMeetings = useMemo(() => {
    const byCode = new Map();

    for (const item of meetings) {
      const expiryMs = getExpiryMs(item);
      if (expiryMs && expiryMs <= nowMs) continue;

      const code = getRoomCode(item);
      const existing = byCode.get(code);

      const itemScore =
        (item.status === "completed" ? 4 : 0) +
        (item.vault?.endedAt ? 2 : 0) +
        (item.organizerToken ? 1 : 0);

      const existingScore = existing
        ? (existing.status === "completed" ? 4 : 0) +
          (existing.vault?.endedAt ? 2 : 0) +
          (existing.organizerToken ? 1 : 0)
        : -1;

      if (!existing || itemScore > existingScore) {
        byCode.set(code, item);
      }
    }

    return Array.from(byCode.values()).sort(
      (a, b) => new Date(b.date || 0) - new Date(a.date || 0),
    );
  }, [meetings, nowMs]);

  const filteredMeetings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeMeetings;
    return activeMeetings.filter((item) =>
      getRoomCode(item).toLowerCase().includes(q),
    );
  }, [activeMeetings, searchQuery]);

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
            onClick={() => navigate("/home")}
          >
            <HomeIcon style={{ fontSize: 18 }} />
            <span>Dashboard</span>
          </button>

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
            className="nav-btn logout-btn"
            onClick={handleLogout}
          >
            <LogoutIcon style={{ fontSize: 18 }} />
            <span>Sign out</span>
          </button>
        </div>
      </header>

      <main className="history-stage">
        <div className="history-header-bar">
          <div className="history-title-group">
            <div className="history-title-row">
              <h1 className="history-heading">Session log</h1>
              <span className="history-count-pill">
                {activeMeetings.length}{" "}
                {activeMeetings.length === 1 ? "record" : "records"}
              </span>
            </div>
            <p className="history-subtitle">
              Post-Meeting Vaults stay available for 48 hours before automatic
              database cleanup.
            </p>
          </div>

          {activeMeetings.length > 0 && (
            <div className="history-search-wrap">
              <svg
                className="history-search-icon"
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="text"
                className="history-search-input"
                placeholder="Filter by room code..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          )}
        </div>

        {error && <div className="profile-feedback error">{error}</div>}

        {loading ? (
          <div className="history-empty-card">
            <span className="history-loading-text">
              Loading session records...
            </span>
          </div>
        ) : activeMeetings.length === 0 ? (
          <div className="history-empty-card">
            <p className="history-empty-title">
              No active sessions in the last 48 hours
            </p>
            <p className="history-empty-desc">
              Rooms you join or host appear here with their Post-Meeting Vault
              for 48 hours before auto-deletion.
            </p>
            <button
              type="button"
              className="dash-btn-primary"
              onClick={() => navigate("/home")}
            >
              <VideocamIcon style={{ fontSize: 18, marginRight: 6 }} />
              Go to dashboard
            </button>
          </div>
        ) : filteredMeetings.length === 0 ? (
          <div className="history-empty-card">
            <p className="history-empty-title">No matching room codes</p>
            <p className="history-empty-desc">
              No session matches "{searchQuery}".
            </p>
          </div>
        ) : (
          <div className="history-ledger">
            <div className="history-ledger-head">
              <span>Room code</span>
              <span>Date</span>
              <span>Time</span>
              <span className="ledger-col-right">Actions</span>
            </div>

            <div className="history-ledger-body">
              {filteredMeetings.map((entry, idx) => {
                const code = getRoomCode(entry);
                const rowId = entry._id || `${code}-${idx}`;
                const isCopied = copiedId === rowId;
                const isConfirming = confirmDeleteId === rowId;
                const isDeleting = deletingId === rowId;
                const expiryMs = getExpiryMs(entry);
                const remainingLabel = formatRemaining(expiryMs, nowMs);

                return (
                  <div key={rowId} className="history-row">
                    <div className="history-cell-code">
                      <span className="history-room-dot" />
                      <span className="history-code-text">{code}</span>
                      <span
                        className="history-expiry-pill"
                        title="Auto-deletes after 48 hours"
                      >
                        {remainingLabel}
                      </span>
                    </div>

                    <div className="history-cell-meta">
                      {formatDate(entry.date)}
                    </div>

                    <div className="history-cell-meta muted">
                      {formatTime(entry.date) || "—"}
                    </div>

                    <div className="history-cell-actions">
                      <button
                        type="button"
                        className="history-action-btn"
                        onClick={() => handleCopyCode(code, rowId)}
                        title="Copy room code"
                      >
                        {isCopied ? (
                          <>
                            <CheckIcon
                              style={{ fontSize: 14, color: "#10b981" }}
                            />
                            <span className="copied-text">Copied</span>
                          </>
                        ) : (
                          <>
                            <ContentCopyIcon style={{ fontSize: 14 }} />
                            <span>Copy</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        className="history-vault-btn"
                        onClick={() => handleOpenVault(code)}
                        title="Open Post-Meeting Vault"
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                        </svg>
                        <span>Vault</span>
                      </button>

                      {isConfirming ? (
                        <div className="history-delete-confirm">
                          <button
                            type="button"
                            className="history-delete-btn is-confirm"
                            disabled={isDeleting}
                            onClick={() => handleDeleteRecord(entry, rowId)}
                          >
                            {isDeleting ? "Deleting..." : "Confirm"}
                          </button>
                          <button
                            type="button"
                            className="history-action-btn"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="history-delete-btn"
                          onClick={() => setConfirmDeleteId(rowId)}
                          title="Delete session from history and database"
                        >
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <polyline points="3 6 5 6 21 6" />
                            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                            <path d="M10 11v6" />
                            <path d="M14 11v6" />
                            <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                          </svg>
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

const AuthenticatedHistory = withAuth(HistoryContent);

export default function History() {
  return <AuthenticatedHistory />;
}
