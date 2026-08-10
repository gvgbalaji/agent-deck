"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("agentDeck", {
  bootstrap: () => ipcRenderer.invoke("deck:bootstrap"),
  scanRepos: () => ipcRenderer.invoke("deck:scan-repos"),
  pickRepos: () => ipcRenderer.invoke("deck:pick-repos"),
  createSessions: (input) => ipcRenderer.invoke("deck:create-sessions", input),
  startSession: (id) => ipcRenderer.invoke("deck:start-session", id),
  stopSession: (id) => ipcRenderer.invoke("deck:stop-session", id),
  renameSession: (id, name) => ipcRenderer.invoke("deck:rename-session", { id, name }),
  archiveSession: (id) => ipcRenderer.invoke("deck:archive-session", id),
  sendInput: (sessionIds, data) => ipcRenderer.invoke("deck:send-input", { sessionIds, data }),
  saveWorkspace: (input) => ipcRenderer.invoke("deck:save-workspace", input),
  openWorkspace: (id) => ipcRenderer.invoke("deck:open-workspace", id),
  deleteWorkspace: (id) => ipcRenderer.invoke("deck:delete-workspace", id),
  onTerminalData: (callback) => ipcRenderer.on("terminal:data", (_event, payload) => callback(payload)),
  onTerminalExit: (callback) => ipcRenderer.on("terminal:exit", (_event, payload) => callback(payload)),
});
