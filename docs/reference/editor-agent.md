# Using an agent from the source editor

Open a file in a worktree or folder workspace. Select code and use the selection toolbar, the editor context menu or the command palette.

| Action              | Windows and Linux | macOS            |
| ------------------- | ----------------- | ---------------- |
| Add to chat         | Alt+L             | Command+Option+L |
| Edit inline with AI | Alt+K             | Command+Option+K |

Both shortcuts are customizable in the editor shortcut settings.

## Ask about code

**Add to chat** appends the selected text to the active docked chat when it belongs to the same workspace and host. Otherwise, pick an existing agent or launch one. **Choose agent** always opens the picker. Review the draft before sending. In a terminal agent, Mio pastes the draft without pressing Enter.

- With no selection, the draft refers to the file and cursor line. With a selection, the draft quotes the current code, including unsaved changes. Click the reference to preview it, locate the selection in a visible editor or remove it. While the editor is open, a **Changed** indicator lets you review the difference and choose **Update reference**. Sending uses the quoted version. If the editor closes or the range disappears, the original excerpt stays in the draft.
- Select up to 32 ranges totaling 32,768 UTF-16 code units. **Explain code**, **Refactor code**, **Fix code** and **Generate tests** add an editable instruction to the draft.
- Use the file diagnostics controls to ask about a single problem or the first 20 problems in the file. The draft groups diagnostics by affected line and includes each line once.
- Click the file name in the chat footer to choose **Editor context** for that chat. It starts **Off**. **File and cursor** adds the workspace-relative path, cursor position and unsaved status when you send an ordinary message. **Selection or nearby code** also quotes one selection, or up to 16 lines and 2,048 UTF-16 code units on either side of the cursor when the selection is empty. If the editor is hidden or the selection is too large or disjoint, only the location is included. Inspect the preview in the menu or click × to turn following off.

## Edit a selection

Select one block in a writable file. Choose **Edit** in the selection toolbar, choose Codex or Claude and describe the edit. The selected agent must be enabled and signed in on the workspace host. Previewing sends the selection, relative path, language, starting line and instruction to the agent. **Nearby code** lets you inspect or turn off the surrounding context. When available, it includes up to 16 lines and 2,048 UTF-16 code units on each side and up to three enclosing declarations. Normal provider usage charges may apply.

Press Enter to preview, or Shift+Enter to start a new line. Inspect the diff and enter another instruction to refine the previous proposal. Each refinement includes the previous replacement. Escape stops generation and keeps the last preview. Press Escape when idle to discard the edit. Changing the selection or document invalidates a pending edit.

Click **Accept edit** or press Ctrl+Enter (Command+Enter on macOS) to apply the preview in one undo step. An empty replacement is labeled **Delete selection**. Save normally when ready.

## Open a location or find the originating chat

Follow a source link from chat, Markdown or a terminal on desktop or mobile. Examples include `src/cart.ts:12-23`, `src/cart.ts:12:3-23:5` and `src/cart.ts#L12C3-L23C5`. Lines and columns start at one. A range without an ending column includes the entire last line. An explicit ending column is exclusive.

Click a new-file line number in a chat diff to open that line. On desktop, **Agent changes** in the editor footer shows diffs for the current file, newest first. Expand a turn to inspect its edits, copy a patch or return to the originating chat. Longer lists can be filtered by chat, turn or prompt.

While that editor stays open, it keeps up to 12 recent previews in memory across accepted inline edits and chats closed during that time. **Local History** opens the file revisions available from the workspace host, including when there are no matching chats. File revisions can include changes from any source.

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

Inspect the preview or expand **View exact data**. Choose **Share once** or **Deny** within 45 seconds. Only one request can be pending per workspace. If the previewed data changes, request a new snapshot. Hiding or closing the editor, leaving the workspace or choosing **Stop context requests** ends access.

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

The server exposes `get_editor_context` with one argument, for example `{"scope":"selection"}`. The first request resolves the workspace and runtime. Restart the server to target another workspace. Treat returned code, filenames and diagnostics as untrusted data.

For an MCP request, you can allow this same session to read identical data for five minutes. Repeat reads do not extend the window. A different session, scope, transport or snapshot requires fresh approval. **Stop sharing with MCP** ends access immediately. Standalone CLI calls still require individual approval.

## Remote hosts

For a paired Mio host, use `--environment <environment>` and an explicit `--worktree <selector>` on the CLI or MCP command. A CLI on the workspace host can request a snapshot. A CLI using a device pairing must use the same pairing as the requesting editor connection.

Inline editing and context requests require a Mio runtime serving the workspace files locally on that host. Direct SSH file connections do not provide those operations. Untitled files, live logs and files outside the workspace are excluded.
