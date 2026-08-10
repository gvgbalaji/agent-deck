"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { emptyState, readState, writeState } = require("../electron/store");
const { commandFor } = require("../electron/terminal-manager");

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

test("agent commands use the expected friendly defaults", () => {
  assert.equal(commandFor("codex"), "codex");
  assert.equal(commandFor("claude"), "claude");
  assert.equal(commandFor("shell"), process.env.SHELL || "/bin/zsh");
  assert.equal(commandFor("codex", "codex --full-auto"), "codex --full-auto");
});
