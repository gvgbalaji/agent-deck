"use strict";

const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { readState, writeState, upsertWorkspace } = require("./store");
const { TerminalManager, normalizeSessionName } = require("./terminal-manager");

let mainWindow;
let state;
let terminals;
const defaultRepoRoot = path.resolve(__dirname, "../..");

function statePath() {
  return path.join(app.getPath("userData"), "agent-deck.json");
}

function persist() {
  writeState(statePath(), state);
}

function send(channel, payload) {
  if (!mainWindow?.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

function repoName(repoPath) {
  return path.basename(repoPath);
}

function discoverRepos(root) {
  try {
    return fs.readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== "node_modules" && entry.name !== ".git")
      .map((entry) => path.join(root, entry.name))
      .filter((candidate) => fs.existsSync(path.join(candidate, ".git")))
      .map((repoPath) => ({ id: repoPath, name: repoName(repoPath), path: repoPath }));
  } catch {
    return [];
  }
}

function refreshRepos(extraRoots = []) {
  const roots = [...new Set([defaultRepoRoot, ...state.repoRoots, ...extraRoots])];
  state.repoRoots = roots.filter((root) => fs.existsSync(root));
  const repos = new Map();
  for (const root of state.repoRoots) {
    for (const repo of discoverRepos(root)) repos.set(repo.path, repo);
    if (fs.existsSync(path.join(root, ".git"))) repos.set(root, { id: root, name: repoName(root), path: root });
  }
  state.repos = [...repos.values()].sort((a, b) => a.name.localeCompare(b.name));
  persist();
  return state.repos;
}

function sessionFor(id) {
  return state.sessions.find((session) => session.id === id);
}

function publicState() {
  return { repos: state.repos, sessions: state.sessions, workspaces: state.workspaces };
}

function launchSpecFor(session) {
  return {
    sessionId: session.id,
    repoPath: session.repoPath,
    agent: session.agent,
    command: session.command || "",
    name: session.name,
    resumeName: session.resumeName || "",
  };
}

function canResume(session) {
  return ["codex", "claude"].includes(session.agent) && Boolean(normalizeSessionName(session.resumeName));
}

function startStoredSession(session, { resume = false } = {}) {
  const shouldResume = resume && canResume(session);
  const action = shouldResume ? `Resuming ${session.agent} session “${session.resumeName}”` : `Starting ${session.agent}`;
  send("terminal:data", { sessionId: session.id, data: `\r\n\x1b[38;5;75m[${action} in ${session.repoPath}]\x1b[0m\r\n` });
  Object.assign(session, terminals.start(session, { resume: shouldResume }));
  return session;
}

function createSessionFromSpec(spec, { resume = false } = {}) {
  const agent = ["codex", "claude", "shell"].includes(spec.agent) ? spec.agent : "codex";
  const session = {
    id: crypto.randomUUID(),
    repoPath: spec.repoPath,
    agent,
    command: typeof spec.command === "string" ? spec.command : "",
    name: typeof spec.name === "string" && spec.name.trim() ? spec.name.trim() : `${repoName(spec.repoPath)} · ${agent}`,
    resumeName: normalizeSessionName(spec.resumeName),
    status: "stopped",
    createdAt: Date.now(),
    archived: false,
  };
  state.sessions.push(session);
  return startStoredSession(session, { resume });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1540,
    height: 980,
    minWidth: 980,
    minHeight: 680,
    backgroundColor: "#090b10",
    titleBarStyle: "hiddenInset",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false },
  });
  mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));
}

app.whenReady().then(() => {
  state = readState(statePath());
  // A terminal is a child of this Electron process. It cannot survive an app
  // restart, so never present restored sessions as usable "live" terminals.
  for (const session of state.sessions) {
    if (session.status === "running") {
      session.status = "stopped";
      session.lastExit = { code: null, signal: null, at: Date.now(), reason: "Agent Deck restarted" };
    }
  }
  persist();
  refreshRepos();
  terminals = new TerminalManager(
    (sessionId, data) => send("terminal:data", { sessionId, data }),
    (sessionId, code, signal) => {
      const session = sessionFor(sessionId);
      if (session) {
        session.status = "stopped";
        session.lastExit = { code, signal, at: Date.now() };
        persist();
      }
      send("terminal:exit", { sessionId, code, signal });
    },
  );
  createWindow();
});

app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
app.on("before-quit", () => terminals?.stopAll());
app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });

ipcMain.handle("deck:bootstrap", () => publicState());
ipcMain.handle("deck:scan-repos", () => ({ repos: refreshRepos() }));
ipcMain.handle("deck:pick-repos", async () => {
  const result = await dialog.showOpenDialog(mainWindow, { title: "Choose repositories or a folder containing repositories", properties: ["openDirectory", "multiSelections"] });
  if (result.canceled) return { repos: state.repos };
  return { repos: refreshRepos(result.filePaths) };
});
ipcMain.handle("deck:create-sessions", (_event, input) => {
  const repoPaths = Array.isArray(input.repoPaths) ? input.repoPaths : [];
  const validRepoPaths = repoPaths.filter((repoPath) => fs.existsSync(repoPath));
  const agent = ["codex", "claude", "shell"].includes(input.agent) ? input.agent : "codex";
  const requestedName = normalizeSessionName(input.name);
  const hasMultipleSessions = validRepoPaths.length > 1;
  const created = validRepoPaths.map((repoPath) => {
    const sessionName = requestedName
      ? hasMultipleSessions ? `${requestedName} · ${repoName(repoPath)}` : requestedName
      : `${repoName(repoPath)} · ${agent}`;
    const session = {
      id: crypto.randomUUID(), repoPath, agent, command: input.command?.trim() || "",
      name: sessionName,
      resumeName: requestedName && ["codex", "claude"].includes(agent) ? sessionName : "",
      status: "stopped", createdAt: Date.now(), archived: false,
    };
    state.sessions.push(session);
    return startStoredSession(session);
  });
  const savedWorkspace = requestedName && created.length
    ? upsertWorkspace(state.workspaces, {
      id: crypto.randomUUID(),
      name: requestedName,
      sessionIds: created.map((session) => session.id),
      launchSpecs: created.map(launchSpecFor),
      kind: "launch-group",
    })
    : null;
  if (savedWorkspace) {
    for (const session of created) {
      const stored = sessionFor(session.id);
      stored.launchGroupId = savedWorkspace.id;
      stored.launchGroupName = savedWorkspace.name;
    }
  }
  persist();
  return {
    state: publicState(), created: created.map((session) => session.id),
    savedWorkspace: savedWorkspace ? { id: savedWorkspace.id, name: savedWorkspace.name } : null,
  };
});
ipcMain.handle("deck:start-session", (_event, id) => {
  const session = sessionFor(id);
  if (!session) return publicState();
  startStoredSession(session, { resume: canResume(session) });
  persist();
  return publicState();
});
ipcMain.handle("deck:stop-session", (_event, id) => { terminals.stop(id); return publicState(); });
ipcMain.handle("deck:rename-session", (_event, { id, name }) => {
  const session = sessionFor(id);
  if (session && typeof name === "string" && name.trim()) { session.name = name.trim(); persist(); }
  return publicState();
});
ipcMain.handle("deck:archive-session", (_event, id) => {
  terminals.stop(id);
  const session = sessionFor(id);
  if (session) { session.archived = true; persist(); }
  return publicState();
});
ipcMain.handle("deck:send-input", (_event, { sessionIds, data }) => {
  const targets = Array.isArray(sessionIds) ? sessionIds : [];
  const written = targets.filter((id) => terminals.input(id, data));
  const unavailable = targets.filter((id) => !written.includes(id));
  return { written, unavailable };
});
ipcMain.handle("deck:save-workspace", (_event, { name, sessionIds }) => {
  const validIds = (Array.isArray(sessionIds) ? sessionIds : []).filter((id) => sessionFor(id) && !sessionFor(id).archived);
  if (!name?.trim() || validIds.length === 0) return publicState();
  upsertWorkspace(state.workspaces, {
    id: crypto.randomUUID(),
    name,
    sessionIds: validIds,
    launchSpecs: validIds.map((id) => launchSpecFor(sessionFor(id))),
    kind: "launch-group",
  });
  persist();
  return publicState();
});
ipcMain.handle("deck:open-workspace", (_event, id) => {
  const workspace = state.workspaces.find((item) => item.id === id);
  if (!workspace) return { state: publicState(), sessionIds: [], started: 0, recreated: 0, unavailable: [] };

  const legacySpecs = (workspace.sessionIds || []).map((sessionId) => sessionFor(sessionId)).filter(Boolean).map(launchSpecFor);
  const launchSpecs = (Array.isArray(workspace.launchSpecs) && workspace.launchSpecs.length ? workspace.launchSpecs : legacySpecs)
    .map((spec) => ({ ...spec }));
  const sessionIds = [];
  const unavailable = [];
  let started = 0;
  let recreated = 0;
  let resumed = 0;
  let startedFresh = 0;

  for (const spec of launchSpecs) {
    if (!spec.repoPath || !fs.existsSync(spec.repoPath)) {
      unavailable.push(spec.repoPath || spec.name || "Unknown session");
      continue;
    }
    const storedResumeName = normalizeSessionName(spec.resumeName);
    // Launch groups saved before name-based resume support did not pass their
    // display name to the CLI. Give their next fresh launch a real CLI name;
    // subsequent opens can then resume it by that name.
    const resumeName = storedResumeName || (["codex", "claude"].includes(spec.agent) ? normalizeSessionName(spec.name) : "");
    const shouldResume = Boolean(storedResumeName);
    spec.resumeName = resumeName;
    let session = sessionFor(spec.sessionId);
    if (!session || session.archived) {
      session = createSessionFromSpec(spec, { resume: shouldResume });
      recreated += 1;
      started += 1;
      if (shouldResume) resumed += 1;
      else startedFresh += 1;
    } else if (!terminals.isRunning(session.id)) {
      session.resumeName = resumeName;
      startStoredSession(session, { resume: shouldResume });
      started += 1;
      if (shouldResume) resumed += 1;
      else startedFresh += 1;
    }
    spec.sessionId = session.id;
    session.launchGroupId = workspace.id;
    session.launchGroupName = workspace.name;
    sessionIds.push(session.id);
  }

  workspace.sessionIds = sessionIds;
  workspace.launchSpecs = launchSpecs;
  workspace.kind = "launch-group";
  workspace.updatedAt = Date.now();
  persist();
  return { state: publicState(), sessionIds, started, recreated, resumed, startedFresh, unavailable, workspaceName: workspace.name };
});
ipcMain.handle("deck:delete-workspace", (_event, id) => { state.workspaces = state.workspaces.filter((workspace) => workspace.id !== id); persist(); return publicState(); });
