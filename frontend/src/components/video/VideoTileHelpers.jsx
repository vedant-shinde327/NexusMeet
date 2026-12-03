export function PinSvgIcon({ filled = false }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M16 3H8v2l2 2v5l-3 3v2h4v5l1 1 1-1v-5h4v-2l-3-3V7l2-2V3z" />
    </svg>
  );
}

export function NetworkQualityBadge({ quality = "good" }) {
  const bars =
    quality === "excellent" ? 3 : quality === "good" ? 2 : quality === "poor" ? 1 : 0;
  const color =
    quality === "excellent" || quality === "good"
      ? "#10b981"
      : quality === "poor"
        ? "#f59e0b"
        : "#ef4444";
  const label =
    quality === "excellent"
      ? "Connection: Excellent"
      : quality === "good"
        ? "Connection: Good"
        : quality === "poor"
          ? "Connection: Poor"
          : "Connection: Unstable";

  return (
    <span
      className="vm-quality-indicator"
      data-testid="network-quality"
      title={label}
      aria-label={label}
    >
      <svg width="14" height="12" viewBox="0 0 14 12" fill="none" aria-hidden="true">
        <rect
          x="1"
          y="7"
          width="3"
          height="4"
          rx="0.8"
          fill={bars >= 1 ? color : "rgba(255,255,255,0.22)"}
        />
        <rect
          x="5.5"
          y="4"
          width="3"
          height="7"
          rx="0.8"
          fill={bars >= 2 ? color : "rgba(255,255,255,0.22)"}
        />
        <rect
          x="10"
          y="1"
          width="3"
          height="10"
          rx="0.8"
          fill={bars >= 3 ? color : "rgba(255,255,255,0.22)"}
        />
      </svg>
    </span>
  );
}
