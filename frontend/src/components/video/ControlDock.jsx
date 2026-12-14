import { memo } from "react";
import CallEndIcon from "@mui/icons-material/CallEnd";
import ChatIcon from "@mui/icons-material/Chat";
import CloseIcon from "@mui/icons-material/Close";
import LockIcon from "@mui/icons-material/Lock";
import MicIcon from "@mui/icons-material/Mic";
import MicOffIcon from "@mui/icons-material/MicOff";
import PeopleAltIcon from "@mui/icons-material/PeopleAlt";
import ScreenShareIcon from "@mui/icons-material/ScreenShare";
import SecurityIcon from "@mui/icons-material/Security";
import SettingsIcon from "@mui/icons-material/Settings";
import StopScreenShareIcon from "@mui/icons-material/StopScreenShare";
import VideocamIcon from "@mui/icons-material/Videocam";
import VideocamOffIcon from "@mui/icons-material/VideocamOff";
import CodeIcon from "@mui/icons-material/Code";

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
}) {
  return (
    <div className="vm-dock-wrapper">
      {showDeviceMenu && (
        <div
          className="vm-device-popover"
          data-testid="device-switcher"
          role="dialog"
          aria-label="Audio and Video Devices"
        >
          <div className="vm-device-popover-head">
            <span>Device Settings</span>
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

      <footer className="vm-control-dock">
        <button
          type="button"
          className={`vm-dock-btn ${!audio ? "off" : ""} ${
            micLocked ? "locked" : ""
          }`}
          onClick={() => onToggleAudio()}
          title={
            micLocked
              ? "Microphone locked by Organizer"
              : audio
                ? "Mute Microphone (M)"
                : "Unmute Microphone (M)"
          }
        >
          {micLocked ? (
            <LockIcon fontSize="small" />
          ) : audio ? (
            <MicIcon />
          ) : (
            <MicOffIcon />
          )}
          <span>{micLocked ? "Mic Locked" : audio ? "Mute" : "Unmute"}</span>
        </button>

        <button
          type="button"
          className={`vm-dock-btn ${!video ? "off" : ""} ${
            camLocked ? "locked" : ""
          }`}
          onClick={() => onToggleVideo()}
          title={
            camLocked
              ? "Camera locked by Organizer"
              : video
                ? "Turn Off Camera (V)"
                : "Turn On Camera (V)"
          }
        >
          {camLocked ? (
            <LockIcon fontSize="small" />
          ) : video ? (
            <VideocamIcon />
          ) : (
            <VideocamOffIcon />
          )}
          <span>
            {camLocked ? "Cam Locked" : video ? "Stop Video" : "Start Video"}
          </span>
        </button>

        {screenAvailable && (
          <button
            type="button"
            className={`vm-dock-btn ${screen ? "active-share" : ""} ${
              screenLocked ? "locked" : ""
            }`}
            onClick={() => onToggleScreen()}
            title="Toggle Screen Share (S)"
          >
            {screenLocked ? (
              <LockIcon fontSize="small" />
            ) : screen ? (
              <StopScreenShareIcon />
            ) : (
              <ScreenShareIcon />
            )}
            <span>{screen ? "Stop Share" : "Share"}</span>
          </button>
        )}

        <button
          type="button"
          className={`vm-dock-btn ${showDeviceMenu ? "panel-open" : ""}`}
          onClick={onToggleDeviceMenu}
          title="Audio & Video Devices"
          aria-label="Devices"
        >
          <SettingsIcon />
          <span>Devices</span>
        </button>

        <button
          type="button"
          className={`vm-dock-btn ${
            activeSidePanel === "people" ? "panel-open" : ""
          }`}
          onClick={() => onToggleSidePanel("people")}
          title="Participants"
        >
          <PeopleAltIcon />
          <span>People ({participantCount})</span>
        </button>

        <button
          type="button"
          className={`vm-dock-btn ${
            activeSidePanel === "chat" ? "panel-open" : ""
          }`}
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
            className={`vm-dock-btn host-dock-btn ${
              activeSidePanel === "host" ? "panel-open" : ""
            }`}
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
          title="Collaborative Code Arena"
        >
          <CodeIcon />
          <span>Code</span>
        </button>

        <button
          type="button"
          className="vm-dock-btn leave-btn"
          onClick={onEndCall}
          title="Leave Meeting"
        >
          <CallEndIcon />
          <span>Leave</span>
        </button>
      </footer>
    </div>
  );
});

export default ControlDock;
