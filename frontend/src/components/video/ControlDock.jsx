import { memo, useState, useCallback } from "react";
import CallEndIcon from "@mui/icons-material/CallEnd";
import ChatIcon from "@mui/icons-material/Chat";
import CheckIcon from "@mui/icons-material/Check";
import CloseIcon from "@mui/icons-material/Close";
import CodeIcon from "@mui/icons-material/Code";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import LockIcon from "@mui/icons-material/Lock";
import MicIcon from "@mui/icons-material/Mic";
import MicOffIcon from "@mui/icons-material/MicOff";
import MoreHorizIcon from "@mui/icons-material/MoreHoriz";
import PeopleAltIcon from "@mui/icons-material/PeopleAlt";
import ScreenShareIcon from "@mui/icons-material/ScreenShare";
import SecurityIcon from "@mui/icons-material/Security";
import SettingsIcon from "@mui/icons-material/Settings";
import StopScreenShareIcon from "@mui/icons-material/StopScreenShare";
import VideocamIcon from "@mui/icons-material/Videocam";
import VideocamOffIcon from "@mui/icons-material/VideocamOff";

const ControlDock = memo(function ControlDock({
  audio,
  video,
  screen,
  screenAvailable,
  micLocked,
  camLocked,
  screenLocked,
  activeSidePanel,
  participantCount,
  newMessages,
  isOrganizer,
  waitingCount,
  showDeviceMenu,
  devices,
  selectedDevices,
  onToggleAudio,
  onToggleVideo,
  onToggleScreen,
  onToggleSidePanel,
  onToggleDeviceMenu,
  onSwitchDevice,
  onEndCall,
  isCodeMode,
  onToggleCodeMode,
  onCopyInviteLink,
  copiedCode,
}) {
  const [showMoreSheet, setShowMoreSheet] = useState(false);

  const totalMoreBadge =
    (newMessages || 0) + (isOrganizer ? waitingCount || 0 : 0);

  const runMoreAction = useCallback((fn) => {
    setShowMoreSheet(false);
    fn();
  }, []);

  return (
    <div className="vm-dock-wrapper">
      {/* Device Switcher Popover */}
      {showDeviceMenu && (
        <div
          className="vm-device-popover"
          data-testid="device-switcher"
          role="dialog"
          aria-label="Audio and Video Devices"
        >
          <div className="vm-device-popover-head">
            <span>Audio & Video Devices</span>
            <button
              type="button"
              className="vm-drawer-close"
              onClick={onToggleDeviceMenu}
              aria-label="Close device settings"
            >
              <CloseIcon fontSize="small" />
            </button>
          </div>

          <div className="vm-device-field">
            <label htmlFor="vm-select-mic">Microphone</label>
            <select
              id="vm-select-mic"
              className="vm-select"
              value={selectedDevices.audioinput}
              onChange={(e) => onSwitchDevice("audioinput", e.target.value)}
            >
              {devices.audioinput.length === 0 ? (
                <option value="">No microphones detected</option>
              ) : (
                devices.audioinput.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Microphone ${i + 1}`}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="vm-device-field">
            <label htmlFor="vm-select-cam">Camera</label>
            <select
              id="vm-select-cam"
              className="vm-select"
              value={selectedDevices.videoinput}
              onChange={(e) => onSwitchDevice("videoinput", e.target.value)}
            >
              {devices.videoinput.length === 0 ? (
                <option value="">No cameras detected</option>
              ) : (
                devices.videoinput.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Camera ${i + 1}`}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="vm-device-field">
            <label htmlFor="vm-select-spk">Speaker</label>
            <select
              id="vm-select-spk"
              className="vm-select"
              value={selectedDevices.audiooutput}
              onChange={(e) => onSwitchDevice("audiooutput", e.target.value)}
            >
              {devices.audiooutput.length === 0 ? (
                <option value="">Default System Output</option>
              ) : (
                devices.audiooutput.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Speaker ${i + 1}`}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>
      )}

      {/* Mobile "More" Bottom Sheet (keeps mobile dock to 5 clean buttons) */}
      {showMoreSheet && (
        <>
          <div
            className="vm-more-backdrop"
            onClick={() => setShowMoreSheet(false)}
          />
          <div
            className="vm-more-sheet"
            role="dialog"
            aria-label="More meeting controls"
          >
            <div className="vm-more-sheet-head">
              <span>Meeting tools</span>
              <button
                type="button"
                className="vm-drawer-close"
                onClick={() => setShowMoreSheet(false)}
                aria-label="Close menu"
              >
                <CloseIcon fontSize="small" />
              </button>
            </div>

            <div className="vm-more-grid">
              <button
                type="button"
                className={`vm-more-tile ${activeSidePanel === "chat" ? "is-active" : ""}`}
                onClick={() => runMoreAction(() => onToggleSidePanel("chat"))}
              >
                <div className="vm-badge-wrap">
                  <ChatIcon />
                  {newMessages > 0 && (
                    <span className="vm-unread-badge">{newMessages}</span>
                  )}
                </div>
                <span>Chat</span>
              </button>

              <button
                type="button"
                className={`vm-more-tile ${activeSidePanel === "people" ? "is-active" : ""}`}
                onClick={() => runMoreAction(() => onToggleSidePanel("people"))}
              >
                <PeopleAltIcon />
                <span>People ({participantCount})</span>
              </button>

              {onCopyInviteLink && (
                <button
                  type="button"
                  className={`vm-more-tile ${copiedCode ? "is-active" : ""}`}
                  onClick={() => runMoreAction(onCopyInviteLink)}
                >
                  {copiedCode ? <CheckIcon /> : <ContentCopyIcon />}
                  <span>{copiedCode ? "Link Copied" : "Invite Link"}</span>
                </button>
              )}

              {isOrganizer && (
                <button
                  type="button"
                  className={`vm-more-tile ${activeSidePanel === "host" ? "is-active" : ""}`}
                  onClick={() => runMoreAction(() => onToggleSidePanel("host"))}
                >
                  <div className="vm-badge-wrap">
                    <SecurityIcon />
                    {waitingCount > 0 && (
                      <span className="vm-unread-badge">{waitingCount}</span>
                    )}
                  </div>
                  <span>Host Controls</span>
                </button>
              )}

              {screenAvailable && (
                <button
                  type="button"
                  className={`vm-more-tile ${screen ? "is-active" : ""} ${screenLocked ? "locked" : ""}`}
                  onClick={() => runMoreAction(() => onToggleScreen())}
                >
                  {screenLocked ? (
                    <LockIcon fontSize="small" />
                  ) : screen ? (
                    <StopScreenShareIcon />
                  ) : (
                    <ScreenShareIcon />
                  )}
                  <span>{screen ? "Stop Share" : "Share Screen"}</span>
                </button>
              )}

              <button
                type="button"
                className={`vm-more-tile ${showDeviceMenu ? "is-active" : ""}`}
                onClick={() => runMoreAction(onToggleDeviceMenu)}
              >
                <SettingsIcon />
                <span>Devices</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* Main Control Dock */}
      <footer className="vm-control-dock">
        <button
          type="button"
          className={`vm-dock-btn ${!audio ? "off" : ""} ${micLocked ? "locked" : ""}`}
          onClick={() => onToggleAudio()}
          title={
            micLocked
              ? "Microphone locked by Host"
              : audio
                ? "Mute Microphone (Alt+M)"
                : "Unmute Microphone (Alt+M)"
          }
        >
          {micLocked ? (
            <LockIcon fontSize="small" />
          ) : audio ? (
            <MicIcon />
          ) : (
            <MicOffIcon />
          )}
          <span>{micLocked ? "Locked" : audio ? "Mute" : "Unmute"}</span>
        </button>

        <button
          type="button"
          className={`vm-dock-btn ${!video ? "off" : ""} ${camLocked ? "locked" : ""}`}
          onClick={() => onToggleVideo()}
          title={
            camLocked
              ? "Camera locked by Host"
              : video
                ? "Turn Off Camera (Alt+V)"
                : "Turn On Camera (Alt+V)"
          }
        >
          {camLocked ? (
            <LockIcon fontSize="small" />
          ) : video ? (
            <VideocamIcon />
          ) : (
            <VideocamOffIcon />
          )}
          <span>{camLocked ? "Locked" : video ? "Camera" : "Cam Off"}</span>
        </button>

        {screenAvailable && (
          <button
            type="button"
            className={`vm-dock-btn vm-dock-desktop-only ${screen ? "active-share" : ""} ${screenLocked ? "locked" : ""}`}
            onClick={() => onToggleScreen()}
            title="Toggle Screen Share (Alt+S)"
          >
            {screenLocked ? (
              <LockIcon fontSize="small" />
            ) : screen ? (
              <StopScreenShareIcon />
            ) : (
              <ScreenShareIcon />
            )}
            <span>{screen ? "Stop" : "Share"}</span>
          </button>
        )}

        <button
          type="button"
          className={`vm-dock-btn vm-dock-desktop-only ${showDeviceMenu ? "panel-open" : ""}`}
          onClick={onToggleDeviceMenu}
          title="Audio & Video Devices"
          aria-label="Devices"
        >
          <SettingsIcon />
          <span>Devices</span>
        </button>

        <button
          type="button"
          className={`vm-dock-btn vm-dock-desktop-only ${activeSidePanel === "people" ? "panel-open" : ""}`}
          onClick={() => onToggleSidePanel("people")}
          title="Participants"
        >
          <PeopleAltIcon />
          <span>People ({participantCount})</span>
        </button>

        <button
          type="button"
          className={`vm-dock-btn vm-dock-desktop-only ${activeSidePanel === "chat" ? "panel-open" : ""}`}
          onClick={() => onToggleSidePanel("chat")}
          title="Meeting Chat"
        >
          <div className="vm-badge-wrap">
            <ChatIcon />
            {newMessages > 0 && (
              <span className="vm-unread-badge">{newMessages}</span>
            )}
          </div>
          <span>Chat</span>
        </button>

        {isOrganizer && (
          <button
            type="button"
            className={`vm-dock-btn vm-dock-desktop-only host-dock-btn ${activeSidePanel === "host" ? "panel-open" : ""}`}
            onClick={() => onToggleSidePanel("host")}
            title="Host Controls"
          >
            <div className="vm-badge-wrap">
              <SecurityIcon />
              {waitingCount > 0 && (
                <span className="vm-unread-badge">{waitingCount}</span>
              )}
            </div>
            <span>Host</span>
          </button>
        )}

        <button
          type="button"
          className={`vm-dock-btn ${isCodeMode ? "active-green" : ""}`}
          onClick={onToggleCodeMode}
          title="Collaborative Code Editor (Alt+C)"
        >
          <CodeIcon />
          <span>Code</span>
        </button>

        {/* Mobile-only More trigger */}
        <button
          type="button"
          className={`vm-dock-btn vm-dock-mobile-only ${showMoreSheet ? "panel-open" : ""}`}
          onClick={() => setShowMoreSheet((v) => !v)}
          title="More tools"
          aria-expanded={showMoreSheet}
        >
          <div className="vm-badge-wrap">
            <MoreHorizIcon />
            {totalMoreBadge > 0 && (
              <span className="vm-unread-badge">{totalMoreBadge}</span>
            )}
          </div>
          <span>More</span>
        </button>

        <button
          type="button"
          className="vm-dock-btn leave-btn"
          onClick={onEndCall}
          title={isOrganizer ? "End or Leave Meeting" : "Leave Meeting"}
        >
          <CallEndIcon />
          <span>{isOrganizer ? "End" : "Leave"}</span>
        </button>
      </footer>
    </div>
  );
});

export default ControlDock;
