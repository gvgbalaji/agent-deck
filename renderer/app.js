"use strict";

const state = {
  repos: [], sessions: [], workspaces: [], selectedRepos: new Set(), selectedSessions: new Set(),
  visibleSessions: new Set(), terminalBuffers: new Map(), terminalInstances: new Map(), focusedSession: null, deliveryMessage: "",
};

const app = document.querySelector("#app");
const escapeHtml = (value) => String(value).replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
const stripControlCodes = (value) => String(value)
  .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
  .replace(/\x1b\][^\u0007]*(?:\u0007|\x1b\\)/g, "")
  .replace(/\r(?!\n)/g, "\n")
  .replace(/\u0008/g, "");
const activeSessions = () => state.sessions.filter((session) => !session.archived);
const visible = () => activeSessions().filter((session) => state.visibleSessions.has(session.id));
const selected = () => activeSessions().filter((session) => state.selectedSessions.has(session.id));
const sessionById = (id) => state.sessions.find((session) => session.id === id);
const iconFor = (agent) => agent === "claude" ? "C" : agent === "shell" ? "$" : "◈";

function terminalHtml(session) {
  const isSelected = state.selectedSessions.has(session.id);
  return `<article class="terminal-card ${isSelected ? "selected" : ""}" data-session="${session.id}">
    <header class="terminal-header">
      <button class="terminal-select" data-action="toggle-session" data-id="${session.id}" title="Include in broadcast">${isSelected ? "✓" : ""}</button>
      <div class="agent-mark ${session.agent}">${iconFor(session.agent)}</div>
      <div class="terminal-title"><strong>${escapeHtml(session.name)}</strong><span>${escapeHtml(session.repoPath)}</span></div>
      <span class="status ${session.status}"><i></i>${session.status === "running" ? "live" : "idle"}</span>
      <button class="icon-button" data-action="rename" data-id="${session.id}" title="Rename session">✎</button>
      <button class="icon-button ${session.status === "running" ? "danger" : ""}" data-action="toggle-run" data-id="${session.id}" title="${session.status === "running" ? "Stop" : "Start"}">${session.status === "running" ? "■" : "▶"}</button>
      <button class="icon-button" data-action="archive" data-id="${session.id}" title="Archive session">×</button>
    </header>
    <div class="terminal-output" data-output="${session.id}"></div>
  </article>`;
}

function render() {
  for (const terminal of state.terminalInstances.values()) terminal.dispose();
  state.terminalInstances.clear();
  const items = visible();
  const repoRows = state.repos.map((repo) => `<label class="repo-row ${state.selectedRepos.has(repo.path) ? "picked" : ""}">
    <input type="checkbox" data-repo="${escapeHtml(repo.path)}" ${state.selectedRepos.has(repo.path) ? "checked" : ""} />
    <span class="repo-dot"></span><span class="repo-name">${escapeHtml(repo.name)}</span><span class="repo-path">${escapeHtml(repo.path.replace(/^\/home\/gv\/projects\/?/, ""))}</span>
  </label>`).join("") || `<div class="empty-repos">No Git repos found yet.</div>`;
  const workspaceRows = state.workspaces.map((workspace) => `<div class="workspace-row"><button data-action="open-workspace" data-id="${workspace.id}"><span>▦</span>${escapeHtml(workspace.name)}<small>${workspace.sessionIds.length}</small></button><button class="workspace-delete" data-action="delete-workspace" data-id="${workspace.id}" title="Delete workspace">×</button></div>`).join("") || `<div class="empty-workspaces">Save a set of sessions here.</div>`;
  app.innerHTML = `<main class="shell">
    <aside class="sidebar">
      <section class="brand"><div class="brand-logo">◇</div><div><strong>Agent Deck</strong><span>mission control for CLI agents</span></div></section>
      <section class="sidebar-section repo-section"><div class="section-label"><span>REPOSITORIES</span><button data-action="pick-repos" title="Add a repository or folder">＋</button></div>
        <div class="repo-tools"><button data-action="scan-repos">↻ Scan</button><button data-action="select-all-repos">All</button></div><div class="repo-list">${repoRows}</div>
      </section>
      <section class="sidebar-section workspace-section"><div class="section-label"><span>SAVED WORKSPACES</span><button data-action="save-workspace" title="Save current deck">＋</button></div><div class="workspace-list">${workspaceRows}</div></section>
      <div class="sidebar-footer"><span class="pulse"></span>Local-only · sessions stay on your machine</div>
    </aside>
    <section class="workspace">
      <header class="topbar"><div><div class="eyebrow">ACTIVE DECK</div><h1>${items.length ? `${items.length} ${items.length === 1 ? "agent" : "agents"} in view` : "Choose repositories to begin"}</h1></div>
        <div class="top-actions"><button class="quiet-button" data-action="select-all-sessions">Select all</button><button class="quiet-button" data-action="start-selected">Start selected</button><button class="primary-button" data-action="launch">＋ Launch agents</button></div>
      </header>
      <section class="launch-strip ${state.selectedRepos.size ? "ready" : ""}">
        <div class="launch-summary"><span class="selection-count">${state.selectedRepos.size}</span><span>repositories selected</span></div>
        <label>Agent <select id="agent-select"><option value="codex">Codex</option><option value="claude">Claude</option><option value="shell">Shell</option></select></label>
        <label class="session-name-field">Session name <input id="session-name-input" placeholder="optional for one repo" /></label>
        <label class="command-field">Custom command <input id="command-input" placeholder="optional — defaults to selected agent" /></label>
        <button class="launch-button" data-action="launch">Launch ${state.selectedRepos.size || ""}</button>
      </section>
      <section class="broadcast ${selected().length ? "armed" : ""}">
        <div class="broadcast-label"><span class="broadcast-icon">⌁</span><div><strong>Broadcast lane</strong><small>${selected().length ? `Armed for ${selected().length} session${selected().length === 1 ? "" : "s"}` : "Select sessions using the checkmarks"}</small></div></div>
        <textarea id="broadcast-input" rows="1" placeholder="Send the same prompt to every selected agent…"></textarea>
        <button class="send-button" data-action="broadcast" ${selected().length ? "" : "disabled"}>Send <kbd>↵</kbd></button>
      </section>
      ${state.deliveryMessage ? `<div class="delivery ${state.deliveryMessage.includes("could not") ? "warning" : ""}">${escapeHtml(state.deliveryMessage)}</div>` : ""}
      <section class="deck ${items.length ? "" : "deck-empty"}">${items.length ? items.map(terminalHtml).join("") : `<div class="empty-state"><div class="empty-orbit"><span>◇</span></div><h2>Your agent deck is ready</h2><p>Select one or more Git repositories on the left, choose Codex or Claude, and launch an independent terminal for each.</p><button class="primary-button" data-action="focus-repos">Select repositories</button></div>`}</section>
    </section>
  </main>`;
  mountTerminals();
  attachHandlers();
}

function mountTerminals() {
  for (const session of visible()) {
    const element = document.querySelector(`[data-output="${session.id}"]`);
    if (!element) continue;
    if (!window.Terminal) {
      element.textContent = stripControlCodes(state.terminalBuffers.get(session.id) || `Start the session to open ${session.agent} in this repository.`);
      continue;
    }
    const terminal = new window.Terminal({
      convertEol: true, cursorBlink: true, scrollback: 9000, fontSize: 11,
      fontFamily: "'DM Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
      theme: { background: "#0b0e14", foreground: "#cbd3e3", cursor: "#a7bbff", selectionBackground: "#3f548e" },
    });
    terminal.open(element);
    if (window.FitAddon?.FitAddon) {
      const fitAddon = new window.FitAddon.FitAddon();
      terminal.loadAddon(fitAddon);
      // Wait one frame for CSS Grid to give the terminal its real dimensions.
      requestAnimationFrame(() => fitAddon.fit());
    }
    const saved = state.terminalBuffers.get(session.id);
    terminal.write(saved || `\x1b[38;5;245mStart the session to open ${session.agent} in this repository.\x1b[0m\r\n`);
    terminal.onData((data) => window.agentDeck.sendInput([session.id], data));
    // xterm exposes input events but not an onFocus API. Listen on its DOM
    // container so a terminal setup failure can never prevent app controls
    // from receiving their click handlers.
    element.addEventListener("focusin", () => { state.focusedSession = session.id; });
    state.terminalInstances.set(session.id, terminal);
  }
}

function hydrate(next) {
  state.repos = next.repos || state.repos;
  state.sessions = next.sessions || state.sessions;
  state.workspaces = next.workspaces || state.workspaces;
  for (const session of activeSessions()) if (!state.visibleSessions.size || state.visibleSessions.has(session.id)) state.visibleSessions.add(session.id);
  for (const id of [...state.selectedSessions]) if (!sessionById(id) || sessionById(id).archived) state.selectedSessions.delete(id);
  render();
}

async function launch() {
  const repoPaths = [...state.selectedRepos];
  if (!repoPaths.length) return document.querySelector(".repo-list")?.scrollIntoView({ behavior: "smooth" });
  const agent = document.querySelector("#agent-select")?.value || "codex";
  const command = document.querySelector("#command-input")?.value || "";
  const name = document.querySelector("#session-name-input")?.value || "";
  const response = await window.agentDeck.createSessions({ repoPaths, agent, command, name });
  for (const id of response.created) { state.visibleSessions.add(id); state.selectedSessions.add(id); }
  hydrate(response.state);
}

async function broadcast() {
  const input = document.querySelector("#broadcast-input");
  const message = input?.value || "";
  if (!message.trim() || !selected().length) return;
  const result = await window.agentDeck.sendInput(selected().map((session) => session.id), `${message}\r`);
  state.deliveryMessage = result.unavailable.length
    ? `Delivered to ${result.written.length}; ${result.unavailable.length} could not receive it because the session is stopped.`
    : `Delivered to ${result.written.length} live session${result.written.length === 1 ? "" : "s"}.`;
  input.value = "";
  render();
  document.querySelector("#broadcast-input")?.focus();
}

function appendTerminalData(sessionId, data) {
  const current = state.terminalBuffers.get(sessionId) || "";
  const next = `${current}${data}`.slice(-100000);
  state.terminalBuffers.set(sessionId, next);
  const output = document.querySelector(`[data-output="${sessionId}"]`);
  if (!output) return;
  const terminal = state.terminalInstances.get(sessionId);
  if (terminal) terminal.write(data);
  else { output.textContent = stripControlCodes(next); output.scrollTop = output.scrollHeight; }
}

function attachHandlers() {
  document.querySelectorAll("[data-repo]").forEach((checkbox) => checkbox.addEventListener("change", () => {
    if (checkbox.checked) state.selectedRepos.add(checkbox.dataset.repo); else state.selectedRepos.delete(checkbox.dataset.repo);
    render();
  }));
  document.querySelectorAll("[data-action]").forEach((button) => button.addEventListener("click", async () => {
    const { action, id } = button.dataset;
    if (action === "launch") return launch();
    if (action === "broadcast") return broadcast();
    if (action === "scan-repos") return hydrate(await window.agentDeck.scanRepos());
    if (action === "pick-repos") return hydrate(await window.agentDeck.pickRepos());
    if (action === "select-all-repos") { state.repos.forEach((repo) => state.selectedRepos.add(repo.path)); return render(); }
    if (action === "select-all-sessions") { activeSessions().forEach((session) => state.selectedSessions.add(session.id)); return render(); }
    if (action === "start-selected") {
      const stoppedIds = selected().filter((session) => session.status !== "running").map((session) => session.id);
      if (!stoppedIds.length) { state.deliveryMessage = "All selected sessions are already live."; return render(); }
      const results = await Promise.all(stoppedIds.map((sessionId) => window.agentDeck.startSession(sessionId)));
      state.deliveryMessage = `Started ${stoppedIds.length} selected session${stoppedIds.length === 1 ? "" : "s"}.`;
      return hydrate(results.at(-1));
    }
    if (action === "clear-selection") { state.selectedSessions.clear(); return render(); }
    if (action === "focus-repos") return document.querySelector(".repo-list")?.scrollIntoView({ behavior: "smooth" });
    if (action === "toggle-session") { if (state.selectedSessions.has(id)) state.selectedSessions.delete(id); else state.selectedSessions.add(id); return render(); }
    if (action === "toggle-run") return hydrate(button.closest(".terminal-card").querySelector(".status").classList.contains("running") ? await window.agentDeck.stopSession(id) : await window.agentDeck.startSession(id));
    if (action === "rename") { const session = sessionById(id); const name = window.prompt("Name this agent session", session?.name); if (name) hydrate(await window.agentDeck.renameSession(id, name)); return; }
    if (action === "archive") { state.visibleSessions.delete(id); state.selectedSessions.delete(id); return hydrate(await window.agentDeck.archiveSession(id)); }
    if (action === "save-workspace") { const name = window.prompt("Name this saved workspace"); if (name) hydrate(await window.agentDeck.saveWorkspace({ name, sessionIds: [...state.visibleSessions] })); return; }
    if (action === "open-workspace") { const response = await window.agentDeck.openWorkspace(id); state.visibleSessions = new Set(response.sessionIds); state.selectedSessions = new Set(response.sessionIds); return hydrate(response.state); }
    if (action === "delete-workspace") { if (window.confirm("Delete this saved workspace?")) hydrate(await window.agentDeck.deleteWorkspace(id)); }
  }));
  const broadcastInput = document.querySelector("#broadcast-input");
  broadcastInput?.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); broadcast(); }
  });
}

window.agentDeck.onTerminalData(({ sessionId, data }) => appendTerminalData(sessionId, data));
window.agentDeck.onTerminalExit(({ sessionId }) => { const session = sessionById(sessionId); if (session) { session.status = "stopped"; render(); } });
window.agentDeck.bootstrap().then(hydrate);
