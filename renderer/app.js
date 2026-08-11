"use strict";

const state = {
  repos: [], sessions: [], workspaces: [], selectedRepos: new Set(), selectedSessions: new Set(),
  visibleSessions: new Set(), terminalBuffers: new Map(), terminalInstances: new Map(), terminalFitAddons: new Map(),
  terminalResizeObservers: new Map(), terminalLayouts: new Map(), sessionOrder: [], focusedSession: null,
  deliveryMessage: "", broadcastKeystrokes: false, sidebarCollapsed: false, draggedSession: null,
};

const app = document.querySelector("#app");
const escapeHtml = (value) => String(value).replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
const stripControlCodes = (value) => String(value)
  .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
  .replace(/\x1b\][^\u0007]*(?:\u0007|\x1b\\)/g, "")
  .replace(/\r(?!\n)/g, "\n")
  .replace(/\u0008/g, "");
const activeSessions = () => state.sessions.filter((session) => !session.archived);
const visible = () => {
  const order = new Map(state.sessionOrder.map((id, index) => [id, index]));
  return activeSessions()
    .filter((session) => state.visibleSessions.has(session.id))
    .sort((a, b) => (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER));
};
const selected = () => activeSessions().filter((session) => state.selectedSessions.has(session.id));
const sessionById = (id) => state.sessions.find((session) => session.id === id);
const iconFor = (agent) => agent === "claude" ? "C" : agent === "shell" ? "$" : "◈";
const defaultTerminalLayout = () => ({ columns: 6, rows: 5 });

function terminalHtml(session) {
  const isSelected = state.selectedSessions.has(session.id);
  const isFocused = state.focusedSession === session.id;
  const layout = state.terminalLayouts.get(session.id) || defaultTerminalLayout();
  return `<article class="terminal-card ${isSelected ? "selected" : ""} ${isFocused ? "focused" : ""}" data-session="${session.id}" style="--deck-cols: ${layout.columns}; --deck-rows: ${layout.rows}">
    <header class="terminal-header">
      <button class="terminal-select" data-action="toggle-session" data-id="${session.id}" title="Select session">${isSelected ? "✓" : ""}</button>
      <span class="terminal-drag-handle" draggable="true" data-drag-session="${session.id}" title="Drag to rearrange">⠿</span>
      <div class="agent-mark ${session.agent}">${iconFor(session.agent)}</div>
      <div class="terminal-title"><strong>${escapeHtml(session.name)}</strong><span>${escapeHtml(session.repoPath)}</span></div>
      <span class="status ${session.status}"><i></i>${session.status === "running" ? "live" : "idle"}</span>
      <button class="icon-button" data-action="rename" data-id="${session.id}" title="Rename session">✎</button>
      <button class="icon-button ${session.status === "running" ? "danger" : ""}" data-action="toggle-run" data-id="${session.id}" title="${session.status === "running" ? "Stop" : "Start"}">${session.status === "running" ? "■" : "▶"}</button>
      <button class="icon-button" data-action="archive" data-id="${session.id}" title="Archive session">×</button>
    </header>
    <div class="terminal-output" data-output="${session.id}"></div>
    <button class="terminal-resize-handle" data-resize-session="${session.id}" title="Drag to resize" aria-label="Resize ${escapeHtml(session.name)}"></button>
  </article>`;
}

function render() {
  for (const observer of state.terminalResizeObservers.values()) observer.disconnect();
  state.terminalResizeObservers.clear();
  for (const terminal of state.terminalInstances.values()) terminal.dispose();
  state.terminalInstances.clear();
  state.terminalFitAddons.clear();
  const items = visible();
  const repoRows = state.repos.map((repo) => `<label class="repo-row ${state.selectedRepos.has(repo.path) ? "picked" : ""}">
    <input type="checkbox" data-repo="${escapeHtml(repo.path)}" ${state.selectedRepos.has(repo.path) ? "checked" : ""} />
    <span class="repo-dot"></span><span class="repo-name">${escapeHtml(repo.name)}</span><span class="repo-path">${escapeHtml(repo.path.replace(/^\/home\/gv\/projects\/?/, ""))}</span>
  </label>`).join("") || `<div class="empty-repos">No Git repos found yet.</div>`;
  const workspaceRows = state.workspaces.map((workspace) => {
    const count = workspace.launchSpecs?.length || workspace.sessionIds.length;
    return `<div class="workspace-row"><button data-action="open-workspace" data-id="${workspace.id}" title="Resume ${escapeHtml(workspace.name)}"><span>▶</span>${escapeHtml(workspace.name)}<small>${count}</small></button><button class="workspace-delete" data-action="delete-workspace" data-id="${workspace.id}" title="Delete saved launch">×</button></div>`;
  }).join("") || `<div class="empty-workspaces">Named launches appear here for resuming.</div>`;
  app.innerHTML = `<main class="shell ${state.sidebarCollapsed ? "sidebar-collapsed" : ""}">
    <aside class="sidebar">
      <section class="brand"><div class="brand-logo">◇</div><div><strong>Agent Deck</strong><span>mission control for CLI agents</span></div><button class="sidebar-collapse-button" data-action="toggle-sidebar" title="Collapse sidebar (Ctrl+1)" aria-label="Collapse sidebar">‹</button></section>
      <section class="sidebar-section repo-section"><div class="section-label"><span>REPOSITORIES</span><button data-action="pick-repos" title="Add a repository or folder">＋</button></div>
        <div class="repo-tools"><button data-action="scan-repos">↻ Scan</button><button data-action="select-all-repos">All</button></div><div class="repo-list">${repoRows}</div>
      </section>
      <section class="sidebar-section workspace-section"><div class="section-label"><span>SAVED LAUNCHES</span><button data-action="save-workspace" title="Save current sessions for relaunch">＋</button></div><div class="workspace-list">${workspaceRows}</div></section>
      <div class="sidebar-footer"><span class="pulse"></span>Local-only · sessions stay on your machine</div>
    </aside>
    <section class="workspace">
      <header class="topbar"><div><div class="eyebrow">ACTIVE DECK</div><h1>${items.length ? `${items.length} ${items.length === 1 ? "agent" : "agents"} in view` : "Choose repositories to begin"}</h1></div>
        <div class="top-actions"><span class="terminal-switch-hint" title="Switch terminal focus"><kbd>Ctrl+Tab</kbd> switch</span><button class="quiet-button sidebar-toggle-button" data-action="toggle-sidebar" title="Collapse or expand sidebar (Ctrl+1)" aria-pressed="${state.sidebarCollapsed}">☰ <span>Sidebar</span><kbd>Ctrl+1</kbd></button><button class="quiet-button key-broadcast-button ${state.broadcastKeystrokes ? "active" : ""}" data-action="toggle-key-broadcast" title="Send every keystroke to all visible terminals (Ctrl+B)" aria-pressed="${state.broadcastKeystrokes}"><i></i><span>Broadcast keys</span><kbd>Ctrl+B</kbd></button><button class="quiet-button" data-action="tile-terminals" title="Reset terminal sizes into a non-overlapping tiled layout">▦ Tile</button><button class="quiet-button" data-action="select-all-sessions">Select all</button><button class="quiet-button" data-action="start-selected">Start selected</button><button class="primary-button" data-action="launch">＋ Launch agents</button></div>
      </header>
      <section class="launch-strip ${state.selectedRepos.size ? "ready" : ""}">
        <div class="launch-summary"><span class="selection-count">${state.selectedRepos.size}</span><span>repositories selected</span></div>
        <label>Agent <select id="agent-select"><option value="codex">Codex</option><option value="claude">Claude</option><option value="shell">Shell</option></select></label>
        <label class="session-name-field">Session name <input id="session-name-input" placeholder="optional — save and resume later" /></label>
        <label class="command-field">Custom command <input id="command-input" placeholder="optional — defaults to selected agent" /></label>
        <button class="launch-button" data-action="launch">Launch ${state.selectedRepos.size || ""}</button>
      </section>
      ${state.deliveryMessage ? `<div class="delivery ${/could not|unavailable/i.test(state.deliveryMessage) ? "warning" : ""}">${escapeHtml(state.deliveryMessage)}</div>` : ""}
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
      state.terminalFitAddons.set(session.id, fitAddon);
      // Wait one frame for CSS Grid to give the terminal its real dimensions.
      requestAnimationFrame(() => fitAddon.fit());
      if (window.ResizeObserver) {
        let fitFrame;
        const observer = new ResizeObserver(() => {
          cancelAnimationFrame(fitFrame);
          fitFrame = requestAnimationFrame(() => {
            try { fitAddon.fit(); } catch { /* The terminal may have been disposed during a render. */ }
          });
        });
        observer.observe(element);
        state.terminalResizeObservers.set(session.id, observer);
      }
    }
    const saved = state.terminalBuffers.get(session.id);
    terminal.write(saved || `\x1b[38;5;245mStart the session to open ${session.agent} in this repository.\x1b[0m\r\n`);
    terminal.onData((data) => {
      const targetIds = state.broadcastKeystrokes ? visible().map((item) => item.id) : [session.id];
      window.agentDeck.sendInput(targetIds, data);
    });
    // xterm exposes input events but not an onFocus API. Listen on its DOM
    // container so a terminal setup failure can never prevent app controls
    // from receiving their click handlers.
    element.addEventListener("focusin", () => {
      state.focusedSession = session.id;
      updateFocusedTerminal();
    });
    state.terminalInstances.set(session.id, terminal);
  }
}

function hydrate(next) {
  state.repos = next.repos || state.repos;
  state.sessions = next.sessions || state.sessions;
  state.workspaces = next.workspaces || state.workspaces;
  for (const session of activeSessions()) if (!state.visibleSessions.size || state.visibleSessions.has(session.id)) state.visibleSessions.add(session.id);
  for (const id of [...state.selectedSessions]) if (!sessionById(id) || sessionById(id).archived) state.selectedSessions.delete(id);
  const activeIds = new Set(activeSessions().map((session) => session.id));
  state.sessionOrder = state.sessionOrder.filter((id) => activeIds.has(id));
  for (const session of activeSessions()) if (!state.sessionOrder.includes(session.id)) state.sessionOrder.push(session.id);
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
  if (response.savedWorkspace) {
    state.deliveryMessage = `Launched ${response.created.length} sessions and saved “${response.savedWorkspace.name}” for later.`;
  }
  hydrate(response.state);
}

async function openWorkspace(id) {
  const workspace = state.workspaces.find((item) => item.id === id);
  const response = await window.agentDeck.openWorkspace(id);
  const sessionIds = response.sessionIds || [];
  state.visibleSessions = new Set(sessionIds);
  state.selectedSessions = new Set(sessionIds);
  state.focusedSession = sessionIds[0] || null;
  const launchName = response.workspaceName || workspace?.name || "Saved launch";
  if (!sessionIds.length) {
    state.deliveryMessage = `Could not resume “${launchName}”. Its repositories are unavailable.`;
  } else if (response.started) {
    const recreated = response.recreated ? `; ${response.recreated} session${response.recreated === 1 ? "" : "s"} recreated` : "";
    const resumed = response.resumed ? `${response.resumed} conversation${response.resumed === 1 ? "" : "s"} resumed` : "";
    const fresh = response.startedFresh ? `${response.startedFresh} session${response.startedFresh === 1 ? "" : "s"} started fresh` : "";
    const unavailable = response.unavailable?.length ? `; ${response.unavailable.length} unavailable` : "";
    state.deliveryMessage = `Opened “${launchName}”: ${[resumed, fresh].filter(Boolean).join("; ")}${recreated}${unavailable}.`;
  } else {
    state.deliveryMessage = `Opened “${launchName}”: ${sessionIds.length} session${sessionIds.length === 1 ? "" : "s"} already live.`;
  }
  hydrate(response.state);
  requestAnimationFrame(() => state.terminalInstances.get(state.focusedSession)?.focus());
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

function fitAllTerminals() {
  requestAnimationFrame(() => {
    for (const fitAddon of state.terminalFitAddons.values()) {
      try { fitAddon.fit(); } catch { /* A render may have replaced the terminal. */ }
    }
  });
}

function updateFocusedTerminal() {
  document.querySelectorAll(".terminal-card").forEach((card) => card.classList.toggle("focused", card.dataset.session === state.focusedSession));
}

function focusTerminal(offset) {
  const sessions = visible();
  if (!sessions.length) return;
  const currentIndex = sessions.findIndex((session) => session.id === state.focusedSession);
  const startIndex = currentIndex < 0 ? (offset > 0 ? -1 : 0) : currentIndex;
  const nextIndex = (startIndex + offset + sessions.length) % sessions.length;
  const nextSession = sessions[nextIndex];
  state.focusedSession = nextSession.id;
  updateFocusedTerminal();
  document.querySelector(`[data-session="${nextSession.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
  state.terminalInstances.get(nextSession.id)?.focus();
}

function updateLayoutControls() {
  const shell = document.querySelector(".shell");
  shell?.classList.toggle("sidebar-collapsed", state.sidebarCollapsed);
  const sidebarToggle = document.querySelector(".sidebar-toggle-button");
  sidebarToggle?.setAttribute("aria-pressed", String(state.sidebarCollapsed));
  const broadcastButton = document.querySelector(".key-broadcast-button");
  broadcastButton?.classList.toggle("active", state.broadcastKeystrokes);
  broadcastButton?.setAttribute("aria-pressed", String(state.broadcastKeystrokes));
  fitAllTerminals();
  setTimeout(fitAllTerminals, 240);
}

function toggleKeyBroadcast() {
  state.broadcastKeystrokes = !state.broadcastKeystrokes;
  updateLayoutControls();
}

function toggleSidebar() {
  state.sidebarCollapsed = !state.sidebarCollapsed;
  updateLayoutControls();
}

function tileTerminals() {
  state.terminalLayouts.clear();
  document.querySelectorAll(".terminal-card").forEach((card) => {
    card.style.setProperty("--deck-cols", defaultTerminalLayout().columns);
    card.style.setProperty("--deck-rows", defaultTerminalLayout().rows);
  });
  fitAllTerminals();
}

function moveSessionBefore(sourceId, targetId) {
  if (!sourceId || sourceId === targetId) return;
  const sourceIndex = state.sessionOrder.indexOf(sourceId);
  const targetIndex = state.sessionOrder.indexOf(targetId);
  if (sourceIndex < 0 || targetIndex < 0) return;
  state.sessionOrder.splice(sourceIndex, 1);
  state.sessionOrder.splice(state.sessionOrder.indexOf(targetId), 0, sourceId);
  const sourceCard = document.querySelector(`[data-session="${sourceId}"]`);
  const targetCard = document.querySelector(`[data-session="${targetId}"]`);
  targetCard?.parentElement?.insertBefore(sourceCard, targetCard);
  fitAllTerminals();
}

function attachTerminalLayoutHandlers() {
  document.querySelectorAll("[data-resize-session]").forEach((handle) => {
    handle.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const card = handle.closest(".terminal-card");
      const deck = card?.parentElement;
      if (!card || !deck) return;
      const sessionId = handle.dataset.resizeSession;
      const current = state.terminalLayouts.get(sessionId) || defaultTerminalLayout();
      const computed = getComputedStyle(deck);
      const gap = Number.parseFloat(computed.columnGap) || 16;
      const columnWidth = (deck.clientWidth - (gap * 11)) / 12;
      const rowHeight = Number.parseFloat(computed.gridAutoRows) || 72;
      const startX = event.clientX;
      const startY = event.clientY;
      handle.setPointerCapture(event.pointerId);
      card.classList.add("resizing");

      const resize = (moveEvent) => {
        const columns = Math.max(4, Math.min(12, current.columns + Math.round((moveEvent.clientX - startX) / (columnWidth + gap))));
        const rows = Math.max(3, Math.min(12, current.rows + Math.round((moveEvent.clientY - startY) / (rowHeight + gap))));
        state.terminalLayouts.set(sessionId, { columns, rows });
        card.style.setProperty("--deck-cols", columns);
        card.style.setProperty("--deck-rows", rows);
      };
      const finish = () => {
        card.classList.remove("resizing");
        handle.removeEventListener("pointermove", resize);
        handle.removeEventListener("pointerup", finish);
        handle.removeEventListener("pointercancel", finish);
        fitAllTerminals();
      };
      handle.addEventListener("pointermove", resize);
      handle.addEventListener("pointerup", finish);
      handle.addEventListener("pointercancel", finish);
    });
  });

  document.querySelectorAll("[data-drag-session]").forEach((handle) => {
    handle.addEventListener("dragstart", (event) => {
      state.draggedSession = handle.dataset.dragSession;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", state.draggedSession);
      handle.closest(".terminal-card")?.classList.add("dragging");
    });
    handle.addEventListener("dragend", () => {
      state.draggedSession = null;
      document.querySelectorAll(".terminal-card").forEach((card) => card.classList.remove("dragging", "drag-target"));
    });
  });
  document.querySelectorAll(".terminal-card").forEach((card) => {
    card.addEventListener("dragover", (event) => {
      if (!state.draggedSession || state.draggedSession === card.dataset.session) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      document.querySelectorAll(".terminal-card.drag-target").forEach((item) => item.classList.remove("drag-target"));
      card.classList.add("drag-target");
    });
    card.addEventListener("drop", (event) => {
      event.preventDefault();
      moveSessionBefore(state.draggedSession || event.dataTransfer.getData("text/plain"), card.dataset.session);
      card.classList.remove("drag-target");
    });
  });
}

function handleGlobalShortcut(event) {
  if (!event.ctrlKey || event.altKey || event.metaKey) return;
  if (event.code === "KeyB") {
    event.preventDefault();
    event.stopImmediatePropagation();
    toggleKeyBroadcast();
  } else if (event.code === "Digit1") {
    event.preventDefault();
    event.stopImmediatePropagation();
    toggleSidebar();
  } else if (event.key === "Tab") {
    event.preventDefault();
    event.stopImmediatePropagation();
    focusTerminal(event.shiftKey ? -1 : 1);
  }
}

function attachHandlers() {
  document.querySelectorAll("[data-repo]").forEach((checkbox) => checkbox.addEventListener("change", () => {
    if (checkbox.checked) state.selectedRepos.add(checkbox.dataset.repo); else state.selectedRepos.delete(checkbox.dataset.repo);
    render();
  }));
  document.querySelectorAll("[data-action]").forEach((button) => button.addEventListener("click", async () => {
    const { action, id } = button.dataset;
    if (action === "launch") return launch();
    if (action === "toggle-key-broadcast") return toggleKeyBroadcast();
    if (action === "toggle-sidebar") return toggleSidebar();
    if (action === "tile-terminals") return tileTerminals();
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
    if (action === "save-workspace") { const name = window.prompt("Name this saved launch"); if (name) hydrate(await window.agentDeck.saveWorkspace({ name, sessionIds: [...state.visibleSessions] })); return; }
    if (action === "open-workspace") return openWorkspace(id);
    if (action === "delete-workspace") { if (window.confirm("Delete this saved workspace?")) hydrate(await window.agentDeck.deleteWorkspace(id)); }
  }));
  attachTerminalLayoutHandlers();
}

document.addEventListener("keydown", handleGlobalShortcut, true);
window.agentDeck.onTerminalData(({ sessionId, data }) => appendTerminalData(sessionId, data));
window.agentDeck.onTerminalExit(({ sessionId }) => { const session = sessionById(sessionId); if (session) { session.status = "stopped"; render(); } });
window.agentDeck.bootstrap().then(hydrate);
