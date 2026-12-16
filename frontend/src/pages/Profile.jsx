import CheckIcon from "@mui/icons-material/Check";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import HomeIcon from "@mui/icons-material/Home";
import LockOutlinedIcon from "@mui/icons-material/Lock";
import LogoutIcon from "@mui/icons-material/Logout";
import PersonIcon from "@mui/icons-material/Person";
import RestoreIcon from "@mui/icons-material/Restore";
import SecurityIcon from "@mui/icons-material/Security";
import VisibilityOffOutlinedIcon from "@mui/icons-material/VisibilityOffOutlined";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import { useContext, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import AuthContext from "../contexts/AuthContext";
import withAuth, { clearAuthSession } from "../utils/withAuth";
import "./Home.css";

const RETENTION_MS = 48 * 60 * 60 * 1000;

function evaluatePasswordStrength(pwd) {
  if (!pwd) return { score: 0, label: "", level: "" };
  let score = 0;
  if (pwd.length >= 6) score += 1;
  if (pwd.length >= 10) score += 1;
  if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score += 1;
  if (/\d/.test(pwd) || /[^A-Za-z0-9]/.test(pwd)) score += 1;

  if (score <= 1) return { score: 1, label: "Weak", level: "weak" };
  if (score === 2) return { score: 2, label: "Fair", level: "fair" };
  if (score === 3) return { score: 3, label: "Good", level: "good" };
  return { score: 4, label: "Strong", level: "strong" };
}

function getRoomCode(entry) {
  return entry?.meetingCode || entry?.meeting_code || "";
}

function isEntryActive(entry, nowMs) {
  if (entry?.expiresAt) {
    const exp = new Date(entry.expiresAt).getTime();
    if (!Number.isNaN(exp)) return exp > nowMs;
  }
  const anchor = entry?.vault?.endedAt || entry?.date;
  if (!anchor) return true;
  const base = new Date(anchor).getTime();
  return Number.isNaN(base) ? true : base + RETENTION_MS > nowMs;
}

function formatShortDate(dateString) {
  if (!dateString) return "—";
  const d = new Date(dateString);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

// eslint-disable-next-line react-refresh/only-export-components
function Profile() {
  const {
    userData,
    setUserData,
    getUserProfile,
    updateUserProfile,
    changeUserPassword,
    getHistoryOfUser,
  } = useContext(AuthContext);

  const navigate = useNavigate();

  // Tab & loading states
  const [activeTab, setActiveTab] = useState("account"); // "account" | "security"
  const [initialLoading, setInitialLoading] = useState(true);
  const [copiedField, setCopiedField] = useState(null);

  // Saved baseline vs editable fields (tracks unsaved changes cleanly)
  const [savedProfile, setSavedProfile] = useState({
    name: userData?.name || localStorage.getItem("userName") || "",
    username: userData?.username || "",
  });
  const [name, setName] = useState(savedProfile.name);
  const [username, setUsername] = useState(savedProfile.username);

  // Activity stats
  const [recentSessions, setRecentSessions] = useState([]);
  const [hostedCount, setHostedCount] = useState(0);

  // Feedback states
  const [profileMessage, setProfileMessage] = useState("");
  const [profileError, setProfileError] = useState("");
  const [profileLoading, setProfileLoading] = useState(false);

  // Security / Password state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [pwdMessage, setPwdMessage] = useState("");
  const [pwdError, setPwdError] = useState("");
  const [pwdLoading, setPwdLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const loadProfileAndStats = async () => {
      setInitialLoading(true);
      try {
        const [profile, history] = await Promise.all([
          getUserProfile(),
          getHistoryOfUser().catch(() => []),
        ]);

        if (cancelled) return;

        let resolvedUsername = "";
        if (profile) {
          const cleanName = profile.name || "";
          const cleanUsername = profile.username || "";
          resolvedUsername = cleanUsername;
          setSavedProfile({ name: cleanName, username: cleanUsername });
          setName(cleanName);
          setUsername(cleanUsername);
          setUserData(profile);
          if (cleanName) {
            localStorage.setItem("userName", cleanName);
          }
        }

        if (Array.isArray(history)) {
          const nowMs = Date.now();
          const byCode = new Map();

          for (const item of history) {
            if (!isEntryActive(item, nowMs)) continue;
            const code = getRoomCode(item);
            if (!code) continue;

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

          const deduped = Array.from(byCode.values()).sort(
            (a, b) => new Date(b.date || 0) - new Date(a.date || 0),
          );

          setRecentSessions(deduped);
          setHostedCount(
            deduped.filter(
              (m) =>
                Boolean(m.organizerToken) ||
                (resolvedUsername && m.user_id === resolvedUsername),
            ).length,
          );
        }
      } catch (e) {
        console.error("Error loading profile:", e);
      } finally {
        if (!cancelled) setInitialLoading(false);
      }
    };

    loadProfileAndStats();
    return () => {
      cancelled = true;
    };
  }, []);

  const getUserInitials = (fullName) => {
    if (!fullName || !fullName.trim()) return "NM";
    const parts = fullName.trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return fullName.trim().substring(0, 2).toUpperCase();
  };

  const hasProfileChanges = useMemo(() => {
    return (
      name.trim() !== savedProfile.name.trim() ||
      username.trim() !== savedProfile.username.trim()
    );
  }, [name, username, savedProfile]);

  const passwordStrength = useMemo(
    () => evaluatePasswordStrength(newPassword),
    [newPassword],
  );

  const passwordsMatch =
    confirmPassword.length > 0 && newPassword === confirmPassword;
  const passwordsMismatch =
    confirmPassword.length > 0 && newPassword !== confirmPassword;

  const canSubmitPassword =
    !pwdLoading &&
    currentPassword.length > 0 &&
    newPassword.length >= 6 &&
    newPassword === confirmPassword &&
    currentPassword !== newPassword;

  const latestSession = recentSessions[0] || null;
  const lastMeetingCode = latestSession ? getRoomCode(latestSession) : "";

  const handleCopyText = (text, key) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedField(key);
    setTimeout(() => {
      setCopiedField((prev) => (prev === key ? null : prev));
    }, 1600);
  };

  const handleResetProfile = () => {
    setName(savedProfile.name);
    setUsername(savedProfile.username);
    setProfileError("");
    setProfileMessage("");
  };

  const handleUpdateProfile = async (e) => {
    e.preventDefault();
    setProfileError("");
    setProfileMessage("");

    if (!name.trim() || !username.trim()) {
      setProfileError("Full name and username cannot be empty.");
      return;
    }

    if (!hasProfileChanges) return;

    setProfileLoading(true);
    try {
      const res = await updateUserProfile({
        name: name.trim(),
        username: username.trim(),
      });

      const updatedUser = res.user || {
        name: name.trim(),
        username: username.trim(),
      };

      setSavedProfile({
        name: updatedUser.name,
        username: updatedUser.username,
      });
      setName(updatedUser.name);
      setUsername(updatedUser.username);
      setUserData(updatedUser);
      localStorage.setItem("userName", updatedUser.name);
      setProfileMessage(res.message || "Profile updated successfully.");
    } catch (err) {
      setProfileError(
        err.response?.data?.message || "Failed to update profile.",
      );
    } finally {
      setProfileLoading(false);
    }
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setPwdError("");
    setPwdMessage("");

    if (newPassword.length < 6) {
      setPwdError("New password must be at least 6 characters long.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setPwdError("New password and confirmation do not match.");
      return;
    }

    if (currentPassword === newPassword) {
      setPwdError("New password must be different from your current password.");
      return;
    }

    setPwdLoading(true);
    try {
      const res = await changeUserPassword(currentPassword, newPassword);
      setPwdMessage(res.message || "Password updated successfully.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setPwdError(err.response?.data?.message || "Failed to change password.");
    } finally {
      setPwdLoading(false);
    }
  };

  const handleLogout = () => {
    clearAuthSession();
    setUserData(null);
    navigate("/auth");
  };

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
            <HomeIcon fontSize="small" />
            <span>Dashboard</span>
          </button>

          <button
            type="button"
            className="nav-btn"
            onClick={() => navigate("/history")}
          >
            <RestoreIcon fontSize="small" />
            <span>History</span>
          </button>

          <button
            type="button"
            className="nav-btn logout-btn"
            onClick={handleLogout}
          >
            <LogoutIcon fontSize="small" />
            <span>Sign out</span>
          </button>
        </div>
      </header>

      <main className="profile-stage">
        <div className="profile-page-head">
          <div>
            <h1 className="profile-page-title">Account Settings</h1>
            <p className="profile-page-desc">
              Manage your identity, active sessions, and sign-in security.
            </p>
          </div>
        </div>

        <div className="profile-workspace">
          {/* ── Left Column: Identity, Live Stats & Recent Vaults ── */}
          <aside className="profile-sidebar-card">
            <div className="profile-banner" aria-hidden="true" />

            <div className="profile-identity-block">
              <div className="profile-avatar-large">
                {getUserInitials(name || savedProfile.name)}
              </div>

              <div className="profile-header-info">
                <div className="profile-title-row">
                  <h2 className="profile-name-heading">
                    {initialLoading && !name
                      ? "Loading..."
                      : name || "NexusMeet User"}
                  </h2>
                  <span className="profile-account-badge">Active</span>
                </div>

                <div className="profile-handle-row">
                  <span className="profile-subtext">
                    {savedProfile.username
                      ? `@${savedProfile.username}`
                      : "No username set"}
                  </span>
                  {savedProfile.username && (
                    <button
                      type="button"
                      className="profile-copy-chip"
                      onClick={() =>
                        handleCopyText(savedProfile.username, "username")
                      }
                      title="Copy username"
                    >
                      {copiedField === "username" ? (
                        <CheckIcon style={{ fontSize: 13 }} />
                      ) : (
                        <ContentCopyIcon style={{ fontSize: 13 }} />
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Live KPI Row */}
            <div className="profile-stats-grid">
              <div className="profile-stat-box">
                <span className="profile-stat-value">
                  {initialLoading ? "—" : recentSessions.length}
                </span>
                <span className="profile-stat-label">Active Vaults (48h)</span>
              </div>

              <div className="profile-stat-box">
                <span className="profile-stat-value">
                  {initialLoading ? "—" : hostedCount}
                </span>
                <span className="profile-stat-label">Hosted Sessions</span>
              </div>
            </div>

            {/* Latest Room Quick Card */}
            <div className="profile-latest-room">
              <div className="profile-latest-head">
                <span className="profile-stat-label">Last Active Room</span>
                {latestSession?.date && (
                  <span className="profile-latest-time">
                    {formatShortDate(latestSession.date)}
                  </span>
                )}
              </div>

              {lastMeetingCode ? (
                <div className="profile-latest-row">
                  <span className="profile-stat-value code-val">
                    {lastMeetingCode}
                  </span>
                  <div className="profile-latest-actions">
                    <button
                      type="button"
                      className="profile-mini-btn"
                      onClick={() => handleCopyText(lastMeetingCode, "room")}
                      title="Copy room code"
                    >
                      {copiedField === "room" ? "Copied" : "Copy"}
                    </button>
                    <button
                      type="button"
                      className="profile-mini-btn primary"
                      onClick={() =>
                        navigate(
                          `/vault/${encodeURIComponent(lastMeetingCode)}`,
                        )
                      }
                    >
                      Vault →
                    </button>
                  </div>
                </div>
              ) : (
                <p className="profile-latest-empty">
                  No active rooms in the last 48 hours.
                </p>
              )}
            </div>

            {/* Quick Section Switcher */}
            <nav className="profile-side-nav" aria-label="Settings sections">
              <button
                type="button"
                className={`profile-nav-item ${activeTab === "account" ? "active" : ""}`}
                onClick={() => setActiveTab("account")}
              >
                <PersonIcon style={{ fontSize: 17 }} />
                <span>Account Details</span>
                {hasProfileChanges && <span className="profile-unsaved-dot" />}
              </button>

              <button
                type="button"
                className={`profile-nav-item ${activeTab === "security" ? "active" : ""}`}
                onClick={() => setActiveTab("security")}
              >
                <SecurityIcon style={{ fontSize: 17 }} />
                <span>Password &amp; Security</span>
              </button>

              <button
                type="button"
                className="profile-nav-item"
                onClick={() => navigate("/history")}
              >
                <RestoreIcon style={{ fontSize: 17 }} />
                <span>View Full Session Log</span>
              </button>
            </nav>
          </aside>

          {/* ── Right Column: Interactive Settings Panel ── */}
          <section className="profile-main-card">
            {/* Mobile Segmented Switcher */}
            <div className="profile-mobile-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "account"}
                className={`profile-mobile-tab ${activeTab === "account" ? "active" : ""}`}
                onClick={() => setActiveTab("account")}
              >
                Account
                {hasProfileChanges && <span className="profile-unsaved-dot" />}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "security"}
                className={`profile-mobile-tab ${activeTab === "security" ? "active" : ""}`}
                onClick={() => setActiveTab("security")}
              >
                Security
              </button>
            </div>

            {activeTab === "account" && (
              <form onSubmit={handleUpdateProfile} className="profile-form">
                <div className="profile-panel-head">
                  <div>
                    <h2 className="profile-section-title">Account Details</h2>
                    <p className="profile-section-sub">
                      This name appears to other participants in your calls and
                      Post-Meeting Vault attendance logs.
                    </p>
                  </div>
                  {hasProfileChanges && (
                    <span className="profile-unsaved-pill">
                      Unsaved changes
                    </span>
                  )}
                </div>

                <div className="profile-field">
                  <label className="profile-label" htmlFor="profile-name">
                    Display Name
                  </label>
                  <input
                    id="profile-name"
                    type="text"
                    className="profile-input"
                    placeholder="Enter your full name"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (profileMessage) setProfileMessage("");
                    }}
                    disabled={initialLoading}
                    required
                  />
                </div>

                <div className="profile-field">
                  <label className="profile-label" htmlFor="profile-username">
                    Username / Email
                  </label>
                  <input
                    id="profile-username"
                    type="text"
                    className="profile-input"
                    placeholder="Enter your username or email"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      if (profileMessage) setProfileMessage("");
                    }}
                    disabled={initialLoading}
                    required
                  />
                  <span className="profile-field-hint">
                    Used to sign in and link completed meetings to your history.
                  </span>
                </div>

                {profileError && (
                  <div className="profile-feedback error" role="alert">
                    {profileError}
                  </div>
                )}
                {profileMessage && (
                  <div className="profile-feedback success" role="status">
                    {profileMessage}
                  </div>
                )}

                <div className="profile-actions-row">
                  {hasProfileChanges && (
                    <button
                      type="button"
                      className="profile-reset-btn"
                      onClick={handleResetProfile}
                      disabled={profileLoading}
                    >
                      Discard
                    </button>
                  )}
                  <button
                    type="submit"
                    className="profile-save-btn"
                    disabled={
                      profileLoading || !hasProfileChanges || initialLoading
                    }
                  >
                    {profileLoading ? "Saving Changes..." : "Save Changes"}
                  </button>
                </div>
              </form>
            )}

            {activeTab === "security" && (
              <form onSubmit={handlePasswordSubmit} className="profile-form">
                <div className="profile-section-header">
                  <div>
                    <div className="profile-section-title-wrap">
                      <LockOutlinedIcon
                        fontSize="small"
                        className="profile-lock-icon"
                      />
                      <h2 className="profile-section-title">
                        Password &amp; Security
                      </h2>
                    </div>
                    <p className="profile-section-sub">
                      Use at least 6 characters. Mixing uppercase letters and
                      numbers strengthens your account.
                    </p>
                  </div>

                  <button
                    type="button"
                    className="profile-toggle-pwd"
                    onClick={() => setShowPasswords((v) => !v)}
                  >
                    {showPasswords ? (
                      <>
                        <VisibilityOffOutlinedIcon fontSize="inherit" /> Hide
                      </>
                    ) : (
                      <>
                        <VisibilityOutlinedIcon fontSize="inherit" /> Show
                      </>
                    )}
                  </button>
                </div>

                <div className="profile-field">
                  <label className="profile-label" htmlFor="current-password">
                    Current Password
                  </label>
                  <input
                    id="current-password"
                    type={showPasswords ? "text" : "password"}
                    className="profile-input"
                    placeholder="Enter your current password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => {
                      setCurrentPassword(e.target.value);
                      if (pwdError) setPwdError("");
                    }}
                    required
                  />
                </div>

                <div className="profile-pwd-grid">
                  <div className="profile-field">
                    <label className="profile-label" htmlFor="new-password">
                      New Password
                    </label>
                    <input
                      id="new-password"
                      type={showPasswords ? "text" : "password"}
                      className="profile-input"
                      placeholder="Min. 6 characters"
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        if (pwdError) setPwdError("");
                      }}
                      required
                    />
                  </div>

                  <div className="profile-field">
                    <label className="profile-label" htmlFor="confirm-password">
                      Confirm New Password
                    </label>
                    <input
                      id="confirm-password"
                      type={showPasswords ? "text" : "password"}
                      className="profile-input"
                      placeholder="Repeat new password"
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (pwdError) setPwdError("");
                      }}
                      required
                    />
                  </div>
                </div>

                {/* Live Password Strength & Match Indicator */}
                {newPassword.length > 0 && (
                  <div className="profile-strength-wrap">
                    <div className="profile-strength-bars">
                      {[1, 2, 3, 4].map((step) => (
                        <span
                          key={step}
                          className={`profile-strength-bar ${
                            passwordStrength.score >= step
                              ? `level-${passwordStrength.level}`
                              : ""
                          }`}
                        />
                      ))}
                    </div>
                    <div className="profile-strength-meta">
                      <span
                        className={`profile-strength-label level-${passwordStrength.level}`}
                      >
                        Strength: {passwordStrength.label}
                      </span>
                      {passwordsMatch && (
                        <span className="profile-match-ok">
                          ✓ Passwords match
                        </span>
                      )}
                      {passwordsMismatch && (
                        <span className="profile-match-err">
                          Passwords do not match
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {pwdError && (
                  <div className="profile-feedback error" role="alert">
                    {pwdError}
                  </div>
                )}
                {pwdMessage && (
                  <div className="profile-feedback success" role="status">
                    {pwdMessage}
                  </div>
                )}

                <div className="profile-actions-row">
                  <button
                    type="submit"
                    className="profile-save-btn"
                    disabled={!canSubmitPassword}
                  >
                    {pwdLoading ? "Updating Password..." : "Update Password"}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}

export default withAuth(Profile);
