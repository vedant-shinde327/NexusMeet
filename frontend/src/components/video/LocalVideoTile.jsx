import { memo, useEffect, useRef } from "react";
import MicIcon from "@mui/icons-material/Mic";
import MicOffIcon from "@mui/icons-material/MicOff";
import { NetworkQualityBadge, PinSvgIcon } from "./VideoTileHelpers";
import { getInitials } from "./videoUtils";

const LocalVideoTile = memo(function LocalVideoTile({
  lkVideoTrack,
  fallbackStream,
  username,
  isOrganizer,
  isSpeaking,
  audio,
  video,
  screen,
  isPinned,
  fitContain,
  connectionQuality,
  onToggleFit,
  onTogglePin,
}) {
  const videoRef = useRef(null);
  const showVideo = Boolean(video || screen);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    if (lkVideoTrack) {
      lkVideoTrack.attach(el);
      if (showVideo) el.play().catch(() => {});
      return () => {
        lkVideoTrack.detach(el);
      };
    }

    if (fallbackStream) {
      if (el.srcObject !== fallbackStream) {
        el.srcObject = fallbackStream;
      }
      if (showVideo) el.play().catch(() => {});
    }
  }, [lkVideoTrack, fallbackStream, showVideo]);

  return (
    <div
      className={`vm-video-tile local-tile ${
        isOrganizer ? "organizer-tile" : ""
      } ${isPinned ? "is-pinned-tile" : ""} ${isSpeaking ? "is-speaking" : ""}`}
      onDoubleClick={() => onTogglePin("local")}
    >
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className={`vm-video-element ${!showVideo ? "video-hidden" : ""} ${
          isPinned || screen ? (fitContain ? "fit-contain" : "fit-cover") : ""
        } ${!screen ? "mirror-video" : ""}`}
      />

      {!showVideo && (
        <div className="vm-avatar-fallback">
          <div className="vm-avatar-circle">{getInitials(username)}</div>
        </div>
      )}

      <div className="vm-tile-top-bar">
        <NetworkQualityBadge quality={connectionQuality} />

        <span
          className={`vm-status-pill ${audio ? "mic-on" : "mic-off"}`}
          title={audio ? "Microphone On" : "Microphone Muted"}
        >
          {audio ? (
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
              onTogglePin("local");
            }}
            title={isPinned ? "Unpin screen" : "Pin screen (3/4 view)"}
          >
            <PinSvgIcon filled={isPinned} />
            <span>{isPinned ? "Unpin" : "Pin"}</span>
          </button>
        </div>
      </div>

      <div className="vm-tile-label">
        <span className="vm-participant-name">{username} (You)</span>
        {screen && <span className="vm-presenting-badge">Presenting</span>}
        {isOrganizer && <span className="vm-organizer-sub">Organizer</span>}
      </div>
    </div>
  );
});

export default LocalVideoTile;
