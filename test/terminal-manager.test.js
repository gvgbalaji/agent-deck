"use strict";

const assert = require("node:assert/strict");
const os = require("node:os");
const test = require("node:test");
const { TerminalManager, shellQuote } = require("../electron/terminal-manager");

test("a pseudo-terminal accepts input after launch, as broadcast sessions do", async () => {
  const output = [];
  let exited;
  const manager = new TerminalManager(
    (_sessionId, data) => output.push(data),
    () => { exited?.(); },
  );
  manager.start({ id: "broadcast-target", repoPath: os.tmpdir(), agent: "shell", command: "sh" });
  assert.equal(manager.isRunning("broadcast-target"), true);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(manager.input("broadcast-target", "printf 'broadcast-ok\\n'\r"), true);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for terminal output: ${output.join("")}`)), 2500);
    const check = setInterval(() => {
      if (output.join("").includes("broadcast-ok")) {
        clearInterval(check);
        clearTimeout(timer);
        resolve();
      }
    }, 25);
  });
  manager.input("broadcast-target", "exit\r");
  await new Promise((resolve) => { exited = resolve; });
  assert.equal(manager.isRunning("broadcast-target"), false);
  assert.match(output.join(""), /broadcast-ok/);
});

test("sessions establish a readable terminal size before starting an agent", async () => {
  const output = [];
  let exited;
  const manager = new TerminalManager(
    (_sessionId, data) => output.push(data),
    () => { exited?.(); },
  );
  const exit = new Promise((resolve) => { exited = resolve; });
  manager.start({ id: "terminal-size", repoPath: os.tmpdir(), agent: "shell", command: "stty size" });
  await exit;
  assert.match(output.join(""), /36\s+120/);
});

test("raw arrow-key escape sequences reach the pseudo-terminal unchanged", async () => {
  const output = [];
  let exited;
  const manager = new TerminalManager(
    (_sessionId, data) => output.push(data),
    () => { exited?.(); },
  );
  const exit = new Promise((resolve) => { exited = resolve; });
  manager.start({ id: "arrow-key", repoPath: os.tmpdir(), agent: "shell", command: "od -An -tx1 -N3" });
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(manager.input("arrow-key", "\x1b[A\r"), true);
  await exit;
  assert.match(output.join(""), /1b\s+5b\s+41/i);
});

test("a new named Codex terminal receives the supported inline rename command", async () => {
  const output = [];
  let exited;
  const manager = new TerminalManager(
    (_sessionId, data) => output.push(data),
    () => { exited?.(); },
  );
  const fakeCodex = "printf 'OpenAI Codex\\nTip: ready\\n'; IFS= read -r value; printf 'received:%s\\n' \"$value\"";
  const exit = new Promise((resolve) => { exited = resolve; });
  manager.start({
    id: "codex-rename",
    repoPath: os.tmpdir(),
    agent: "codex",
    command: `sh -c ${shellQuote(fakeCodex)}`,
    resumeName: "Release prep",
  });
  await exit;
  assert.match(output.join(""), /received:\/rename Release prep/);
});
