import { Link } from "react-router-dom";

const LAST_UPDATED = "December 25, 2026";
const CONTACT_EMAIL = "vedantbaban.shinde@gmail.com";

const styles = {
  page: {
    minHeight: "100dvh",
    backgroundColor: "#0b0c0e",
    color: "#e5e7eb",
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, sans-serif",
    padding: "40px 20px 72px",
    lineHeight: 1.65,
  },
  container: {
    maxWidth: "740px",
    margin: "0 auto",
  },
  topBar: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: "32px",
    flexWrap: "wrap",
    gap: "12px",
  },
  backLink: {
    color: "#9ca3af",
    textDecoration: "none",
    fontSize: "0.875rem",
  },
  tabs: {
    display: "flex",
    gap: "8px",
  },
  tab: (active) => ({
    padding: "6px 14px",
    borderRadius: "8px",
    fontSize: "0.85rem",
    fontWeight: 500,
    textDecoration: "none",
    color: active ? "#0b0c0e" : "#9ca3af",
    backgroundColor: active ? "#f3f4f6" : "#15181e",
    border: active ? "1px solid #f3f4f6" : "1px solid #262932",
  }),
  h1: {
    fontSize: "1.75rem",
    fontWeight: 700,
    margin: "0 0 6px",
    color: "#f9fafb",
  },
  meta: {
    fontSize: "0.825rem",
    color: "#6b7280",
    margin: "0 0 28px",
  },
  section: {
    marginBottom: "24px",
    padding: "20px",
    backgroundColor: "#111318",
    border: "1px solid #1f232c",
    borderRadius: "10px",
  },
  h2: {
    fontSize: "1.05rem",
    fontWeight: 600,
    color: "#f3f4f6",
    margin: "0 0 10px",
  },
  p: {
    margin: "0 0 10px",
    fontSize: "0.9rem",
    color: "#d1d5db",
  },
  ul: {
    margin: "0",
    paddingLeft: "20px",
    fontSize: "0.9rem",
    color: "#d1d5db",
  },
  li: {
    marginBottom: "6px",
  },
};

export default function Legal({ tab = "privacy" }) {
  const isPrivacy = tab === "privacy";

  return (
    <div style={styles.page}>
      <div style={styles.container}>
        <div style={styles.topBar}>
          <Link to="/" style={styles.backLink}>
            ← Back to NexusMeet
          </Link>
          <div style={styles.tabs}>
            <Link to="/privacy" style={styles.tab(isPrivacy)}>
              Privacy &amp; Data Retention
            </Link>
            <Link to="/terms" style={styles.tab(!isPrivacy)}>
              Terms of Service
            </Link>
          </div>
        </div>

        {isPrivacy ? (
          <>
            <h1 style={styles.h1}>Privacy Policy &amp; Data Retention</h1>
            <p style={styles.meta}>Last updated: {LAST_UPDATED}</p>

            <div style={styles.section}>
              <h2 style={styles.h2}>1. What Data NexusMeet Collects</h2>
              <ul style={styles.ul}>
                <li style={styles.li}>
                  <strong>Account data:</strong> Display name, username, hashed
                  password (or Google OAuth identifier), and authentication
                  session tokens.
                </li>
                <li style={styles.li}>
                  <strong>Live media:</strong> Audio, video, and screen-share
                  streams are routed in real time through LiveKit SFU servers
                  and are <strong>not recorded</strong> by NexusMeet.
                </li>
                <li style={styles.li}>
                  <strong>Post-Meeting Vault artifacts:</strong> When a meeting
                  ends, NexusMeet saves in-call chat messages, shared URLs,
                  participant attendance timestamps/durations, final Code Arena
                  source code, code execution outputs, and organizer takeaways.
                </li>
              </ul>
            </div>

            <div style={styles.section}>
              <h2 style={styles.h2}>2. Automatic 48-Hour Vault Deletion</h2>
              <p style={styles.p}>
                All Post-Meeting Vault records are stored temporarily for{" "}
                <strong>48 hours</strong> after a meeting ends so participants
                can export code, attendance logs, and summaries. After 48 hours,
                Vault data expires automatically and is permanently removed from
                the database.
              </p>
              <p style={{ ...styles.p, marginBottom: 0 }}>
                Only authenticated participants who joined a meeting can access
                its Vault. Organizers may also delete their meeting history
                records earlier from the History page.
              </p>
            </div>

            <div style={styles.section}>
              <h2 style={styles.h2}>3. Interview Mode Signals Disclosure</h2>
              <p style={{ ...styles.p, marginBottom: 0 }}>
                When a meeting organizer enables <strong>Interview Mode</strong>{" "}
                inside Code Arena, NexusMeet detects and shares specific
                candidate browser activity signals exclusively with the
                organizer: switching away from the NexusMeet tab, losing browser
                window focus for more than 2.5 seconds, and pasting more than 80
                characters into the code editor. No screen recording, webcam
                snapshots, or keystroke logging outside the Code Arena editor
                occur.
              </p>
            </div>

            <div style={styles.section}>
              <h2 style={styles.h2}>4. Third-Party Infrastructure</h2>
              <ul style={styles.ul}>
                <li style={styles.li}>
                  <strong>LiveKit Cloud:</strong> Real-time WebRTC audio/video
                  transport.
                </li>
                <li style={styles.li}>
                  <strong>MongoDB Atlas:</strong> Account storage and 48-hour
                  Post-Meeting Vault persistence.
                </li>
                <li style={styles.li}>
                  <strong>Sandboxed Code Runner:</strong> Executes code snippets
                  you explicitly submit via the Run button.
                </li>
                <li style={styles.li}>
                  <strong>Sentry:</strong> Captures technical crash reports and
                  stack traces (PII collection disabled; session replay
                  disabled).
                </li>
              </ul>
            </div>

            <div style={styles.section}>
              <h2 style={styles.h2}>5. Contact &amp; Deletion Requests</h2>
              <p style={{ ...styles.p, marginBottom: 0 }}>
                To request account deletion or ask privacy questions, contact{" "}
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  style={{ color: "#93c5fd" }}
                >
                  {CONTACT_EMAIL}
                </a>
                .
              </p>
            </div>
          </>
        ) : (
          <>
            <h1 style={styles.h1}>Terms of Service</h1>
            <p style={styles.meta}>Last updated: {LAST_UPDATED}</p>

            <div style={styles.section}>
              <h2 style={styles.h2}>1. Acceptable Use</h2>
              <p style={styles.p}>
                You agree not to abuse NexusMeet infrastructure, including
                attempting to bypass rate limits, disrupt meetings, run
                malicious or resource-exhausting payloads in Code Arena, or
                impersonate other users.
              </p>
              <p style={{ ...styles.p, marginBottom: 0 }}>
                Accounts or IP addresses generating abusive traffic, automated
                spam, or unauthorized access attempts may be rate-limited or
                suspended without prior notice.
              </p>
            </div>

            <div style={styles.section}>
              <h2 style={styles.h2}>2. Organizer Responsibilities</h2>
              <p style={{ ...styles.p, marginBottom: 0 }}>
                Meeting organizers are responsible for managing room access
                (waiting room, participant controls) and informing participants
                when using Interview Mode or saving shared code/chat artifacts.
              </p>
            </div>

            <div style={styles.section}>
              <h2 style={styles.h2}>3. Ephemeral Storage &amp; No Warranty</h2>
              <p style={{ ...styles.p, marginBottom: 0 }}>
                NexusMeet is provided &ldquo;as is&rdquo; without uptime
                guarantees. Post-Meeting Vault data is automatically purged
                after 48 hours; you are responsible for downloading any code,
                attendance CSV, or Markdown summary you want to keep
                permanently.
              </p>
            </div>

            <div style={styles.section}>
              <h2 style={styles.h2}>4. Contact</h2>
              <p style={{ ...styles.p, marginBottom: 0 }}>
                Questions regarding these terms can be sent to{" "}
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  style={{ color: "#93c5fd" }}
                >
                  {CONTACT_EMAIL}
                </a>
                .
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
