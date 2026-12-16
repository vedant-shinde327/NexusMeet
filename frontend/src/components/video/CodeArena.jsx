// frontend/src/components/video/CodeArena.jsx
import { memo, useState, useCallback } from "react";
import Editor from "@monaco-editor/react";
import axios from "axios";
import server from "../../environment";
import { useCollaborativeCode } from "../../hooks/useCollaborativeCode";
import "./CodeArena.css";

const LANGUAGES = [
  { id: "javascript", label: "JavaScript (Node)" },
  { id: "python", label: "Python 3" },
  { id: "cpp", label: "C++ (GCC)" },
  { id: "java", label: "Java" },
  { id: "c", label: "C (GCC)" },
];

function defineNexusObsidianTheme(monaco) {
  monaco.editor.defineTheme("nexus-obsidian", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "64748b", fontStyle: "italic" },
      { token: "keyword", foreground: "10b981", fontStyle: "bold" },
      { token: "string", foreground: "fbbf24" },
      { token: "number", foreground: "38bdf8" },
    ],
    colors: {
      "editor.background": "#090b0f",
      "editor.foreground": "#f1f5f9",
      "editorLineNumber.foreground": "#475569",
      "editorLineNumber.activeForeground": "#10b981",
      "editor.lineHighlightBackground": "#11151c",
      "editor.selectionBackground": "#10b98133",
      "editorCursor.foreground": "#10b981",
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

  const isMobileViewport =
    typeof window !== "undefined" && window.innerWidth <= 820;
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
    setIsRunning(true);
    setRunError("");
    setConsoleTab("output");

    try {
      const res = await axios.post(`${server}/api/code/execute`, {
        token: localStorage.getItem("token"),
        roomId,
        // socketId: socketRef.getItem("token"),
        language,
        code,
        stdin,
      });
      // Broadcast result so every participant sees the same execution output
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
  }, [getCurrentCode]);

  return (
    <section className="ca-shell" aria-label="Collaborative Code Arena">
      {/* Top Studio Toolbar */}
      {/* Inside <header className="ca-toolbar"> */}
      <header className="ca-toolbar">
        <div className="ca-toolbar-left">
          <span className="ca-badge-live">
            <span className="ca-dot" />
            Code Arena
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
            <span className="ca-badge-amber">Interview Mode Active</span>
          )}

          {!isOrganizer && !allowGuestWrite && (
            <span className="ca-badge-muted">View-Only (Host Controlled)</span>
          )}
          {!isOrganizer && allowGuestWrite && (
            <span className="ca-badge-live">Edit Access Granted</span>
          )}
        </div>

        <div className="ca-toolbar-right">
          {isMobileViewport && allowGuestWrite && (
            <button
              type="button"
              className="ca-btn-secondary"
              onClick={() => setMobileEditUnlocked((v) => !v)}
            >
              {mobileEditUnlocked ? "Lock View" : "Unlock Edit"}
            </button>
          )}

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
            Copy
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
            {isRunning ? "Running..." : canRun ? "▶ Run Code" : "Run Locked"}
          </button>

          <button
            type="button"
            className="ca-btn-close"
            onClick={onClose}
            title={
              isOrganizer
                ? "Close Code Arena for everyone"
                : "Hide Code Arena on your screen"
            }
          >
            ✕
          </button>
        </div>
      </header>

      {/* Monaco Collaborative Editor */}
      <div className="ca-editor-wrap">
        <Editor
          height="100%"
          language={language}
          theme="nexus-obsidian"
          beforeMount={defineNexusObsidianTheme}
          onMount={bindEditor}
          options={{
            readOnly: !canWrite,
            fontSize: 14,
            fontFamily: "'JetBrains Mono', 'Fira Code', Consolas, monospace",
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            padding: { top: 12, bottom: 12 },
            smoothScrolling: true,
            wordWrap: "on",
          }}
        />
      </div>

      {/* Bottom Shared Console + Host Integrity Feed */}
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
              Interview Signals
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
              {runError && <pre className="ca-stderr">{runError}</pre>}
              {!runError && !output && (
                <p className="ca-empty-hint">
                  Click <strong>▶ Run Code</strong> to compile and execute in
                  the shared sandbox.
                </p>
              )}
              {output && (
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
              placeholder="Enter custom program input (stdin) here before clicking Run Code..."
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
    </section>
  );
});

export default CodeArena;
