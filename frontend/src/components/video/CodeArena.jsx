// frontend/src/components/video/CodeArena.jsx
import { memo, useState, useCallback, useEffect, useRef } from "react";
import Editor from "@monaco-editor/react";
import api from "../../utils/app.js";
import { useCollaborativeCode } from "../../hooks/useCollaborativeCode";
import "./CodeArena.css";

const LANGUAGES = [
  { id: "javascript", label: "JavaScript" },
  { id: "python", label: "Python 3" },
  { id: "cpp", label: "C++" },
  { id: "java", label: "Java" },
  { id: "c", label: "C" },
];

const MOBILE_BREAKPOINT = 820;

function defineNexusObsidianTheme(monaco) {
  monaco.editor.defineTheme("nexus-obsidian", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "64748b", fontStyle: "italic" },
      { token: "keyword", foreground: "22d3ee", fontStyle: "bold" },
      { token: "string", foreground: "fbbf24" },
      { token: "number", foreground: "34d399" },
    ],
    colors: {
      "editor.background": "#090d16",
      "editor.foreground": "#f1f5f9",
      "editorLineNumber.foreground": "#475569",
      "editorLineNumber.activeForeground": "#22d3ee",
      "editor.lineHighlightBackground": "#111827",
      "editor.selectionBackground": "#06b6d433",
      "editorCursor.foreground": "#22d3ee",
    },
  });
}

const CodeArena = memo(function CodeArena({
  socketRef,
  roomId,
  username,
  isOrganizer,
  onClose,
}) {
  const {
    language,
    allowGuestWrite,
    allowGuestRun,
    interviewMode,
    output,
    integrityEvents,
    isSynced,
    bindEditor,
    getCurrentCode,
  } = useCollaborativeCode({ socketRef, roomId, username, isOrganizer });

  const [stdin, setStdin] = useState("");
  const [isRunning, setIsRunning] = useState(false);
  const [runError, setRunError] = useState("");
  const [consoleTab, setConsoleTab] = useState("output");
  const [mobileEditUnlocked, setMobileEditUnlocked] = useState(false);
  const [mobileTab, setMobileTab] = useState("code"); // "code" | "output"
  const [showMobileOptions, setShowMobileOptions] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(
    () =>
      typeof window !== "undefined" && window.innerWidth <= MOBILE_BREAKPOINT,
  );

  const lastOutputRef = useRef(output);

  useEffect(() => {
    const onResize = () =>
      setIsMobileViewport(window.innerWidth <= MOBILE_BREAKPOINT);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Auto-switch mobile users to Output tab whenever a NEW run finishes (self or remote)
  useEffect(() => {
    if (output && output !== lastOutputRef.current) {
      lastOutputRef.current = output;
      if (window.innerWidth <= MOBILE_BREAKPOINT) {
        setMobileTab("output");
        setConsoleTab("output");
      }
    }
  }, [output]);

  const canWrite =
    isOrganizer ||
    (allowGuestWrite && (!isMobileViewport || mobileEditUnlocked));
  const canRun = isOrganizer || allowGuestRun;

  const handleLanguageChange = useCallback(
    (e) => {
      const nextLang = e.target.value;
      const shouldLoadTemplate = window.confirm(
        `Switch language to ${nextLang.toUpperCase()} and load starter template? (Cancel keeps existing code)`,
      );
      socketRef.current?.emit("code:change-language", {
        roomId,
        language: nextLang,
        loadTemplate: shouldLoadTemplate,
      });
    },
    [roomId, socketRef],
  );

  const handleRunCode = useCallback(async () => {
    const code = getCurrentCode();
    if (!code.trim()) return;

    if (!localStorage.getItem("token")) {
      setConsoleTab("output");
      if (window.innerWidth <= MOBILE_BREAKPOINT) {
        setMobileTab("output");
        setShowMobileOptions(false);
      }
      setRunError("Please sign in to a NexusMeet account to execute code.");
      return;
    }

    setIsRunning(true);
    setRunError("");
    setConsoleTab("output");
    if (window.innerWidth <= MOBILE_BREAKPOINT) {
      setMobileTab("output");
      setShowMobileOptions(false);
    }

    try {
      const res = await api.post(
        "/api/code/execute",
        {
          roomId,
          socketId: socketRef.current?.id || null,
          language,
          code,
          stdin,
        },
        { timeout: 30000 },
      );
      socketRef.current?.emit("code:broadcast-output", {
        roomId,
        result: { ...res.data, code },
      });
    } catch (err) {
      console.error("[CodeArena] execute error:", err);
      const msg =
        err.response?.data?.message ||
        (err.response
          ? `Server returned HTTP ${err.response.status}`
          : err.message) ||
        "Execution failed. Check server connection.";
      setRunError(msg);
    } finally {
      setIsRunning(false);
    }
  }, [getCurrentCode, language, roomId, socketRef, stdin]);

  const toggleHostSetting = useCallback(
    (patch) => {
      socketRef.current?.emit("code:host-settings", { roomId, ...patch });
    },
    [roomId, socketRef],
  );

  const handleCopyCode = useCallback(() => {
    navigator.clipboard.writeText(getCurrentCode());
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }, [getCurrentCode]);

  const hasOutputBadge = Boolean(output || runError);

  return (
    <section
      className="ca-shell"
      data-mobile-tab={mobileTab}
      aria-label="Collaborative Code Arena"
    >
      {/* Top Toolbar */}
      <header className="ca-toolbar">
        <div className="ca-toolbar-left">
          <span className="ca-badge-live">
            <span className="ca-dot" />
            <span className="ca-title-text">Code</span>
          </span>

          <select
            className="ca-select"
            value={language}
            onChange={handleLanguageChange}
            disabled={!canWrite}
            title={
              !canWrite
                ? "Host has disabled code editing for participants"
                : "Select Language"
            }
            aria-label="Programming Language"
          >
            {LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>

          {interviewMode && (
            <span className="ca-badge-amber ca-desktop-only">Interview</span>
          )}

          {!isOrganizer && !allowGuestWrite && (
            <span className="ca-badge-muted ca-desktop-only">View-Only</span>
          )}
          {!isOrganizer && allowGuestWrite && (
            <span className="ca-badge-live ca-desktop-only">Can Edit</span>
          )}
        </div>

        <div className="ca-toolbar-right">
          {/* Desktop inline controls */}
          <div className="ca-desktop-controls">
            {isOrganizer && (
              <>
                <button
                  type="button"
                  className={`ca-btn-secondary ${allowGuestWrite ? "is-active-green" : ""}`}
                  onClick={() =>
                    toggleHostSetting({ allowGuestWrite: !allowGuestWrite })
                  }
                  title="Allow or block participants from typing in the code editor"
                >
                  {allowGuestWrite ? "Guest Write: ON" : "Guest Write: OFF"}
                </button>

                <button
                  type="button"
                  className={`ca-btn-secondary ${allowGuestRun ? "is-active-green" : ""}`}
                  onClick={() =>
                    toggleHostSetting({ allowGuestRun: !allowGuestRun })
                  }
                  title="Allow or block participants from running code"
                >
                  {allowGuestRun ? "Guest Run: ON" : "Guest Run: OFF"}
                </button>

                <button
                  type="button"
                  className={`ca-btn-secondary ${interviewMode ? "is-active-amber" : ""}`}
                  onClick={() =>
                    toggleHostSetting({ interviewMode: !interviewMode })
                  }
                  title="Track candidate tab-switch & large-paste signals"
                >
                  {interviewMode ? "Interview: ON" : "Interview: OFF"}
                </button>
              </>
            )}

            <button
              type="button"
              className="ca-btn-secondary"
              onClick={handleCopyCode}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>

          {/* Mobile compact Options toggle (keeps toolbar 1 clean row on phones) */}
          <button
            type="button"
            className={`ca-btn-secondary ca-mobile-only ${showMobileOptions ? "is-active-green" : ""}`}
            onClick={() => setShowMobileOptions((v) => !v)}
            aria-expanded={showMobileOptions}
          >
            Options
          </button>

          <button
            type="button"
            className="ca-btn-run"
            onClick={handleRunCode}
            disabled={isRunning || !isSynced || !canRun}
            title={
              !canRun
                ? "Host has not enabled code execution for participants"
                : "Compile & Run Code"
            }
          >
            {isRunning ? "Running..." : canRun ? "▶ Run" : "Locked"}
          </button>

          <button
            type="button"
            className="ca-btn-close"
            onClick={onClose}
            aria-label="Close Code Editor"
            title={
              isOrganizer
                ? "Close Code Editor for everyone"
                : "Hide Code Editor on your screen"
            }
          >
            ✕
          </button>
        </div>
      </header>

      {/* Collapsible Mobile Options Strip */}
      {showMobileOptions && (
        <div className="ca-mobile-options-bar">
          {!isOrganizer && allowGuestWrite && (
            <button
              type="button"
              className={`ca-btn-secondary ${mobileEditUnlocked ? "is-active-green" : ""}`}
              onClick={() => setMobileEditUnlocked((v) => !v)}
            >
              {mobileEditUnlocked ? "Editing: ON" : "Unlock Edit"}
            </button>
          )}

          {!isOrganizer && !allowGuestWrite && (
            <span className="ca-badge-muted">View-Only (Host Controlled)</span>
          )}

          {isOrganizer && (
            <>
              <button
                type="button"
                className={`ca-btn-secondary ${allowGuestWrite ? "is-active-green" : ""}`}
                onClick={() =>
                  toggleHostSetting({ allowGuestWrite: !allowGuestWrite })
                }
              >
                {allowGuestWrite ? "Guest Write: ON" : "Guest Write: OFF"}
              </button>

              <button
                type="button"
                className={`ca-btn-secondary ${allowGuestRun ? "is-active-green" : ""}`}
                onClick={() =>
                  toggleHostSetting({ allowGuestRun: !allowGuestRun })
                }
              >
                {allowGuestRun ? "Guest Run: ON" : "Guest Run: OFF"}
              </button>

              <button
                type="button"
                className={`ca-btn-secondary ${interviewMode ? "is-active-amber" : ""}`}
                onClick={() =>
                  toggleHostSetting({ interviewMode: !interviewMode })
                }
              >
                {interviewMode ? "Interview: ON" : "Interview: OFF"}
              </button>
            </>
          )}

          <button
            type="button"
            className="ca-btn-secondary"
            onClick={handleCopyCode}
          >
            {copied ? "Copied!" : "Copy Code"}
          </button>
        </div>
      )}

      {/* Mobile Full-Height Switcher: Code | Output */}
      <div className="ca-mobile-tabs" role="tablist" aria-label="Editor View">
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "code"}
          className={`ca-mobile-tab ${mobileTab === "code" ? "active" : ""}`}
          onClick={() => setMobileTab("code")}
        >
          Code
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "output"}
          className={`ca-mobile-tab ${mobileTab === "output" ? "active" : ""}`}
          onClick={() => setMobileTab("output")}
        >
          Output & Input
          {hasOutputBadge && (
            <span
              className={`ca-mobile-dot ${
                runError || (output && output.exitCode !== 0) ? "err" : "ok"
              }`}
            />
          )}
        </button>
      </div>

      {/* Main Workspace: Editor + Console */}
      <div className="ca-workspace">
        <div className="ca-editor-wrap">
          <Editor
            height="100%"
            language={language}
            theme="nexus-obsidian"
            beforeMount={defineNexusObsidianTheme}
            onMount={bindEditor}
            options={{
              readOnly: !canWrite,
              fontSize: isMobileViewport ? 13 : 14,
              fontFamily: "'JetBrains Mono', 'Fira Code', Consolas, monospace",
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              automaticLayout: true,
              padding: { top: 12, bottom: 12 },
              smoothScrolling: true,
              wordWrap: "on",
              lineNumbersMinChars: isMobileViewport ? 3 : 4,
              folding: !isMobileViewport,
            }}
          />
        </div>

        <div className="ca-console">
          <div className="ca-console-tabs">
            <button
              type="button"
              className={`ca-tab ${consoleTab === "output" ? "active" : ""}`}
              onClick={() => setConsoleTab("output")}
            >
              Output
              {output && (
                <span
                  className={`ca-exit-pill ${output.exitCode === 0 ? "ok" : "err"}`}
                >
                  {output.exitCode === 0
                    ? `✓ ${output.durationMs}ms`
                    : `Exit ${output.exitCode}`}
                </span>
              )}
            </button>

            <button
              type="button"
              className={`ca-tab ${consoleTab === "stdin" ? "active" : ""}`}
              onClick={() => setConsoleTab("stdin")}
            >
              Input (stdin)
            </button>

            {isOrganizer && (
              <button
                type="button"
                className={`ca-tab ${consoleTab === "signals" ? "active" : ""}`}
                onClick={() => setConsoleTab("signals")}
              >
                Signals
                {integrityEvents.length > 0 && (
                  <span className="ca-signal-count">
                    {integrityEvents.length}
                  </span>
                )}
              </button>
            )}
          </div>

          <div className="ca-console-body">
            {consoleTab === "output" && (
              <div className="ca-output-scroll">
                {isRunning && (
                  <p className="ca-empty-hint">Compiling and running code...</p>
                )}
                {!isRunning && runError && (
                  <pre className="ca-stderr">{runError}</pre>
                )}
                {!isRunning && !runError && !output && (
                  <p className="ca-empty-hint">
                    Click <strong>▶ Run</strong> to execute code in the shared
                    sandbox.
                  </p>
                )}
                {!isRunning && output && (
                  <>
                    <div className="ca-output-meta">
                      Ran by <strong>{output.executedBy}</strong> ·{" "}
                      {output.language} · {output.durationMs}ms
                    </div>
                    {output.stdout && (
                      <pre className="ca-stdout">{output.stdout}</pre>
                    )}
                    {output.stderr && (
                      <pre className="ca-stderr">{output.stderr}</pre>
                    )}
                    {!output.stdout && !output.stderr && (
                      <p className="ca-empty-hint">
                        Program exited with no output.
                      </p>
                    )}
                  </>
                )}
              </div>
            )}

            {consoleTab === "stdin" && (
              <textarea
                className="ca-stdin-box"
                value={stdin}
                onChange={(e) => setStdin(e.target.value)}
                placeholder="Enter custom program input (stdin) here before clicking Run..."
              />
            )}

            {consoleTab === "signals" && isOrganizer && (
              <div className="ca-signals-list">
                {integrityEvents.length === 0 ? (
                  <p className="ca-empty-hint">
                    No tab-switch or large-paste signals recorded. Enable
                    Interview Mode to monitor.
                  </p>
                ) : (
                  integrityEvents.map((ev, idx) => (
                    <div key={idx} className="ca-signal-row">
                      <span className="ca-signal-tag">
                        {ev.type.replace("_", " ")}
                      </span>
                      <span className="ca-signal-user">{ev.username}</span>
                      <span className="ca-signal-detail">{ev.detail}</span>
                      <span className="ca-signal-time">
                        {new Date(ev.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
});

export default CodeArena;
