import { useContext, useState, useEffect, useRef } from "react";
import { useLocation, useNavigate, Navigate, Link } from "react-router-dom";
import { isSessionValid } from "../utils/withAuth.jsx";
import AuthContext from "../contexts/AuthContext.jsx";
import "./Login.css";

export default function Authentication() {
  const location = useLocation();
  const navigate = useNavigate();

  const [showPassword, setShowPassword] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [loading, setLoading] = useState(false);

  // formState: 0 = Sign In, 1 = Create Account
  const [formState, setFormState] = useState(
    location.state?.mode === "register" ? 1 : 0,
  );

  const { handleRegister, handleLogin, handleGoogleLogin } =
    useContext(AuthContext);

  const googleLoginHandlerRef = useRef(handleGoogleLogin);
  useEffect(() => {
    googleLoginHandlerRef.current = handleGoogleLogin;
  }, [handleGoogleLogin]);

  // Guarded Google Identity Services initialization + responsive button width
  useEffect(() => {
    const googleClientId =
      import.meta.env.VITE_GOOGLE_CLIENT_ID ||
      "807864576822-9gdormbgc60pkprc3ft8jvbok6qmudsq.apps.googleusercontent.com";

    const initAndRenderGoogleButton = () => {
      if (!window.google?.accounts?.id) return;

      if (!window.__nexusGsiInitialized) {
        window.google.accounts.id.initialize({
          client_id: googleClientId,
          ux_mode: "popup",
          use_fedcm_for_prompt: false,
          callback: async (response) => {
            try {
              setError("");
              setSuccessMessage("");
              setLoading(true);
              if (googleLoginHandlerRef.current) {
                await googleLoginHandlerRef.current(response.credential);
                setSuccessMessage("Signed in with Google!");
              } else {
                setError("Google login function is not available.");
              }
            } catch (err) {
              setError(
                err.response?.data?.message ||
                  err.message ||
                  "Google sign-in failed",
              );
            } finally {
              setLoading(false);
            }
          },
        });
        window.__nexusGsiInitialized = true;
      }

      window.google.accounts.id.disableAutoSelect();

      const btnContainer = document.getElementById("google-button-div");
      if (btnContainer) {
        btnContainer.innerHTML = "";
        const measured = Math.floor(
          btnContainer.getBoundingClientRect().width || 320,
        );
        const buttonWidth = Math.min(360, Math.max(220, measured));

        window.google.accounts.id.renderButton(btnContainer, {
          theme: "filled_black",
          size: "large",
          shape: "rectangular",
          text: formState === 0 ? "signin_with" : "signup_with",
          logo_alignment: "left",
          width: buttonWidth,
        });
      }
    };

    if (window.google?.accounts?.id) {
      initAndRenderGoogleButton();
      return;
    }

    let script = document.getElementById("google-client-script");
    if (!script) {
      script = document.createElement("script");
      script.id = "google-client-script";
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.onload = initAndRenderGoogleButton;
      document.body.appendChild(script);
    } else {
      script.addEventListener("load", initAndRenderGoogleButton);
      return () =>
        script.removeEventListener("load", initAndRenderGoogleButton);
    }
  }, [formState]);

  const switchMode = (nextMode) => {
    setFormState(nextMode);
    setError("");
    setSuccessMessage("");
  };

  const handleAuth = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMessage("");
    setLoading(true);

    try {
      if (formState === 0) {
        await handleLogin(username.trim(), password);
        setSuccessMessage("Signed in successfully!");
      } else {
        if (!name.trim()) {
          throw new Error("Full name is required");
        }
        const result = await handleRegister(
          name.trim(),
          username.trim(),
          password,
        );
        setSuccessMessage(
          result || "Account created! Sign in with your new credentials.",
        );
        setTimeout(() => {
          setFormState(0);
          setPassword("");
        }, 1400);
      }
    } catch (err) {
      const message =
        err.response?.data?.message || err.message || "Something went wrong";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  if (isSessionValid()) {
    const savedRedirect = sessionStorage.getItem("postLoginRedirect");
    if (savedRedirect) {
      sessionStorage.removeItem("postLoginRedirect");
      return <Navigate to={savedRedirect} replace />;
    }
    return <Navigate to="/home" replace />;
  }

  return (
    <>
      {successMessage && (
        <div className="success-popup" role="status">
          <span className="success-popup-check">✓</span>
          <span>{successMessage}</span>
        </div>
      )}

      <div className="login-page">
        {/* ── Left Editorial Showcase Panel (Desktop) ── */}
        <aside className="login-left">
          <div className="login-left-grid" aria-hidden="true" />
          <div className="login-left-glow" aria-hidden="true" />

          <div className="login-left-inner">
            <button
              type="button"
              className="login-logo"
              onClick={() => navigate("/")}
            >
              <div className="login-logo-icon">
                <img
                  src="/favicon.svg"
                  alt="NexusMeet"
                  width="20"
                  height="20"
                />
              </div>
              <span className="login-logo-text">NexusMeet</span>
            </button>

            <div className="login-hero">
              <div className="login-eyebrow">
                <span className="login-eyebrow-dot" />
                <span>Browser-native workspace</span>
              </div>

              <h1 className="login-heading">
                Video calls built for live coding.
              </h1>

              <p className="login-subtext">
                Host meetings, collaborate in a shared code editor, and keep
                executed runs, links, chat, and attendance automatically saved
                for 48 hours.
              </p>

              <ul className="login-highlights">
                <li>
                  <span className="login-highlight-icon">✓</span>
                  <span>
                    <strong>Zero downloads</strong> — guests join any room with
                    one link
                  </span>
                </li>
                <li>
                  <span className="login-highlight-icon">✓</span>
                  <span>
                    <strong>Real-time Code Arena</strong> — run JS, Python, C++,
                    Java &amp; C together
                  </span>
                </li>
                <li>
                  <span className="login-highlight-icon">✓</span>
                  <span>
                    <strong>Post-Meeting Vault</strong> — export code,
                    attendance CSV &amp; notes
                  </span>
                </li>
              </ul>
            </div>

            <div className="login-badge">
              <span className="login-badge-dot" />
              <span className="login-badge-text">
                LiveKit SFU · Yjs CRDT · 48h auto-cleanup
              </span>
            </div>
          </div>
        </aside>

        {/* ── Right Auth Form Panel ── */}
        <main className="login-right">
          {/* Mobile Brand Header (visible only <= 860px) */}
          <div className="login-mobile-header">
            <button
              type="button"
              className="login-logo"
              onClick={() => navigate("/")}
            >
              <div className="login-logo-icon">
                <img
                  src="/favicon.svg"
                  alt="NexusMeet"
                  width="18"
                  height="18"
                />
              </div>
              <span className="login-logo-text">NexusMeet</span>
            </button>

            <button
              type="button"
              className="login-back-link"
              onClick={() => navigate("/")}
            >
              ← Home
            </button>
          </div>

          <div className="login-card">
            {/* Segmented Mode Switcher */}
            <div className="login-mode-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={formState === 0}
                className={`login-mode-tab ${formState === 0 ? "active" : ""}`}
                onClick={() => switchMode(0)}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={formState === 1}
                className={`login-mode-tab ${formState === 1 ? "active" : ""}`}
                onClick={() => switchMode(1)}
              >
                Create account
              </button>
            </div>

            <div className="login-card-head">
              <h2 className="login-card-title">
                {formState === 0 ? "Welcome back" : "Create your account"}
              </h2>
              <p className="login-card-sub">
                {formState === 0
                  ? "Sign in to host meetings and access your Vaults."
                  : "Free account to host rooms and save 48h meeting summaries."}
              </p>
            </div>

            {/* Google OAuth Button Container */}
            <div id="google-button-div" className="login-google-slot" />

            <div className="login-divider">
              <div className="login-divider-line" />
              <span className="login-divider-text">
                or continue with username
              </span>
              <div className="login-divider-line" />
            </div>

            {/* Form Fields */}
            <form className="login-fields" onSubmit={handleAuth}>
              {formState === 1 && (
                <div className="login-field">
                  <label className="login-label" htmlFor="auth-fullname">
                    Full name
                  </label>
                  <input
                    id="auth-fullname"
                    className="login-input"
                    type="text"
                    placeholder="e.g. Aarav Sharma"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>
              )}

              <div className="login-field">
                <label className="login-label" htmlFor="auth-username">
                  Username
                </label>
                <input
                  id="auth-username"
                  className="login-input"
                  type="text"
                  placeholder="Enter your username"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>

              <div className="login-field">
                <label className="login-label" htmlFor="auth-password">
                  Password
                </label>
                <div className="login-input-wrap">
                  <input
                    id="auth-password"
                    className="login-input login-input-password"
                    type={showPassword ? "text" : "password"}
                    placeholder={
                      formState === 1
                        ? "At least 6 characters"
                        : "Enter password"
                    }
                    autoComplete={
                      formState === 0 ? "current-password" : "new-password"
                    }
                    minLength={formState === 1 ? 6 : undefined}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />

                  <button
                    type="button"
                    className="login-eye-btn"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={
                      showPassword ? "Hide password" : "Show password"
                    }
                  >
                    {showPassword ? (
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    ) : (
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              {error && (
                <div className="login-error-box" role="alert">
                  {error}
                </div>
              )}

              <button
                type="submit"
                className="login-submit-btn"
                disabled={loading}
              >
                {loading
                  ? formState === 0
                    ? "Signing in..."
                    : "Creating account..."
                  : formState === 0
                    ? "Sign in"
                    : "Create account"}
              </button>
            </form>

            <p className="login-signup-text">
              {formState === 0
                ? "New to NexusMeet?"
                : "Already have an account?"}{" "}
              <button
                type="button"
                className="login-signup-link"
                onClick={() => switchMode(formState === 0 ? 1 : 0)}
              >
                {formState === 0 ? "Create free account" : "Sign in"}
              </button>
            </p>

            <p
              style={{
                fontSize: "0.78rem",
                color: "#6b7280",
                marginTop: "12px",
                textAlign: "center",
              }}
            >
              By continuing, you agree to our{" "}
              <Link to="/terms" style={{ color: "#9ca3af" }}>
                Terms
              </Link>{" "}
              &amp;{" "}
              <Link to="/privacy" style={{ color: "#9ca3af" }}>
                Privacy Policy
              </Link>{" "}
              (48h Vault retention).
            </p>
          </div>
        </main>
      </div>
    </>
  );
}
