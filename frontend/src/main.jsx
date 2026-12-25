import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import * as Sentry from "@sentry/react";
import App from "./App";

const SENTRY_DSN = import.meta.env.VITE_SENTRY_DSN;

if (SENTRY_DSN) {
  Sentry.init({
    dsn: SENTRY_DSN,
    environment: import.meta.env.MODE,
    integrations: [Sentry.browserTracingIntegration()],
    tracesSampleRate: 0.1,
    sendDefaultPii: false,
  });
}

function CrashFallback({ resetError }) {
  return (
    <div
      style={{
        minHeight: "100dvh",
        width: "100%",
        backgroundColor: "#0b0c0e",
        color: "#f3f4f6",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
        fontFamily: "Inter, -apple-system, sans-serif",
      }}
    >
      <div
        style={{
          maxWidth: "420px",
          width: "100%",
          backgroundColor: "#13151a",
          border: "1px solid #262932",
          borderRadius: "12px",
          padding: "28px",
          textAlign: "center",
        }}
      >
        <h2
          style={{ margin: "0 0 10px", fontSize: "1.125rem", fontWeight: 600 }}
        >
          Something went wrong
        </h2>
        <p
          style={{
            margin: "0 0 20px",
            color: "#9ca3af",
            fontSize: "0.875rem",
            lineHeight: 1.5,
          }}
        >
          An unexpected error occurred in NexusMeet. Your active meeting data on
          the server is safe.
        </p>
        <div style={{ display: "flex", gap: "10px", justifyContent: "center" }}>
          <button
            type="button"
            onClick={() => {
              resetError();
              window.location.reload();
            }}
            style={{
              backgroundColor: "#f3f4f6",
              color: "#0b0c0e",
              border: "none",
              borderRadius: "8px",
              padding: "9px 16px",
              fontSize: "0.875rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Reload App
          </button>
          <button
            type="button"
            onClick={() => {
              window.location.href = "/home";
            }}
            style={{
              backgroundColor: "transparent",
              color: "#d1d5db",
              border: "1px solid #323642",
              borderRadius: "8px",
              padding: "9px 16px",
              fontSize: "0.875rem",
              cursor: "pointer",
            }}
          >
            Go Home
          </button>
        </div>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <Sentry.ErrorBoundary fallback={CrashFallback}>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </Sentry.ErrorBoundary>,
);
