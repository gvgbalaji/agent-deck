# Agent Deck

A local desktop cockpit for working across many Git repositories with interactive Codex or Claude CLI sessions.

It gives every repository its own named terminal, lets you select a subset of sessions for a broadcast prompt, and saves named workspaces for fast retrieval. Sessions launch through Linux `script`, which supplies a pseudo-terminal so interactive agent CLIs behave as terminals rather than as one-shot subprocesses.

## Run it

```sh
cd /home/gv/projects/agent-deck
npm install
npm start
```

The first scan automatically finds Git repositories directly under `/home/gv/projects`. Use the `+` beside **Repositories** to add another repo or a directory containing repositories.

## How it works

1. Select one or more repositories.
2. Pick Codex, Claude, or a normal shell and click **Launch agents**.
3. Use the checkmark on each terminal to arm it for the Broadcast lane.
4. Enter a prompt in Broadcast lane and press `Enter` to deliver it—with Enter—to every armed terminal. Use `Shift+Enter` for a line break.
5. Save the visible deck as a named workspace. Named sessions and workspaces persist locally in Electron's app-data directory.

You need the desired CLI (`codex` and/or `claude`) installed and authenticated in your shell. The app never sends prompts to a server itself; it starts your local CLI in the selected repository.
