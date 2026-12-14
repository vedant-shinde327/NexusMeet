import { memo } from "react";
import CheckIcon from "@mui/icons-material/Check";
import CloseIcon from "@mui/icons-material/Close";

const HostControlsDrawer = memo(function HostControlsDrawer({
  waitingList,
  permissions,
  onWaitingDecision,
  onUpdatePermission,
  onModerate,
  allowGuestWrite = false,
  allowGuestRun = false,
  onUpdateCodePermissions,
}) {
  return (
    <div className="vm-drawer-body">
      <div className="vm-host-section">
        <div className="vm-host-section-header">
          <h3>Waiting Room ({waitingList.length})</h3>
          {waitingList.length > 1 && (
            <button
              type="button"
              className="vm-text-btn"
              onClick={() => onWaitingDecision(null, "admit-all")}
            >
              Admit All
            </button>
          )}
        </div>

        {waitingList.length === 0 ? (
          <p className="vm-empty-hint">No one is currently waiting to join.</p>
        ) : (
          <div className="vm-waiting-list">
            {waitingList.map((w) => (
              <div key={w.socketId} className="vm-waiting-item">
                <span className="vm-waiting-name">{w.name}</span>
                <div className="vm-waiting-btns">
                  <button
                    type="button"
                    className="vm-approve-btn"
                    onClick={() => onWaitingDecision(w.socketId, "admit")}
                  >
                    <CheckIcon fontSize="inherit" /> Admit
                  </button>
                  <button
                    type="button"
                    className="vm-deny-btn"
                    onClick={() => onWaitingDecision(w.socketId, "deny")}
                  >
                    <CloseIcon fontSize="inherit" /> Deny
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="vm-host-section">
        <h3>Participant Permissions</h3>

        <label className="vm-switch-row">
          <div>
            <span className="vm-switch-title">Waiting Room Approval</span>
            <span className="vm-switch-desc">
              Organizer must approve everyone before they join
            </span>
          </div>
          <input
            type="checkbox"
            checked={permissions.waitingRoomEnabled}
            onChange={(e) =>
              onUpdatePermission({ waitingRoomEnabled: e.target.checked })
            }
          />
        </label>

        <label className="vm-switch-row">
          <div>
            <span className="vm-switch-title">Allow Microphones</span>
            <span className="vm-switch-desc">
              Let participants unmute themselves
            </span>
          </div>
          <input
            type="checkbox"
            checked={permissions.allowMic}
            onChange={(e) => onUpdatePermission({ allowMic: e.target.checked })}
          />
        </label>

        <label className="vm-switch-row">
          <div>
            <span className="vm-switch-title">Allow Cameras</span>
            <span className="vm-switch-desc">
              Let participants turn on their video
            </span>
          </div>
          <input
            type="checkbox"
            checked={permissions.allowCam}
            onChange={(e) => onUpdatePermission({ allowCam: e.target.checked })}
          />
        </label>

        <label className="vm-switch-row">
          <div>
            <span className="vm-switch-title">Allow Screen Sharing</span>
            <span className="vm-switch-desc">
              Let participants share their screen
            </span>
          </div>
          <input
            type="checkbox"
            checked={permissions.allowScreen}
            onChange={(e) =>
              onUpdatePermission({ allowScreen: e.target.checked })
            }
          />
        </label>

        {/* Inside HostControlsDrawer.jsx -> Participant Permissions */}
        <label className="vm-switch-row">
          <div>
            <span className="vm-switch-title">Allow Code Editing</span>
            <span className="vm-switch-desc">
              Let participants write in the Collaborative Code Arena
            </span>
          </div>
          <input
            type="checkbox"
            checked={Boolean(allowGuestWrite)}
            onChange={(e) =>
              onUpdateCodePermissions({ allowGuestWrite: e.target.checked })
            }
          />
        </label>

        <label className="vm-switch-row">
          <div>
            <span className="vm-switch-title">Allow Code Execution</span>
            <span className="vm-switch-title">
              Let participants run code in the shared sandbox
            </span>
          </div>
          <input
            type="checkbox"
            checked={Boolean(allowGuestRun)}
            onChange={(e) =>
              onUpdateCodePermissions({ allowGuestRun: e.target.checked })
            }
          />
        </label>

        <div className="vm-chat-mode-control">
          <span className="vm-switch-title">Meeting Chat Permissions</span>
          <select
            className="vm-select"
            value={permissions.chatMode}
            onChange={(e) => onUpdatePermission({ chatMode: e.target.value })}
          >
            <option value="everyone">Everyone (Public & Direct Chat)</option>
            <option value="host_only">Direct to Organizer Only</option>
            <option value="disabled">Disabled (Only Organizer Can Send)</option>
          </select>
        </div>
      </div>

      <div className="vm-host-section">
        <button
          type="button"
          className="vm-end-all-btn"
          onClick={() => onModerate(null, "end-meeting-for-all")}
        >
          End Meeting for All
        </button>
      </div>
    </div>
  );
});

export default HostControlsDrawer;
