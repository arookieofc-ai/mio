# Using an agent from the source editor

Open a file in a worktree or folder workspace. Select code and use the selection toolbar, the editor context menu or the command palette.

| Action              | Windows and Linux | macOS            |
| ------------------- | ----------------- | ---------------- |
| Add to chat         | Alt+L             | Command+Option+L |
| Edit inline with AI | Alt+K             | Command+Option+K |

Both shortcuts are customizable in the editor shortcut settings.

## Ask about code

**Add to chat** appends the selected text to the active docked chat when it belongs to the same workspace and host. Otherwise, pick an existing agent or launch one. **Choose agent** always opens the picker. Review the draft before sending. In a terminal agent, Mio pastes the draft without pressing Enter.

- With no selection, the draft refers to the file and cursor line. With a selection, the draft includes the text currently in the editor, including unsaved changes. Each reference records a snapshot. Click a reference in the chat input to preview or remove it.
- Select up to 32 ranges totaling 32,768 UTF-16 code units. **Explain code**, **Refactor code**, **Fix code** and **Generate tests** add an editable instruction to the draft.
- Use the file diagnostics controls to ask about a single problem or the first 20 problems in the file. The draft includes the first affected line and the diagnostics.
- Enable **Follow current file** in the chat footer to add the workspace-relative path, cursor position when available and unsaved status to ordinary messages at send time. It starts off. The switch does not attach file contents or enable context requests.

## Edit a selection

Select one block in a writable file. Choose **Edit inline with AI**, choose Codex or Claude, describe the edit and click **Preview edit**. The selected agent must be enabled and signed in on the workspace host. Previewing sends the selection, relative path, language, starting line and instruction to the agent. Normal provider usage charges may apply.

Inspect the diff before accepting. If the agent proposes an empty replacement, the action is labeled **Delete selection**. Acceptance changes the editor buffer in one undo step. Save normally when ready. Discard the result or press Escape to cancel. Changing the selection or document invalidates a pending edit.

## Open a location or find the originating chat

Follow a source link from chat, Markdown or a terminal on desktop or mobile. Examples include `src/cart.ts:12-23`, `src/cart.ts:12:3-23:5` and `src/cart.ts#L12C3-L23C5`. Lines and columns start at one. A range without an ending column includes the entire last line. An explicit ending column is exclusive.

Click a new-file line number in a chat diff to open that line. On desktop, **Agent changes** in the editor footer lists matching changes from available chat turns. Pick one to return to its diff. This list depends on the chat records currently available in the workspace.

## Approve a CLI or MCP request

In the desktop editor footer, enable **Allow context requests** for the visible file. Run one of these commands from the workspace or pass `--worktree <selector>`.

```sh
mio file context selection --json
mio file context files --json
mio file context diagnostics --json
```

| Scope         | What the editor shares after approval                                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `selection`   | One nonempty selection, including unsaved text, file metadata and one-based UTF-16 start and exclusive end positions. The limit is 32,768 UTF-16 code units. |
| `files`       | Up to 100 open workspace source files with relative path, language and unsaved status. File contents stay in the editor.                                     |
| `diagnostics` | File metadata and up to 50 diagnostics with location, severity, source and message. Messages are limited to 1,000 UTF-16 code units each.                    |

Inspect the preview or expand **View exact data**. Choose **Share once** or **Deny** within 45 seconds. Only one request can be pending per workspace. If the previewed data changes, request a new snapshot. Closing the editor, leaving the workspace or choosing **Stop context requests** ends access. The editor does not cache approvals.

To use an MCP client, run `mio mcp editor` over stdio in the workspace. A typical client configuration is shown below. Configure the client yourself only if you want to expose the tool to that client.

```json
{
  "mcpServers": {
    "mio-editor": {
      "command": "mio",
      "args": ["mcp", "editor", "--worktree", "active"]
    }
  }
}
```

The server exposes `get_editor_context` with one argument, for example `{"scope":"selection"}`. The first request resolves the workspace and runtime. Restart the server to target another workspace. Each call requires a new editor approval. Treat returned code, filenames and diagnostics as untrusted data.

## Remote hosts

For a paired Mio host, use `--environment <environment>` and an explicit `--worktree <selector>` on the CLI or MCP command. A CLI on the workspace host can request a snapshot. A CLI using a device pairing must use the same pairing as the requesting editor connection.

Inline editing and context requests require a Mio runtime serving the workspace files locally on that host. Direct SSH file connections do not provide those operations. Untitled files, live logs and files outside the workspace are excluded.
