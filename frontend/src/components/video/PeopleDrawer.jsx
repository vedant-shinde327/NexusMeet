import { memo } from "react";
import ChatIcon from "@mui/icons-material/Chat";
import MicIcon from "@mui/icons-material/Mic";
import MicOffIcon from "@mui/icons-material/MicOff";
import PersonRemoveIcon from "@mui/icons-material/PersonRemove";
import VideocamIcon from "@mui/icons-material/Videocam";
import VideocamOffIcon from "@mui/icons-material/VideocamOff";
import { PinSvgIcon } from "./VideoTileHelpers";
import { getInitials } from "./videoUtils";

const PeopleDrawer = memo(function PeopleDrawer({
  sortedParticipants,
  socketId,
  isOrganizer,
  activePinnedId,
  onTogglePin,
  onModerate,
  onDirectMessage,
}) {
  return (
    <div className="vm-drawer-body">
      {isOrganizer && (
        <div className="vm-bulk-actions">
          <button
            type="button"
            className="vm-bulk-btn"
            onClick={() => onModerate(null, "mute-all")}
          >
            <MicOffIcon fontSize="small" /> Mute All Participants
          </button>
        </div>
      )}

      <div className="vm-participant-list">
        {sortedParticipants.map((p) => {
          const isMe = p.socketId === socketId;
          const targetPinKey = isMe ? "local" : p.socketId;
          const isThisPinned = activePinnedId === targetPinKey;

          return (
            <div key={p.socketId} className="vm-participant-item">
              <div className="vm-participant-avatar">
                {getInitials(p.name)}
              </div>
              <div className="vm-participant-details">
                <span className="vm-p-name">
                  {p.name} {isMe ? "(You)" : ""}
                </span>
                <span
                  className={`vm-p-role ${p.isOrganizer ? "is-org" : ""}`}
                >
                  {p.isOrganizer ? "Organizer" : "Participant"}
                  {p.screen ? " · Presenting" : ""}
                </span>
              </div>

              <div className="vm-participant-actions">
                <button
                  type="button"
                  className={`vm-p-action-btn ${
                    isThisPinned ? "pinned-active" : ""
                  }`}
                  title={isThisPinned ? "Unpin screen" : "Pin screen"}
                  onClick={() => onTogglePin(targetPinKey)}
                >
                  <PinSvgIcon filled={isThisPinned} />
                </button>

                <span className={`vm-p-icon ${p.audio ? "on" : "off"}`}>
                  {p.audio ? (
                    <MicIcon fontSize="small" />
                  ) : (
                    <MicOffIcon fontSize="small" />
                  )}
                </span>
                <span className={`vm-p-icon ${p.video ? "on" : "off"}`}>
                  {p.video ? (
                    <VideocamIcon fontSize="small" />
                  ) : (
                    <VideocamOffIcon fontSize="small" />
                  )}
                </span>

                {!isMe && (
                  <button
                    type="button"
                    className="vm-p-action-btn"
                    title={`Message ${p.name}`}
                    onClick={() => onDirectMessage(p.socketId)}
                  >
                    <ChatIcon fontSize="inherit" />
                  </button>
                )}

                {isOrganizer && !p.isOrganizer && (
                  <>
                    {p.audio && (
                      <button
                        type="button"
                        className="vm-p-action-btn"
                        title="Force Mute"
                        onClick={() => onModerate(p.socketId, "mute-mic")}
                      >
                        <MicOffIcon fontSize="inherit" />
                      </button>
                    )}
                    <button
                      type="button"
                      className="vm-p-action-btn danger"
                      title="Remove Participant"
                      onClick={() => onModerate(p.socketId, "kick")}
                    >
                      <PersonRemoveIcon fontSize="inherit" />
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
});

export default PeopleDrawer;
