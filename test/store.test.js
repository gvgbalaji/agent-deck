"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { emptyState, readState, writeState, upsertWorkspace } = require("../electron/store");
const { codexReadyForRename, commandFor, normalizeSessionName } = require("../electron/terminal-manager");

test("store returns a safe state when no file exists", () => {
  const file = path.join(os.tmpdir(), `agent-deck-${Date.now()}-missing.json`);
  assert.deepEqual(readState(file), emptyState());
});

test("store writes and restores workspace data", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "agent-deck-store-"));
  const file = path.join(directory, "agent-deck.json");
  const state = { ...emptyState(), sessions: [{ id: "one", name: "Stock" }], workspaces: [{ id: "all", name: "All work", sessionIds: ["one"] }] };
  writeState(file, state);
  assert.deepEqual(readState(file).workspaces, state.workspaces);
  fs.rmSync(directory, { recursive: true, force: true });
});

test("named multi-session launches can create and update a retrievable workspace", () => {
  const workspaces = [];
  const firstSpecs = [
    { sessionId: "api", repoPath: "/repos/api", agent: "codex", command: "", name: "Release prep · api" },
    { sessionId: "web", repoPath: "/repos/web", agent: "claude", command: "", name: "Release prep · web" },
  ];
  const created = upsertWorkspace(workspaces, {
    id: "group-one", name: "Release prep", sessionIds: ["api", "web"], launchSpecs: firstSpecs, kind: "launch-group", now: 100,
  });
  assert.deepEqual(created, {
    id: "group-one", name: "Release prep", sessionIds: ["api", "web"], launchSpecs: firstSpecs,
    kind: "launch-group", createdAt: 100,
  });

  const replacementSpecs = [{ sessionId: "api-2", repoPath: "/repos/api", agent: "codex", command: "codex --full-auto", name: "Release prep" }];
  const updated = upsertWorkspace(workspaces, {
    id: "unused", name: " release PREP ", sessionIds: ["api-2"], launchSpecs: replacementSpecs, kind: "launch-group", now: 200,
  });
  assert.equal(workspaces.length, 1);
  assert.equal(updated.id, "group-one");
  assert.deepEqual(updated.sessionIds, ["api-2"]);
  assert.deepEqual(updated.launchSpecs, replacementSpecs);
  assert.equal(updated.updatedAt, 200);
  replacementSpecs[0].name = "mutated outside store";
  assert.equal(updated.launchSpecs[0].name, "Release prep");
});

test("agent commands use the expected friendly defaults", () => {
  assert.equal(commandFor("codex"), "codex");
  assert.equal(commandFor("claude"), "claude");
  assert.equal(commandFor("shell"), process.env.SHELL || "/bin/zsh");
  assert.equal(commandFor("codex", "codex --full-auto"), "codex --full-auto");
});

test("named agent commands launch and resume by conversation name", () => {
  assert.equal(commandFor("codex", "", { resumeName: "Release prep" }), "codex");
  assert.equal(commandFor("codex", "", { resume: true, resumeName: "Release prep" }), "codex resume 'Release prep'");
  assert.equal(commandFor("claude", "", { resumeName: "Release prep" }), "claude --name 'Release prep'");
  assert.equal(commandFor("claude", "", { resume: true, resumeName: "Release prep" }), "claude --resume 'Release prep'");
  assert.equal(commandFor("codex", "codex --full-auto", { resume: true, resumeName: "It's ready" }), "codex --full-auto resume 'It'\\''s ready'");
});

test("session names are safe for terminal commands and Codex waits for its composer", () => {
  assert.equal(normalizeSessionName("  release\n\u0000 prep  "), "release prep");
  assert.equal(codexReadyForRename("OpenAI Codex is loading"), false);
  assert.equal(codexReadyForRename("\x1b[1mOpenAI Codex\x1b[0m\r\nTip: ready"), true);
});
