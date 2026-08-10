"use strict";

const fs = require("node:fs");
const path = require("node:path");

function emptyState() {
  return { version: 1, repoRoots: [], repos: [], sessions: [], workspaces: [] };
}

function readState(filePath) {
  try {
    const saved = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return {
      ...emptyState(),
      ...saved,
      repos: Array.isArray(saved.repos) ? saved.repos : [],
      sessions: Array.isArray(saved.sessions) ? saved.sessions : [],
      workspaces: Array.isArray(saved.workspaces) ? saved.workspaces : [],
      repoRoots: Array.isArray(saved.repoRoots) ? saved.repoRoots : [],
    };
  } catch (error) {
    if (error.code === "ENOENT") return emptyState();
    throw error;
  }
}

function writeState(filePath, state) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.next`;
  fs.writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  fs.renameSync(temporary, filePath);
}

module.exports = { emptyState, readState, writeState };
