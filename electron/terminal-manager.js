"use strict";

const { spawn } = require("node:child_process");
const crypto = require("node:crypto");

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function commandFor(agent, customCommand) {
  if (customCommand?.trim()) return customCommand.trim();
  if (agent === "claude") return "claude";
  if (agent === "shell") return process.env.SHELL || "/bin/zsh";
  return "codex";
}

class TerminalManager {
  constructor(onData, onExit) {
    this.running = new Map();
    this.onData = onData;
    this.onExit = onExit;
  }

  start(session) {
    this.stop(session.id);
    const program = commandFor(session.agent, session.command);
    // `script` creates a PTY, but when Electron launches it there is no
    // inherited terminal size. GNU script consequently starts at 1 column,
    // making full-screen CLIs render one character per line. Establish a
    // usable baseline before exec'ing Codex/Claude inside the PTY.
    const ptyCommand = `stty cols 120 rows 36; exec ${program}`;
    const id = session.id || crypto.randomUUID();
    const child = spawn("script", ["-qefc", ptyCommand, "/dev/null"], {
      cwd: session.repoPath,
      env: { ...process.env, TERM: "xterm-256color", COLORTERM: "truecolor" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const forward = (chunk) => this.onData(id, chunk.toString("utf8"));
    child.stdout.on("data", forward);
    child.stderr.on("data", forward);
    child.on("error", (error) => this.onData(id, `\r\n[Agent Deck could not start this session: ${error.message}]\r\n`));
    child.on("exit", (code, signal) => {
      if (this.running.get(id)?.child === child) this.running.delete(id);
      this.onExit(id, code, signal);
    });
    this.running.set(id, { child, startedAt: Date.now() });
    return { ...session, id, status: "running", startedAt: Date.now() };
  }

  input(id, data) {
    const terminal = this.running.get(id);
    if (!terminal || terminal.child.stdin.destroyed) return false;
    terminal.child.stdin.write(data);
    return true;
  }

  isRunning(id) {
    return this.running.has(id);
  }

  stop(id) {
    const terminal = this.running.get(id);
    if (!terminal) return false;
    terminal.child.kill("SIGTERM");
    const fallback = setTimeout(() => terminal.child.kill("SIGKILL"), 1800);
    terminal.child.once("exit", () => clearTimeout(fallback));
    return true;
  }

  stopAll() {
    for (const id of this.running.keys()) this.stop(id);
  }
}

module.exports = { TerminalManager, commandFor, shellQuote };
