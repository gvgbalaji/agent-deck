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

function upsertWorkspace(workspaces, { id, name, sessionIds, launchSpecs, kind, now = Date.now() }) {
  const trimmedName = typeof name === "string" ? name.trim() : "";
  if (!trimmedName || !Array.isArray(sessionIds) || sessionIds.length === 0) return null;
  const savedSpecs = Array.isArray(launchSpecs) ? launchSpecs.map((spec) => ({ ...spec })) : null;
  const existing = workspaces.find((workspace) => workspace.name.toLowerCase() === trimmedName.toLowerCase());
  if (existing) {
    existing.sessionIds = [...sessionIds];
    if (savedSpecs) existing.launchSpecs = savedSpecs;
    existing.updatedAt = now;
    if (kind) existing.kind = kind;
    return existing;
  }
  const workspace = { id, name: trimmedName, sessionIds: [...sessionIds], createdAt: now };
  if (savedSpecs) workspace.launchSpecs = savedSpecs;
  if (kind) workspace.kind = kind;
  workspaces.push(workspace);
  return workspace;
}

module.exports = { emptyState, readState, writeState, upsertWorkspace };
