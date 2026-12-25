// frontend/src/hooks/useCollaborativeCode.js
import { useEffect, useRef, useState, useCallback } from "react";
import * as Y from "yjs";
import { MonacoBinding } from "y-monaco";
import {
  Awareness,
  encodeAwarenessUpdate,
  applyAwarenessUpdate,
} from "y-protocols/awareness";

const CURSOR_COLORS = [
  "#10b981",
  "#38bdf8",
  "#f59e0b",
  "#a78bfa",
  "#fb7185",
  "#2dd4bf",
];

function pickUserColor(name = "") {
  let hash = 0;
  for (let i = 0; i < name.length; i++)
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return CURSOR_COLORS[Math.abs(hash) % CURSOR_COLORS.length];
}

function toUint8Array(data) {
  if (!data) return null;
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (Array.isArray(data)) return new Uint8Array(data);
  if (data.type === "Buffer" && Array.isArray(data.data))
    return new Uint8Array(data.data);
  if (typeof data === "object") return new Uint8Array(Object.values(data));
  return null;
}

export function useCollaborativeCode({
  socketRef,
  roomId,
  username,
  isOrganizer,
}) {
  const yDocRef = useRef(null);
  const awarenessRef = useRef(null);
  const bindingRef = useRef(null);
  const editorRef = useRef(null);
  const pasteDisposableRef = useRef(null);

  const [language, setLanguage] = useState("javascript");
  const [allowGuestWrite, setAllowGuestWrite] = useState(false);
  const [allowGuestRun, setAllowGuestRun] = useState(false);
  const [interviewMode, setInterviewMode] = useState(false);
  const [output, setOutput] = useState(null);
  const [integrityEvents, setIntegrityEvents] = useState([]);
  const [isSynced, setIsSynced] = useState(false);

  // Refs avoid tearing down Y.Doc when props change
  const usernameRef = useRef(username || "Guest");
  const isOrganizerRef = useRef(Boolean(isOrganizer));
  const interviewModeRef = useRef(false);
  const canWriteRef = useRef(Boolean(isOrganizer));

  useEffect(() => {
    usernameRef.current = username || "Guest";
    awarenessRef.current?.setLocalStateField("user", {
      name: usernameRef.current,
      color: pickUserColor(usernameRef.current),
    });
  }, [username]);

  useEffect(() => {
    isOrganizerRef.current = Boolean(isOrganizer);
    canWriteRef.current = Boolean(isOrganizer || allowGuestWrite);
  }, [isOrganizer, allowGuestWrite]);

  useEffect(() => {
    interviewModeRef.current = interviewMode;
  }, [interviewMode]);

  // Attach (or re-attach after StrictMode) Monaco editor to the active Y.Doc
  const attachBinding = useCallback(() => {
    const editor = editorRef.current;
    const yDoc = yDocRef.current;
    const awareness = awarenessRef.current;
    if (!editor || !yDoc || !awareness) return;

    const model = editor.getModel();
    if (!model) return;

    bindingRef.current?.destroy();
    const yText = yDoc.getText("monaco");
    bindingRef.current = new MonacoBinding(
      yText,
      model,
      new Set([editor]),
      awareness,
    );
  }, []);

  // Main Yjs + Socket.io sync lifecycle
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !roomId) return;

    const yDoc = new Y.Doc();
    const awareness = new Awareness(yDoc);
    yDocRef.current = yDoc;
    awarenessRef.current = awareness;

    awareness.setLocalStateField("user", {
      name: usernameRef.current,
      color: pickUserColor(usernameRef.current),
    });

    // If Monaco already mounted before this effect ran (StrictMode), re-bind immediately
    if (editorRef.current) {
      attachBinding();
    }

    // Outbound: Local CRDT edit -> Binary Socket.io delta
    const onLocalYjsUpdate = (update, origin) => {
      if (origin === "remote") return;
      if (!canWriteRef.current) return;
      socket.emit("code:yjs-update", { roomId, update });
    };
    yDoc.on("update", onLocalYjsUpdate);

    // Outbound: Local cursor/selection -> Awareness delta
    const onLocalAwarenessUpdate = ({ added, updated, removed }, origin) => {
      if (origin === "remote") return;
      const changed = added.concat(updated, removed);
      if (changed.length === 0) return;
      const encoded = encodeAwarenessUpdate(awareness, changed);
      socket.emit("code:awareness-update", { roomId, update: encoded });
    };
    awareness.on("update", onLocalAwarenessUpdate);

    // Inbound: Full room state snapshot
    const onSyncResponse = ({
      update,
      language: lang,
      allowGuestWrite: canWrite,
      allowGuestRun: canRun,
      interviewMode: iMode,
      lastOutput,
      integrityEvents: evs,
    }) => {
      const bytes = toUint8Array(update);
      if (bytes && bytes.length > 0) {
        Y.applyUpdate(yDoc, bytes, "remote");
      }
      if (lang) setLanguage(lang);
      setAllowGuestWrite(Boolean(canWrite));
      setAllowGuestRun(Boolean(canRun));
      setInterviewMode(Boolean(iMode));
      if (lastOutput) setOutput(lastOutput);
      if (Array.isArray(evs)) setIntegrityEvents(evs);
      setIsSynced(true);
    };

    // Inbound: Incremental remote keystroke delta
    const onRemoteYjsUpdate = ({ update }) => {
      const bytes = toUint8Array(update);
      if (bytes && bytes.length > 0) {
        Y.applyUpdate(yDoc, bytes, "remote");
      }
    };

    // Inbound: Remote cursor movement
    const onRemoteAwareness = ({ update }) => {
      const bytes = toUint8Array(update);
      if (bytes && bytes.length > 0) {
        applyAwarenessUpdate(awareness, bytes, "remote");
      }
    };

    const onLanguageUpdated = ({ language: lang }) => setLanguage(lang);
    const onOutputUpdated = ({ result }) => setOutput(result);
    const onSettingsUpdated = ({
      allowGuestWrite: canWrite,
      allowGuestRun: canRun,
      interviewMode: iMode,
    }) => {
      if (typeof canWrite === "boolean") setAllowGuestWrite(canWrite);
      if (typeof canRun === "boolean") setAllowGuestRun(canRun);
      if (typeof iMode === "boolean") setInterviewMode(iMode);
    };
    const onIntegritySignal = (ev) => {
      setIntegrityEvents((prev) => [ev, ...prev].slice(0, 50));
    };

    const requestSync = () => {
      socket.emit("code:sync-request", { roomId });
    };

    socket.on("code:sync-response", onSyncResponse);
    socket.on("code:yjs-update", onRemoteYjsUpdate);
    socket.on("code:awareness-update", onRemoteAwareness);
    socket.on("code:language-updated", onLanguageUpdated);
    socket.on("code:output-updated", onOutputUpdated);
    socket.on("code:settings-updated", onSettingsUpdated);
    socket.on("interview:signal-received", onIntegritySignal);
    socket.on("connect", requestSync);

    if (socket.connected) requestSync();

    return () => {
      socket.off("code:sync-response", onSyncResponse);
      socket.off("code:yjs-update", onRemoteYjsUpdate);
      socket.off("code:awareness-update", onRemoteAwareness);
      socket.off("code:language-updated", onLanguageUpdated);
      socket.off("code:output-updated", onOutputUpdated);
      socket.off("code:settings-updated", onSettingsUpdated);
      socket.off("interview:signal-received", onIntegritySignal);
      socket.off("connect", requestSync);

      yDoc.off("update", onLocalYjsUpdate);
      awareness.off("update", onLocalAwarenessUpdate);

      pasteDisposableRef.current?.dispose();
      pasteDisposableRef.current = null;
      editorRef.current = null;
      
      bindingRef.current?.destroy();
      bindingRef.current = null;
      awareness.destroy();
      yDoc.destroy();
      yDocRef.current = null;
      awarenessRef.current = null;
    };
  }, [socketRef, roomId, attachBinding]);

  // Called once when Monaco Editor finishes mounting
  const bindEditor = useCallback(
    (editor) => {
      editorRef.current = editor;
      attachBinding();

      pasteDisposableRef.current?.dispose();
      pasteDisposableRef.current = editor.onDidPaste((e) => {
        if (isOrganizerRef.current || !interviewModeRef.current) return;
        const pastedText = editor.getModel()?.getValueInRange(e.range) || "";
        if (pastedText.length > 80 && socketRef.current) {
          socketRef.current.emit("interview:signal", {
            roomId,
            type: "large_paste",
            detail: `Pasted ${pastedText.length} characters into editor`,
          });
        }
      });
    },
    [attachBinding, roomId, socketRef],
  );

  // Debounced tab-switch & sustained focus-loss signals (candidates only)
  useEffect(() => {
    if (!interviewMode || isOrganizer) return;
    const socket = socketRef.current;
    if (!socket) return;

    const armedAt = Date.now() + 3000;
    let blurTimer = null;
    let lastSignalAt = 0;
    const BLUR_GRACE_MS = 2500;
    const COOLDOWN_MS = 5000;

    const emitSignal = (type, detail) => {
      const now = Date.now();
      if (now < armedAt) return;
      if (now - lastSignalAt < COOLDOWN_MS) return;
      lastSignalAt = now;
      socket.emit("interview:signal", { roomId, type, detail });
    };

    const onVisibility = () => {
      if (document.hidden) {
        clearTimeout(blurTimer);
        blurTimer = null;
        emitSignal("tab_hidden", "Switched away from NexusMeet tab");
      }
    };

    const onBlur = () => {
      if (Date.now() < armedAt) return;
      clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        if (!document.hidden && !document.hasFocus()) {
          emitSignal("window_blur", "Left browser window for >2.5s");
        }
      }, BLUR_GRACE_MS);
    };

    const onFocus = () => {
      clearTimeout(blurTimer);
      blurTimer = null;
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);

    return () => {
      clearTimeout(blurTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
    };
  }, [interviewMode, isOrganizer, roomId, socketRef]);

  const getCurrentCode = useCallback(() => {
    return yDocRef.current?.getText("monaco").toString() || "";
  }, []);

  return {
    language,
    allowGuestWrite,
    allowGuestRun,
    interviewMode,
    output,
    integrityEvents,
    isSynced,
    bindEditor,
    getCurrentCode,
  };
}
