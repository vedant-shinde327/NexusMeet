import { memo, useMemo } from "react";
import LocalVideoTile from "./LocalVideoTile";
import RemoteVideoTile from "./RemoteVideoTile";

const VideoStage = memo(function VideoStage({
  activePinnedId,
  gridCountClass,
  remoteParticipantList,
  visibleRemoteParticipants,
  visibleSidebarParticipants,
  participantMap,
  remoteTracksBySocketId,
  activeSpeakerSet,
  connectionQualities,
  localLkVideoTrack,
  fallbackStream,
  username,
  isOrganizer,
  localSocketId,
  audio,
  video,
  screen,
  fitContain,
  onToggleFit,
  onTogglePin,
  onModerate,
  onDirectMessage,
}) {
  // Single flat stage keeps DOM nodes mounted across Gallery <-> 3/4 Spotlight transitions
  const remoteTilesToRender = useMemo(() => {
    if (!activePinnedId) return visibleRemoteParticipants;

    const map = new Map();
    if (activePinnedId !== "local") {
      const pinnedObj = participantMap[activePinnedId] ||
        remoteParticipantList.find((p) => p.socketId === activePinnedId);
      if (pinnedObj) map.set(pinnedObj.socketId, pinnedObj);
    }
    visibleSidebarParticipants.forEach((p) => {
      if (!map.has(p.socketId)) map.set(p.socketId, p);
    });
    return Array.from(map.values());
  }, [
    activePinnedId,
    participantMap,
    remoteParticipantList,
    visibleRemoteParticipants,
    visibleSidebarParticipants,
  ]);

  const stageClassName = activePinnedId
    ? `vm-spotlight-stage ${remoteParticipantList.length === 0 ? "single-user" : ""}`
    : `vm-video-grid ${gridCountClass}`;

  return (
    <div className={stageClassName}>
      <LocalVideoTile
        key="local"
        lkVideoTrack={localLkVideoTrack}
        fallbackStream={fallbackStream}
        username={username}
        isOrganizer={isOrganizer}
        isSpeaking={Boolean(localSocketId && activeSpeakerSet.has(localSocketId))}
        audio={audio}
        video={video}
        screen={screen}
        isPinned={activePinnedId === "local"}
        fitContain={fitContain}
        connectionQuality={connectionQualities.local || "good"}
        onToggleFit={onToggleFit}
        onTogglePin={onTogglePin}
      />

      {remoteTilesToRender.map((p) => {
        const sid = p.socketId;
        return (
          <RemoteVideoTile
            key={sid}
            socketId={sid}
            lkVideoTrack={remoteTracksBySocketId[sid] || null}
            participantMeta={participantMap[sid] || p}
            isSpeaking={activeSpeakerSet.has(sid)}
            isViewerOrganizer={isOrganizer}
            isPinned={activePinnedId === sid}
            fitContain={fitContain}
            connectionQuality={connectionQualities[sid] || "good"}
            onToggleFit={onToggleFit}
            onTogglePin={onTogglePin}
            onModerate={onModerate}
            onDirectMessage={onDirectMessage}
          />
        );
      })}
    </div>
  );
});

export default VideoStage;
