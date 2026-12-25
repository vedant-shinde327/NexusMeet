// frontend/src/pages/LandingPage.jsx
import { useEffect, useState } from "react";
import { useNavigate, Navigate, Link } from "react-router-dom";
import { isSessionValid } from "../utils/withAuth";
import { warmupBackend } from "../utils/warmupBackend";
import "../App.css";
import MicNoneOutlinedIcon from "@mui/icons-material/Mic";
import VideocamOutlinedIcon from "@mui/icons-material/Videocam";
import CodeIcon from "@mui/icons-material/Code";
import ChatBubbleOutlineOutlinedIcon from "@mui/icons-material/Chat";
import CallEndOutlinedIcon from "@mui/icons-material/CallEnd";

function extractRoomCode(rawInput) {
  const trimmed = String(rawInput || "").trim();
  if (!trimmed) return "";

  try {
    if (trimmed.includes("://") || trimmed.includes("/")) {
      const url = trimmed.includes("://")
        ? new URL(trimmed)
        : new URL(`https://placeholder.local/${trimmed.replace(/^\/+/, "")}`);
      const segments = url.pathname.split("/").filter(Boolean);
      return segments[segments.length - 1] || "";
    }
  } catch {
    // Fall back to raw trimmed input
  }

  return trimmed.replace(/\s+/g, "");
}

export default function LandingPage() {
  const navigate = useNavigate();
  const [joinInput, setJoinInput] = useState("");
  const [joinError, setJoinError] = useState("");

  useEffect(() => {
    warmupBackend();
  }, []);

  if (isSessionValid()) {
    return <Navigate to="/home" replace />;
  }

  const handleJoinSubmit = (e) => {
    e.preventDefault();
    const code = extractRoomCode(joinInput);
    if (!code) {
      setJoinError("Paste a meeting link or enter a room code.");
      return;
    }
    setJoinError("");
    navigate(`/meeting/${encodeURIComponent(code)}`);
  };

  return (
    <div className="landing-page">
      {/* Top Navigation */}
      <header className="landing-navbar">
        <div className="landing-brand" onClick={() => navigate("/")}>
          <div className="landing-logo-wrap">
            <img
              src="/favicon.svg"
              alt="NexusMeet Logo"
              className="landing-logo"
              width="20"
              height="20"
            />
          </div>
          <span className="landing-brand-name">NexusMeet</span>
        </div>

        <nav className="landing-nav-actions">
          <button
            type="button"
            className="landing-nav-link"
            onClick={() => navigate("/auth", { state: { mode: "register" } })}
          >
            Create Account
          </button>
          <button
            type="button"
            className="landing-btn-primary landing-btn-sm"
            onClick={() => navigate("/auth", { state: { mode: "login" } })}
          >
            Sign In
          </button>
        </nav>
      </header>

      {/* Hero Section */}
      <main className="landing-main">
        <section className="landing-hero">
          <div className="landing-hero-content">
            <div className="landing-pill">
              <span className="landing-pill-dot" />
              <span>Instant browser meetings · No downloads</span>
            </div>

            <h1 className="landing-title">
              Video calls with a live code editor.
            </h1>

            <p className="landing-subtitle">
              Meet face-to-face, write and run code together in real time, and
              automatically save your code, chat, and attendance after the call.
            </p>

            {/* Primary Actions: Start or Join */}
            <div className="landing-action-bar">
              <button
                type="button"
                className="landing-btn-primary landing-btn-lg"
                onClick={() => navigate("/auth", { state: { mode: "login" } })}
              >
                Start a meeting
              </button>

              <form className="landing-join-form" onSubmit={handleJoinSubmit}>
                <input
                  type="text"
                  className="landing-join-input"
                  placeholder="Paste meeting link or code"
                  aria-label="Meeting link or code"
                  value={joinInput}
                  onChange={(e) => {
                    setJoinInput(e.target.value);
                    if (joinError) setJoinError("");
                  }}
                />
                <button
                  type="submit"
                  className="landing-join-btn"
                  disabled={!joinInput.trim()}
                >
                  Join
                </button>
              </form>
            </div>

            {joinError && <p className="landing-join-error">{joinError}</p>}

            <div className="landing-features-row">
              <div className="landing-feature-item">
                <span className="landing-check">✓</span> Guests join with 1 link
              </div>
              <div className="landing-feature-item">
                <span className="landing-check">✓</span> Live code &amp; output
              </div>
              <div className="landing-feature-item">
                <span className="landing-check">✓</span> Auto-saved summary
              </div>
            </div>
          </div>

          {/* Product Preview: Shows Code + Video at a glance */}
          <div className="landing-hero-visual">
            <div className="landing-app-mockup">
              <div className="mockup-top-bar">
                <div className="mockup-dots">
                  <span className="dot" />
                  <span className="dot" />
                  <span className="dot" />
                </div>
                <div className="mockup-url">nexusmeet / pair-session</div>
                <div className="mockup-badge-live">Live</div>
              </div>

              <div className="mockup-workspace">
                <div className="mockup-code-panel">
                  <div className="mockup-code-head">
                    <span className="mockup-lang-tag">Python 3</span>
                    <span className="mockup-run-pill">▶ Run</span>
                  </div>
                  <pre className="mockup-code-body">
                    {`def two_sum(nums, target):
    seen = {}
    for i, n in enumerate(nums):
        if target - n in seen:
            return [seen[target - n], i]
        seen[n] = i`}
                  </pre>
                  <div className="mockup-code-output">
                    <span className="mockup-out-ok">✓ Output:</span> [0, 1] ·
                    18ms
                  </div>
                </div>

                <div className="mockup-video-stack">
                  <div className="mockup-video-tile active-speaker">
                    <div className="mockup-avatar">AR</div>
                    <span className="mockup-name-tag">Aarav · Host</span>
                    <span className="mockup-mic-icon">
                      <MicNoneOutlinedIcon style={{ fontSize: 13 }} />
                    </span>
                  </div>
                  <div className="mockup-video-tile">
                    <div className="mockup-avatar">MS</div>
                    <span className="mockup-name-tag">Maya</span>
                    <span className="mockup-mic-icon">
                      <MicNoneOutlinedIcon style={{ fontSize: 13 }} />
                    </span>
                  </div>
                </div>
              </div>

              <div className="mockup-control-bar">
                <span className="mockup-ctrl-btn">
                  <MicNoneOutlinedIcon style={{ fontSize: 16 }} />
                </span>
                <span className="mockup-ctrl-btn">
                  <VideocamOutlinedIcon style={{ fontSize: 16 }} />
                </span>
                <span className="mockup-ctrl-btn is-code">
                  <CodeIcon style={{ fontSize: 16 }} />
                </span>
                <span className="mockup-ctrl-btn">
                  <ChatBubbleOutlineOutlinedIcon style={{ fontSize: 15 }} />
                </span>
                <span className="mockup-ctrl-btn end">
                  <CallEndOutlinedIcon style={{ fontSize: 16 }} />
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* 3-Step Plain-English Explainer */}
        <section className="landing-steps" aria-label="How NexusMeet works">
          <div className="landing-step-card">
            <span className="landing-step-num">01</span>
            <h3>Create or join in seconds</h3>
            <p>
              Start a room and share one link. Friends and candidates join right
              in the browser with just their name.
            </p>
          </div>

          <div className="landing-step-card">
            <span className="landing-step-num">02</span>
            <h3>Talk &amp; code together</h3>
            <p>
              Toggle the shared code editor anytime to write, edit, and run
              JavaScript, Python, C++, Java, or C live.
            </p>
          </div>

          <div className="landing-step-card">
            <span className="landing-step-num">03</span>
            <h3>Keep the summary</h3>
            <p>
              When the call ends, executed code, shared links, chat, and
              attendance save automatically for 48 hours.
            </p>
          </div>
          <Link className="policy" to="/privacy">
            Privacy
          </Link>
          <Link className="policy" to="/terms">
            Terms
          </Link>
        </section>
      </main>
    </div>
  );
}
