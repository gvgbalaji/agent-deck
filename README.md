# Agent Deck

A local desktop cockpit for working across many Git repositories with interactive Codex or Claude CLI sessions.

It gives every repository its own named terminal, supports live keystroke broadcasting, and saves named launch configurations for reliable relaunching. Sessions launch through Linux `script`, which supplies a pseudo-terminal so interactive agent CLIs behave as terminals rather than as one-shot subprocesses.

## Run it

```sh
cd /home/gv/projects/agent-deck
npm install
npm start
```

The first scan automatically finds Git repositories directly under `/home/gv/projects`. Use the `+` beside **Repositories** to add another repo or a directory containing repositories.

## How it works

1. Select one or more repositories.
2. Pick Codex, Claude, or a normal shell, optionally enter a session name, and click **Launch agents**.
3. A named launch is automatically stored under **Saved launches**, including its repositories, agent type, custom command, and terminal names. This works for both single- and multi-repository launches.
4. Click a saved launch later to start its stopped sessions. If its old session records were archived, Agent Deck recreates them from the saved launch configuration.
5. You can also use the `+` beside **Saved launches** to save the currently visible terminals as a relaunchable set.

## Keyboard and window controls

- Press `Ctrl+B` or click **Broadcast keys** to send every raw keystroke from the focused terminal to every visible terminal. This includes Enter, arrow keys, control keys, and pasted text. The orange state indicates that live broadcasting is active.
- Press `Ctrl+Tab` to focus the next terminal, or `Ctrl+Shift+Tab` to move backward.
- Press `Ctrl+1` or click **Sidebar** to collapse or expand the repository menu.
- Drag a terminal's dotted grip to reorder it. Drag its bottom-right corner to resize it. The grid automatically reflows terminals without overlaps; click **Tile** to restore equal-sized tiles.

You need the desired CLI (`codex` and/or `claude`) installed and authenticated in your shell. The app never sends prompts to a server itself; it starts your local CLI in the selected repository.
