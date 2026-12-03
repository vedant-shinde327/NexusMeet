import { memo, useEffect, useRef, useState } from "react";
import SendIcon from "@mui/icons-material/Send";

const ChatDrawer = memo(function ChatDrawer({
  messages,
  permissions,
  isOrganizer,
  socketId,
  sortedParticipants,
  chatTarget,
  onChangeChatTarget,
  onSendMessage,
}) {
  const [message, setMessage] = useState("");
  const messagesEndRef = useRef(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (!trimmed) return;
    onSendMessage(trimmed);
    setMessage("");
  };

  const chatDisabledForGuest = !isOrganizer && permissions.chatMode === "disabled";

  return (
    <div className="vm-chat-wrapper">
      <div className="vm-chat-mode-banner">
        {permissions.chatMode === "everyone" && "Chat is open to everyone"}
        {permissions.chatMode === "host_only" &&
          "Participants can only message the Organizer directly"}
        {permissions.chatMode === "disabled" &&
          "Chat is disabled for participants"}
      </div>

      <div className="vm-chat-messages">
        {messages.length === 0 ? (
          <p className="vm-empty-hint">No messages yet.</p>
        ) : (
          messages.map((item) => {
            const isMine = item.senderSocketId === socketId;
            return (
              <div
                key={item.id}
                className={`vm-chat-bubble ${isMine ? "mine" : ""} ${
                  item.scope === "direct" ? "direct-msg" : ""
                }`}
              >
                <div className="vm-chat-meta">
                  <span className="vm-chat-sender">
                    {item.sender}
                    {item.isOrganizer && (
                      <span className="vm-chat-org-tag">Organizer</span>
                    )}
                  </span>
                  {item.scope === "direct" && (
                    <span className="vm-direct-pill">
                      Direct to {item.toName || "Organizer"}
                    </span>
                  )}
                  {item.timestamp && (
                    <span className="vm-chat-time">{item.timestamp}</span>
                  )}
                </div>
                <p className="vm-chat-text">{item.data}</p>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      <form className="vm-chat-form" onSubmit={handleSubmit}>
        {permissions.chatMode === "everyone" || isOrganizer ? (
          <div className="vm-chat-recipient-row">
            <span>To:</span>
            <select
              className="vm-recipient-select"
              value={chatTarget}
              onChange={(e) => onChangeChatTarget(e.target.value)}
            >
              <option value="everyone">Everyone in Meeting</option>
              {sortedParticipants
                .filter((p) => p.socketId !== socketId)
                .map((p) => (
                  <option key={p.socketId} value={p.socketId}>
                    {p.name} {p.isOrganizer ? "(Organizer - Direct)" : "(Direct)"}
                  </option>
                ))}
            </select>
          </div>
        ) : (
          permissions.chatMode === "host_only" && (
            <div className="vm-chat-recipient-row">
              <span>To:</span>
              <span className="vm-direct-pill">Organizer Only (Direct)</span>
            </div>
          )
        )}

        <div className="vm-chat-input-row">
          <input
            type="text"
            className="vm-chat-input"
            placeholder={
              chatDisabledForGuest
                ? "Chat disabled by Organizer..."
                : "Type a message..."
            }
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            disabled={chatDisabledForGuest}
          />
          <button
            type="submit"
            className="vm-chat-send-btn"
            disabled={!message.trim() || chatDisabledForGuest}
            aria-label="Send message"
          >
            <SendIcon fontSize="small" />
          </button>
        </div>
      </form>
    </div>
  );
});

export default ChatDrawer;
