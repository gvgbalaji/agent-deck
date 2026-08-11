# Agent Deck

A local desktop cockpit for working across many Git repositories with interactive Codex or Claude CLI sessions.

It gives every repository its own named terminal, supports live keystroke broadcasting, and saves named Codex or Claude conversations for later resumption. Sessions launch through Linux `script`, which supplies a pseudo-terminal so interactive agent CLIs behave as terminals rather than as one-shot subprocesses.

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
3. A named launch is automatically stored under **Saved launches**, including its repositories, agent type, custom command, and conversation names. This works for both single- and multi-repository launches. Multi-repository conversations receive a repository suffix so every name is unique.
4. Click a saved launch later to continue each conversation from where you left it. Agent Deck uses `codex resume '<name>'` for Codex and `claude --resume '<name>'` for Claude; no Codex or Claude conversation ID is stored or used.
5. You can also use the `+` beside **Saved launches** to save the currently visible terminals as a relaunchable set.

Claude receives its name through `--name` when first launched. Codex currently exposes naming inside its interactive UI, so Agent Deck automatically runs Codex's supported `/rename <name>` command as soon as the new terminal is ready. Saved launches created by an older Agent Deck build are started once with a real CLI name, then become resumable on later opens.

## Keyboard and window controls

- Press `Ctrl+B` or click **Broadcast keys** to send every raw keystroke from the focused terminal to every visible terminal. This includes Enter, arrow keys, control keys, and pasted text. The orange state indicates that live broadcasting is active.
- Press `Ctrl+Tab` to focus the next terminal, or `Ctrl+Shift+Tab` to move backward.
- Press `Ctrl+1` or click **Sidebar** to collapse or expand the repository menu.
- Drag a terminal's dotted grip to reorder it. Drag its bottom-right corner to resize it. The grid automatically reflows terminals without overlaps; click **Tile** to restore equal-sized tiles.

You need the desired CLI (`codex` and/or `claude`) installed and authenticated in your shell. The app never sends prompts to a server itself; it starts your local CLI in the selected repository.
