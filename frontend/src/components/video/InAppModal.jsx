import { memo } from "react";

const InAppModal = memo(function InAppModal({
  title,
  message,
  confirmLabel = "Return to Dashboard",
  onConfirm,
}) {
  if (!message) return null;

  return (
    <div className="vm-modal-overlay" role="dialog" aria-modal="true">
      <div className="vm-modal-card">
        <h3>{title || "Meeting Notice"}</h3>
        <p>{message}</p>
        <button
          type="button"
          className="vm-lobby-join-btn"
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
});

export default InAppModal;
