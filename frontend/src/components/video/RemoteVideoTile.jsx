import { memo, useEffect, useRef } from "react";
import ChatIcon from "@mui/icons-material/Chat";
import MicIcon from "@mui/icons-material/Mic";
import MicOffIcon from "@mui/icons-material/MicOff";
import PersonRemoveIcon from "@mui/icons-material/PersonRemove";
import VideocamOffIcon from "@mui/icons-material/VideocamOff";
import { NetworkQualityBadge, PinSvgIcon } from "./VideoTileHelpers";
import { getInitials } from "./videoUtils";

const RemoteVideoTile = memo(function RemoteVideoTile({
  socketId,
  lkVideoTrack,
  participantMeta,
  isSpeaking,
  isViewerOrganizer,
  isPinned,
  fitContain,
  connectionQuality,
  onToggleFit,
  onTogglePin,
  onModerate,
  onDirectMessage,
}) {
  const videoRef = useRef(null);

  const name = participantMeta?.name || "Participant";
  const isTileOrganizer = Boolean(participantMeta?.isOrganizer);
  const micOn = participantMeta?.audio !== false;
  const camOn = participantMeta?.video !== false;
  const isPresenting = Boolean(participantMeta?.screen);
  const showVideo = Boolean(lkVideoTrack && (camOn || isPresenting));

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !lkVideoTrack || !showVideo) return;

    lkVideoTrack.attach(el);
    el.play().catch(() => {});

    return () => {
      lkVideoTrack.detach(el);
    };
  }, [lkVideoTrack, showVideo]);

  return (
    <div
      className={`vm-video-tile ${isTileOrganizer ? "organizer-tile" : ""} ${
        isPinned ? "is-pinned-tile" : ""
      } ${isSpeaking ? "is-speaking" : ""}`}
      onDoubleClick={() => onTogglePin(socketId)}
    >
      {/* Natural (un-mirrored) orientation for all remote cameras and screen shares */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        className={`vm-video-element ${!showVideo ? "video-hidden" : ""} ${
          isPinned || isPresenting
            ? fitContain
              ? "fit-contain"
              : "fit-cover"
            : ""
        }`}
      />

      {!showVideo && (
        <div className="vm-avatar-fallback">
          <div className="vm-avatar-circle">{getInitials(name)}</div>
        </div>
      )}

      <div className="vm-tile-top-bar">
        <NetworkQualityBadge quality={connectionQuality} />

        <span
          className={`vm-status-pill ${micOn ? "mic-on" : "mic-off"}`}
          title={micOn ? "Microphone On" : "Microphone Muted"}
        >
          {micOn ? (
            <MicIcon fontSize="inherit" />
          ) : (
            <MicOffIcon fontSize="inherit" />
          )}
        </span>

        <div className="vm-tile-host-actions always-visible-on-hover">
          {isPinned && showVideo && (
            <button
              type="button"
              className="vm-pin-btn"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFit();
              }}
              title="Toggle Fit / Fill Screen"
            >
              <span>{fitContain ? "Fill" : "Fit"}</span>
            </button>
          )}

          <button
            type="button"
            className={`vm-pin-btn ${isPinned ? "active" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              onTogglePin(socketId);
            }}
            title={isPinned ? "Unpin screen" : "Pin screen (3/4 view)"}
          >
            <PinSvgIcon filled={isPinned} />
            <span>{isPinned ? "Unpin" : "Pin"}</span>
          </button>

          {isViewerOrganizer && !isTileOrganizer && (
            <>
              {micOn && (
                <button
                  type="button"
                  className="vm-mini-host-btn"
                  title="Mute Participant"
                  onClick={(e) => {
                    e.stopPropagation();
                    onModerate(socketId, "mute-mic");
                  }}
                >
                  <MicOffIcon fontSize="inherit" />
                </button>
              )}
              {camOn && (
                <button
                  type="button"
                  className="vm-mini-host-btn"
                  title="Turn Off Camera"
                  onClick={(e) => {
                    e.stopPropagation();
                    onModerate(socketId, "disable-cam");
                  }}
                >
                  <VideocamOffIcon fontSize="inherit" />
                </button>
              )}
              <button
                type="button"
                className="vm-mini-host-btn"
                title="Direct Message"
                onClick={(e) => {
                  e.stopPropagation();
                  onDirectMessage(socketId);
                }}
              >
                <ChatIcon fontSize="inherit" />
              </button>
              <button
                type="button"
                className="vm-mini-host-btn danger"
                title="Remove from Meeting"
                onClick={(e) => {
                  e.stopPropagation();
                  onModerate(socketId, "kick");
                }}
              >
                <PersonRemoveIcon fontSize="inherit" />
              </button>
            </>
          )}
        </div>
      </div>

      <div className="vm-tile-label">
        <span className="vm-participant-name">{name}</span>
        {isPresenting && (
          <span className="vm-presenting-badge">Presenting</span>
        )}
        {isTileOrganizer && <span className="vm-organizer-sub">Organizer</span>}
      </div>
    </div>
  );
});

export default RemoteVideoTile;
