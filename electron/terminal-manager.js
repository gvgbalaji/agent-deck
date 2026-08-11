"use strict";

const { spawn } = require("node:child_process");
const crypto = require("node:crypto");

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function normalizeSessionName(value) {
  return String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

function stripTerminalCodes(value) {
  return String(value)
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/\x1b\][^\u0007]*(?:\u0007|\x1b\\)/g, "");
}

function codexReadyForRename(value) {
  const output = stripTerminalCodes(value);
  return output.includes("OpenAI Codex") && (output.includes("Tip:") || output.includes("›"));
}

function commandFor(agent, customCommand, { resume = false, resumeName = "" } = {}) {
  const baseCommand = customCommand?.trim()
    || (agent === "claude" ? "claude" : agent === "shell" ? process.env.SHELL || "/bin/zsh" : "codex");
  const name = normalizeSessionName(resumeName);
  if (!name || agent === "shell") return baseCommand;
  if (agent === "claude") return `${baseCommand} ${resume ? "--resume" : "--name"} ${shellQuote(name)}`;
  if (agent === "codex" && resume) return `${baseCommand} resume ${shellQuote(name)}`;
  return baseCommand;
}

class TerminalManager {
  constructor(onData, onExit) {
    this.running = new Map();
    this.onData = onData;
    this.onExit = onExit;
  }

  start(session, { resume = false } = {}) {
    this.stop(session.id);
    const resumeName = normalizeSessionName(session.resumeName);
    const program = commandFor(session.agent, session.command, { resume, resumeName });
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
    const shouldNameCodex = session.agent === "codex" && resumeName && !resume;
    let startupOutput = "";
    let renameSent = false;
    let renameTimer;
    const forward = (chunk) => {
      const output = chunk.toString("utf8");
      this.onData(id, output);
      if (!shouldNameCodex || renameSent) return;
      startupOutput = `${startupOutput}${output}`.slice(-30000);
      if (!codexReadyForRename(startupOutput)) return;
      renameSent = true;
      // Let the composer finish painting before using Codex's supported
      // inline `/rename <name>` command.
      renameTimer = setTimeout(() => {
        if (child.stdin.destroyed || !this.running.has(id)) return;
        child.stdin.write(`/rename ${resumeName}\r`);
      }, 250);
    };
    child.stdout.on("data", forward);
    child.stderr.on("data", forward);
    child.on("error", (error) => this.onData(id, `\r\n[Agent Deck could not start this session: ${error.message}]\r\n`));
    child.on("exit", (code, signal) => {
      clearTimeout(renameTimer);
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

module.exports = { TerminalManager, codexReadyForRename, commandFor, normalizeSessionName, shellQuote, stripTerminalCodes };
