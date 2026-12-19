// frontend/src/pages/MeetingVault.jsx
import { useEffect, useState, useMemo, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import api from "../utils/app.js";
import { clearAuthSession } from "../utils/withAuth";
import "./MeetingVault.css";

const EXT_MAP = {
  javascript: "js",
  python: "py",
  cpp: "cpp",
  java: "java",
  c: "c",
};

function formatDuration(totalSec = 0) {
  const sec = Math.max(0, Math.round(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function downloadBlob(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function safeCsvCell(val) {
  let str = String(val ?? "");
  // Prevent Excel formula injection
  if (/^[=+\-@]/.test(str)) str = `'${str}`;
  return `"${str.replace(/"/g, '""')}"`;
}

function getSafeHref(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.href;
    }
  } catch {
    // Reject malformed or non-HTTP(S) URLs
  }
  return null;
}

export default function MeetingVault() {
  const { roomId } = useParams();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState(null);
  const [activeTab, setActiveTab] = useState("overview");

  // Host notes state
  const [meetingNotes, setMeetingNotes] = useState("");
  const [hostPrivateNotes, setHostPrivateNotes] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesStatus, setNotesStatus] = useState("");

  // Search filter for chat log
  const [chatQuery, setChatQuery] = useState("");
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) {
      sessionStorage.setItem("postLoginRedirect", `/vault/${roomId}`);
      navigate("/auth", { replace: true });
      return;
    }

    let cancelled = false;
    async function loadVault() {
      setLoading(true);
      setError("");
      try {
        const res = await api.get(`/api/vault/${encodeURIComponent(roomId)}`);
        if (cancelled) return;
        setData(res.data);
        setMeetingNotes(res.data.vault?.meetingNotes || "");
        setHostPrivateNotes(res.data.vault?.hostPrivateNotes || "");
      } catch (err) {
        if (cancelled) return;
        const status = err.response?.status;
        if (status === 401) {
          clearAuthSession();
          sessionStorage.setItem("postLoginRedirect", `/vault/${roomId}`);
          navigate("/auth", { replace: true });
          return;
        }
        setError(
          err.response?.data?.message || "Unable to load Post-Meeting Vault.",
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadVault();
    return () => {
      cancelled = true;
    };
  }, [roomId, navigate]);

  const vault = data?.vault || {};
  const isOrganizer = Boolean(data?.isOrganizer);

  const codeLines = useMemo(() => {
    return (vault.finalCode || "").split("\n");
  }, [vault.finalCode]);

  const filteredChat = useMemo(() => {
    const list = vault.chatSnapshot || [];
    const q = chatQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (m) =>
        m.sender?.toLowerCase().includes(q) ||
        m.message?.toLowerCase().includes(q),
    );
  }, [vault.chatSnapshot, chatQuery]);

  const handleSaveNotes = useCallback(async () => {
    if (!localStorage.getItem("token") || !isOrganizer) return;
    setSavingNotes(true);
    setNotesStatus("");
    try {
      await api.patch(`/api/vault/${encodeURIComponent(roomId)}/notes`, {
        meetingNotes,
        hostPrivateNotes,
      });
      setNotesStatus("Saved to Vault");
      setTimeout(() => setNotesStatus(""), 2500);
    } catch (err) {
      if (err.response?.status === 401) {
        clearAuthSession();
        navigate("/auth", { replace: true });
        return;
      }
      setNotesStatus(err.response?.data?.message || "Save failed");
    } finally {
      setSavingNotes(false);
    }
  }, [roomId, isOrganizer, meetingNotes, hostPrivateNotes, navigate]);

  const handleCopyCode = useCallback(() => {
    if (!vault.finalCode) return;
    navigator.clipboard.writeText(vault.finalCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  }, [vault.finalCode]);

  const handleDownloadCode = useCallback(() => {
    const ext = EXT_MAP[vault.codeLanguage] || "txt";
    downloadBlob(
      vault.finalCode || "",
      `nexusmeet-${roomId}.${ext}`,
      "text/plain;charset=utf-8",
    );
  }, [vault.finalCode, vault.codeLanguage, roomId]);

  const handleDownloadSingleRun = useCallback(
    (run, runNumber) => {
      const ext = EXT_MAP[run.language] || "txt";
      downloadBlob(
        run.code || "",
        `nexusmeet-${roomId}-run-${runNumber}.${ext}`,
        "text/plain;charset=utf-8",
      );
    },
    [roomId],
  );

  const handleDownloadAllRuns = useCallback(() => {
    const runs = vault.executionHistory || [];
    const sections = [];

    runs.forEach((run, i) => {
      const num = i + 1;
      const ranTime = run.ranAt ? new Date(run.ranAt).toLocaleString() : "N/A";
      sections.push(
        `============================================================`,
        `RUN #${num} | Language: ${run.language} | By: ${run.executedBy} | Exit: ${run.exitCode} | Time: ${ranTime}`,
        `============================================================`,
        run.code || "// (No source code captured for this run)",
        "",
        `--- STDOUT ---`,
        run.stdout || "(empty)",
        ...(run.stderr ? [`--- STDERR ---`, run.stderr] : []),
        "",
      );
    });

    sections.push(
      `============================================================`,
      `FINAL EDITOR SNAPSHOT (${vault.codeLanguage || "text"})`,
      `============================================================`,
      vault.finalCode || "",
    );

    downloadBlob(
      sections.join("\n"),
      `nexusmeet-${roomId}-all-runs.txt`,
      "text/plain;charset=utf-8",
    );
  }, [vault.executionHistory, vault.codeLanguage, vault.finalCode, roomId]);

  const handleExportAttendanceCsv = useCallback(() => {
    const headers = [
      "Display Name",
      "Username",
      "Role",
      "First Joined",
      "Last Left",
      "Duration (min)",
      "Attendance %",
      "Status",
    ];
    const rows = (vault.attendance || []).map((a) => [
      a.displayName || a.username || "Participant",
      a.username || "",
      a.role || "Participant",
      a.firstJoinedAt ? new Date(a.firstJoinedAt).toLocaleString() : "",
      a.lastLeftAt ? new Date(a.lastLeftAt).toLocaleString() : "",
      ((Number(a.durationSec) || 0) / 60).toFixed(2),
      `${a.attendancePercent ?? 0}%`,
      a.status || "Partial",
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map(safeCsvCell).join(","))
      .join("\n");
    downloadBlob(
      csv,
      `nexusmeet-attendance-${roomId}.csv`,
      "text/csv;charset=utf-8",
    );
  }, [vault.attendance, roomId]);

  const handleExportMarkdown = useCallback(() => {
    const lines = [
      `# NexusMeet Post-Meeting Vault: ${data?.title || roomId}`,
      `- **Meeting Code:** \`${roomId}\``,
      `- **Date:** ${vault.startedAt ? new Date(vault.startedAt).toLocaleString() : "N/A"}`,
      `- **Duration:** ${formatDuration(vault.durationSec)}`,
      `- **Attendees:** ${(vault.attendance || []).length}`,
      "",
      "## Shared Meeting Takeaways",
      meetingNotes.trim() || "_No takeaways recorded._",
      "",
    ];

    if (vault.codeUsed) {
      lines.push(`## Final Code (${vault.codeLanguage})`);
      lines.push("```" + vault.codeLanguage);
      lines.push(vault.finalCode || "");
      lines.push("```", "");
    }

    if ((vault.sharedLinks || []).length > 0) {
      lines.push("## Shared Links");
      vault.sharedLinks.forEach((l) => {
        lines.push(`- ${l.url} *(shared by ${l.sharedBy})*`);
      });
      lines.push("");
    }

    if ((vault.attendance || []).length > 0) {
      lines.push("## Attendance Summary");
      lines.push("| Participant | Role | Duration | Attendance | Status |");
      lines.push("| :--- | :--- | :--- | :--- | :--- |");
      vault.attendance.forEach((a) => {
        lines.push(
          `| ${a.displayName} | ${a.role} | ${formatDuration(a.durationSec)} | ${a.attendancePercent}% | ${a.status} |`,
        );
      });
      lines.push("");
    }

    if (isOrganizer && (vault.integrityEvents || []).length > 0) {
      lines.push("## Interview Integrity Signals (Host Copy)");
      vault.integrityEvents.forEach((ev) => {
        lines.push(
          `- **${ev.type}** · ${ev.username} — ${ev.detail} (${new Date(ev.timestamp).toLocaleTimeString()})`,
        );
      });
      lines.push("");
    }

    if ((vault.executionHistory || []).length > 0) {
      lines.push("## Executed Programs");
      vault.executionHistory.forEach((run, i) => {
        lines.push(
          `### Run #${i + 1} (${run.language} · ${run.executedBy} · Exit ${run.exitCode})`,
        );
        if (run.code) {
          lines.push("```" + run.language, run.code, "```");
        }
        if (run.stdout) lines.push("**Output:**", "```text", run.stdout, "```");
        if (run.stderr) lines.push("**Error:**", "```text", run.stderr, "```");
        lines.push("");
      });
    }

    downloadBlob(
      lines.join("\n"),
      `nexusmeet-vault-${roomId}.md`,
      "text/markdown;charset=utf-8",
    );
  }, [data, vault, roomId, meetingNotes, isOrganizer]);

  if (loading) {
    return (
      <main className="mv-page">
        <div className="mv-state-card">Loading Post-Meeting Vault...</div>
      </main>
    );
  }

  if (error) {
    return (
      <main className="mv-page">
        <div className="mv-state-card mv-error">
          <h2>Vault Unavailable</h2>
          <p>{error}</p>
          <button
            type="button"
            className="mv-btn-primary"
            onClick={() => navigate("/history")}
          >
            Back to Meeting History
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="mv-page">
      {/* Top Header */}
      <header className="mv-header">
        <div className="mv-header-left">
          <button
            type="button"
            className="mv-btn-ghost"
            onClick={() => navigate("/history")}
          >
            ← History
          </button>
          <div>
            <div className="mv-title-row">
              <h1>{data.title}</h1>
              <span className="mv-badge-archived">Read-Only Vault</span>
              {isOrganizer && (
                <span className="mv-badge-host">Organizer View</span>
              )}
            </div>
            <p className="mv-meta">
              Code: <strong>{data.meetingCode}</strong> ·{" "}
              {vault.startedAt
                ? new Date(vault.startedAt).toLocaleString()
                : "Date unavailable"}{" "}
              · Duration: <strong>{formatDuration(vault.durationSec)}</strong>
            </p>
          </div>
        </div>

        <div className="mv-header-actions">
          <button
            type="button"
            className="mv-btn-secondary"
            onClick={handleExportMarkdown}
          >
            Export Report (.md)
          </button>
          {(vault.attendance || []).length > 0 && (
            <button
              type="button"
              className="mv-btn-primary"
              onClick={handleExportAttendanceCsv}
            >
              Export Attendance (.csv)
            </button>
          )}
        </div>
      </header>

      {/* KPI Strip */}
      <section className="mv-kpi-grid">
        <div className="mv-kpi-card">
          <span className="mv-kpi-label">Attendees</span>
          <strong className="mv-kpi-value">
            {(vault.attendance || []).length}
          </strong>
        </div>
        <div className="mv-kpi-card">
          <span className="mv-kpi-label">Code Runs</span>
          <strong className="mv-kpi-value">
            {(vault.executionHistory || []).length}
          </strong>
        </div>
        <div className="mv-kpi-card">
          <span className="mv-kpi-label">Shared Links</span>
          <strong className="mv-kpi-value">
            {(vault.sharedLinks || []).length}
          </strong>
        </div>
        <div className="mv-kpi-card">
          <span className="mv-kpi-label">Chat Messages</span>
          <strong className="mv-kpi-value">
            {(vault.chatSnapshot || []).length}
          </strong>
        </div>
      </section>

      {/* Navigation Tabs */}
      <nav className="mv-tabs" aria-label="Vault Sections">
        <button
          type="button"
          className={`mv-tab ${activeTab === "overview" ? "active" : ""}`}
          onClick={() => setActiveTab("overview")}
        >
          Overview & Notes
        </button>
        <button
          type="button"
          className={`mv-tab ${activeTab === "code" ? "active" : ""}`}
          onClick={() => setActiveTab("code")}
        >
          Code & Runs ({(vault.executionHistory || []).length})
        </button>
        <button
          type="button"
          className={`mv-tab ${activeTab === "links" ? "active" : ""}`}
          onClick={() => setActiveTab("links")}
        >
          Shared Links ({(vault.sharedLinks || []).length})
        </button>
        <button
          type="button"
          className={`mv-tab ${activeTab === "chat" ? "active" : ""}`}
          onClick={() => setActiveTab("chat")}
        >
          Chat Log ({(vault.chatSnapshot || []).length})
        </button>
        <button
          type="button"
          className={`mv-tab ${activeTab === "attendance" ? "active" : ""}`}
          onClick={() => setActiveTab("attendance")}
        >
          Attendance ({(vault.attendance || []).length})
        </button>
        {isOrganizer && (
          <button
            type="button"
            className={`mv-tab mv-tab-amber ${activeTab === "interview" ? "active" : ""}`}
            onClick={() => setActiveTab("interview")}
          >
            Interview Report ({(vault.integrityEvents || []).length})
          </button>
        )}
      </nav>

      {/* Tab Content Panel */}
      <section className="mv-panel">
        {activeTab === "overview" && (
          <div className="mv-notes-layout">
            <div className="mv-card">
              <div className="mv-card-head">
                <h3>Shared Meeting Takeaways</h3>
                <span className="mv-subtext">
                  Visible to all verified session attendees
                </span>
              </div>
              {isOrganizer ? (
                <textarea
                  className="mv-textarea"
                  rows={8}
                  value={meetingNotes}
                  onChange={(e) => setMeetingNotes(e.target.value)}
                  placeholder="Write key decisions, homework, or follow-up action items..."
                />
              ) : (
                <pre className="mv-notes-readonly">
                  {meetingNotes.trim() ||
                    "The Organizer has not added shared takeaways for this session yet."}
                </pre>
              )}
            </div>

            {isOrganizer && (
              <div className="mv-card mv-card-amber">
                <div className="mv-card-head">
                  <h3>Private Interviewer / Host Notes</h3>
                  <span className="mv-badge-private">
                    Host Only · Never Sent to Guests
                  </span>
                </div>
                <textarea
                  className="mv-textarea"
                  rows={6}
                  value={hostPrivateNotes}
                  onChange={(e) => setHostPrivateNotes(e.target.value)}
                  placeholder="Record candidate scorecard, strengths, or private follow-up remarks..."
                />
              </div>
            )}

            {isOrganizer && (
              <div className="mv-notes-footer">
                <button
                  type="button"
                  className="mv-btn-primary"
                  onClick={handleSaveNotes}
                  disabled={savingNotes}
                >
                  {savingNotes ? "Saving..." : "Save Vault Notes"}
                </button>
                {notesStatus && (
                  <span className="mv-save-status">{notesStatus}</span>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === "code" && (
          <div className="mv-code-section">
            {!vault.codeUsed ? (
              <p className="mv-empty">
                Collaborative Code Arena was not used in this meeting.
              </p>
            ) : (
              <>
                <div className="mv-code-toolbar">
                  <span className="mv-lang-pill">
                    {vault.codeLanguage?.toUpperCase()}
                  </span>
                  <div className="mv-code-actions">
                    <button
                      type="button"
                      className="mv-btn-secondary"
                      onClick={handleCopyCode}
                    >
                      {copiedCode ? "Copied!" : "Copy Code"}
                    </button>
                    <button
                      type="button"
                      className="mv-btn-secondary"
                      onClick={handleDownloadCode}
                    >
                      Download File
                    </button>

                    {(vault.executionHistory || []).length > 0 && (
                      <button
                        type="button"
                        className="mv-btn-primary"
                        onClick={handleDownloadAllRuns}
                      >
                        Download All Runs ({vault.executionHistory.length})
                      </button>
                    )}
                  </div>
                </div>

                <div className="mv-code-viewer">
                  {codeLines.map((line, idx) => (
                    <div key={idx} className="mv-code-line">
                      <span className="mv-line-no">{idx + 1}</span>
                      <span className="mv-line-text">{line || " "}</span>
                    </div>
                  ))}
                </div>

                <h3 className="mv-section-title">Execution History</h3>
                {(vault.executionHistory || []).length === 0 ? (
                  <p className="mv-empty">
                    Code was edited, but no sandbox runs were executed.
                  </p>
                ) : (
                  <div className="mv-runs-list">
                    {[...vault.executionHistory]
                      .reverse()
                      .map((run, idx, arr) => {
                        const runNumber = arr.length - idx;
                        return (
                          <div key={idx} className="mv-run-card">
                            <div className="mv-run-meta">
                              <span className="mv-run-badge">
                                Run #{runNumber}
                              </span>
                              <strong>{run.executedBy}</strong> · {run.language}{" "}
                              ·{" "}
                              {run.ranAt
                                ? new Date(run.ranAt).toLocaleTimeString()
                                : ""}
                              <div className="mv-run-actions">
                                {run.code && (
                                  <>
                                    <button
                                      type="button"
                                      className="mv-btn-mini"
                                      onClick={() =>
                                        navigator.clipboard.writeText(run.code)
                                      }
                                    >
                                      Copy
                                    </button>
                                    <button
                                      type="button"
                                      className="mv-btn-mini"
                                      onClick={() =>
                                        handleDownloadSingleRun(run, runNumber)
                                      }
                                    >
                                      Download .{EXT_MAP[run.language] || "txt"}
                                    </button>
                                  </>
                                )}
                                <span
                                  className={`mv-exit-pill ${run.exitCode === 0 ? "ok" : "err"}`}
                                >
                                  Exit {run.exitCode}
                                </span>
                              </div>
                            </div>

                            {run.code && (
                              <pre className="mv-run-code">{run.code}</pre>
                            )}
                            {run.stdout && (
                              <pre className="mv-stdout">{run.stdout}</pre>
                            )}
                            {run.stderr && (
                              <pre className="mv-stderr">{run.stderr}</pre>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {activeTab === "links" && (
          <div>
            {(vault.sharedLinks || []).length === 0 ? (
              <p className="mv-empty">
                No URLs were shared in chat during this session.
              </p>
            ) : (
              <div className="mv-links-list">
                {vault.sharedLinks.map((item, idx) => {
                  const safeHref = getSafeHref(item.url);
                  return (
                    <div key={idx} className="mv-link-row">
                      {safeHref ? (
                        <a
                          href={safeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mv-link-url"
                        >
                          {item.url}
                        </a>
                      ) : (
                        <span className="mv-link-url">{item.url}</span>
                      )}
                      <span className="mv-link-meta">
                        Shared by <strong>{item.sharedBy}</strong> ·{" "}
                        {item.sharedAt
                          ? new Date(item.sharedAt).toLocaleTimeString()
                          : ""}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === "chat" && (
          <div>
            <input
              type="text"
              className="mv-search"
              value={chatQuery}
              onChange={(e) => setChatQuery(e.target.value)}
              placeholder="Search chat messages by sender or keyword..."
            />
            {filteredChat.length === 0 ? (
              <p className="mv-empty">No chat messages match your filter.</p>
            ) : (
              <div className="mv-chat-list">
                {filteredChat.map((m, idx) => (
                  <div key={idx} className="mv-chat-row">
                    <div className="mv-chat-head">
                      <strong>{m.sender}</strong>
                      <span>
                        {m.timestamp
                          ? new Date(m.timestamp).toLocaleTimeString()
                          : ""}
                      </span>
                    </div>
                    <p className="mv-chat-msg">{m.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "attendance" && (
          <div className="mv-table-wrap">
            {(vault.attendance || []).length === 0 ? (
              <p className="mv-empty">
                No attendance intervals were recorded for this session.
              </p>
            ) : (
              <table className="mv-table">
                <thead>
                  <tr>
                    <th>Participant</th>
                    <th>Role</th>
                    <th>Joined</th>
                    <th>Left</th>
                    <th>Duration</th>
                    <th>Presence</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {vault.attendance.map((a, idx) => (
                    <tr key={idx}>
                      <td>
                        <strong>
                          {a.displayName || a.username || "Unknown Participant"}
                        </strong>
                      </td>
                      <td>{a.role}</td>
                      <td>
                        {a.firstJoinedAt
                          ? new Date(a.firstJoinedAt).toLocaleTimeString()
                          : "-"}
                      </td>
                      <td>
                        {a.lastLeftAt
                          ? new Date(a.lastLeftAt).toLocaleTimeString()
                          : "-"}
                      </td>
                      <td>{formatDuration(a.durationSec)}</td>
                      <td>{a.attendancePercent}%</td>
                      <td>
                        <span
                          className={`mv-status-pill ${a.status === "Present" ? "ok" : "warn"}`}
                        >
                          {a.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {activeTab === "interview" && isOrganizer && (
          <div>
            <div className="mv-interview-banner">
              <strong>Host-Only Audit Log:</strong> Integrity signals are
              stripped from participant API responses and serve as review
              context—not automated verdicts.
            </div>
            {(vault.integrityEvents || []).length === 0 ? (
              <p className="mv-empty">
                {vault.interviewModeUsed
                  ? "Interview Mode was active and zero tab-switch or large-paste signals occurred."
                  : "Interview Mode was not enabled during this session."}
              </p>
            ) : (
              <div className="mv-signals-list">
                {vault.integrityEvents.map((ev, idx) => (
                  <div key={idx} className="mv-signal-row">
                    <span className="mv-signal-tag">
                      {ev.type.replace("_", " ")}
                    </span>
                    <strong>{ev.username}</strong>
                    <span className="mv-signal-detail">{ev.detail}</span>
                    <span className="mv-signal-time">
                      {ev.timestamp
                        ? new Date(ev.timestamp).toLocaleTimeString()
                        : ""}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
