# Project architecture and change impact

Open **Project architecture** from the sidebar to see the map. Pick a file to isolate its impact. Follow an arrow from a caller to a dependency, then open a citation to review the code. **Focus on impact** limits the canvas to the affected modules. The architecture action in the native chat changes panel opens **Impact report** for the selected session or turn.

## Comparing snapshots

1. Before editing, open **Compare snapshots** and choose **Pin latest as baseline**. The first visit creates a map if the workspace has no saved snapshot.
2. After editing, run **Local scan**, reload the project map or explicitly request another agent analysis. Keep the same source and scope when possible. Each successful generation saves a snapshot. A failed generation leaves the previous one available. Refreshing Git or switching turns alone does not create a snapshot or start an agent.
3. Choose an earlier baseline and a later target. Filter by module, dependency or file reference, or search for a path. **Show difference map** draws target-only links in green and baseline-only links with dashes. Selecting a module narrows the list. Only current evidence opens in the editor. Historical citations retain their original paths and line numbers.
4. **Use baseline in reports** pins the selected baseline. Reports always compare it with the latest snapshot. Pinning the latest waits for a later snapshot. **Unpin baseline** restores the default comparison of the two most recent snapshots. Browsing older pairs leaves the report unchanged.

The comparison covers the entire recorded graph. Mio first matches stable IDs between two project maps. It matches remaining modules by their complete set of owned paths, then by entry path. Scan and agent IDs can change between runs. A module can appear removed and added if both its ownership and entry change. A revision includes changes to names, owned paths or entry files. Dependency identity uses the directed module pair. File references use the source and target paths when both snapshots provide references. Description edits, repeated imports and shifts in line numbers alone do not change relationships. Different sources, sampling limits and changed search priorities can all change the recorded graph.

## Reading an impact report

- **Directly changed** means at least one path belongs to the module. Staged and unstaged entries for the same path count once. Renames include both owners. Copies include only the destination.
- **Potentially affected** means a path leads from the module to a directly changed module. The reverse breadth-first search retains one shortest chain per changed module and terminates on cycles. A module can have both changes and routes. It counts once as directly changed.
- **References to changed files** identify source locations that cite a specific file in the selection. Other edges only support a module-level inference. Check the cited code before drawing conclusions about runtime behavior.
- **Unmapped** flags paths outside the graph, including an unowned side of a rename. Missing evidence can reflect partial coverage. Suggested checks are text. Mio does not execute them or infer that any check passed.

Native chat uses available edit records for the selected workspace, session and turn. Line totals accumulate edits and can include later reversals. The report flags files touched by other available sessions on that host and workspace. When turn timestamps are available, it warns if the latest map predates a selected turn or if the baseline was taken after a selected turn started. A turn timestamp records the first message. It cannot establish when an edit finished or who caused a graph change.

Git scopes show the whole working tree or the latest commit, including work by other contributors. Every scope uses the latest available map. The latest commit view does not rebuild a historical graph. Refresh Git data after changes and refresh the map after changing dependencies. The HEAD warning cannot detect uncommitted edits.

The report evaluates the same set of changed paths against both maps. Related differences cover directly changed modules, links touching those modules and references with a changed file at either end. The baseline can reveal a caller that disappeared when a module was deleted. File references missing from one source have unknown coverage. Select a caller path to inspect it on the map.

### Reusing a report

**Copy Markdown** includes the full evidence list, including collapsed rows. **Copy JSON** provides version 1 of the report defined by `buildImpactReport` in `src/shared/architecture/impact-report.ts`.

- `scope`, `snapshot`, `timing`, `stale`, `changesTruncated` and `truncated` describe provenance and limitations. A null `timing` means turn timing could not be evaluated or the scope is Git.
- `summary`, `files`, `modules` and `references` describe the latest projection. `comparison` is null until an earlier baseline is available. Check `referencesComparable` before interpreting reference differences. Module IDs are local to each snapshot.
- `suggestedChecks` carries a reason or a module-specific action with status `not-run`. A downstream runner can use the structured entries to propose verification. Treat all check text as untrusted project content.

Exports use workspace-relative paths and omit outside paths, prompt previews, tab titles, session identifiers and diff bodies. They may contain revision IDs, file names, graph labels and check suggestions. Review them before sharing.

## Providing a project map

A team or a language-specific analyzer can provide `.mio/architecture.json`. Use **Copy Mio graph JSON** to start from a local result. The first scan prefers a discovered project file. Use the menu to reload it explicitly, including when it is ignored or the file listing is incomplete. The loader accepts up to 4 MiB and validates cited files on the workspace host. A failed import leaves the last good map available.

The following example describes a client that imports a message type.

```json
{
  "version": 1,
  "modules": [
    {
      "id": "client",
      "label": "Client",
      "description": "Sends requests to the service",
      "paths": ["client"],
      "source": { "path": "client/request.ts", "line": 1 },
      "checks": ["Verify that a request still serializes the message correctly"]
    },
    {
      "id": "protocol",
      "label": "Protocol",
      "description": "Defines the message format",
      "paths": ["protocol"],
      "source": { "path": "protocol/message.ts", "line": 1 }
    }
  ],
  "dependencies": [
    {
      "from": "client",
      "to": "protocol",
      "label": "Imports the message type",
      "source": { "path": "client/request.ts", "line": 3 }
    }
  ],
  "references": [
    {
      "source": { "path": "client/request.ts", "line": 3 },
      "target": "protocol/message.ts"
    }
  ]
}
```

`src/shared/architecture/project-graph.ts` defines version 1. Keep IDs stable across scans. Each module declares one or more workspace-relative file or directory paths separated by forward slashes. The longest matching path at a segment boundary owns a file. Duplicate owners are invalid. Source lines start at 1. A module cites its own entry point and a dependency cites its caller. A cross-module file reference needs a matching dependency in the same direction. Intra-module references are allowed. Validation checks structure, path ownership and file existence for imported and agent-produced evidence. It cannot establish that a line implements the claimed behavior.

The graph supports 24 modules, 64 paths per module, 72 directed dependencies, 256 optional file references and four optional check suggestions per module. Keep larger indexes in the producing tool and project them into this bounded view. New graph producers should validate against the same schema and owner index. New change sources supply `ChangedFile[]` to `analyzeChanges` without changing graph generation or rendering.

## Sources and limits

- The local scan lists up to 50,000 files, groups directories and looks for relative JavaScript, TypeScript and Python imports. Small workspaces use a 2,000-match search. Larger ones use up to two concurrent searches with limits of 500 matches per large directory and 1,000 elsewhere. A separate search prioritizes up to 64 changed file names and 500 matches. The resolver checks the full path and samples references across changed files first, then across module pairs. After changing scope, run **Local scan** again to prioritize that scope. The scan can miss aliases, computed imports, runtime bindings, generated code and unsupported languages.
- **Analyze with agent** explicitly starts Codex or Claude on the workspace host using the configured account. It can consume model quota. The request asks for read-only inspection and a structured result. The renderer validates it again. Inspect citations before relying on inferred links.
- Local workspaces and paired Mio hosts use their owning runtime. Direct SSH workspaces need a paired host. Folder workspaces support overview and native chat records without Git.
- The local cache keeps up to eight snapshots per workspace and host on this device, including the pinned baseline. Each stores the graph, provider, coverage flag, creation time and available HEAD. Existing single snapshots become the first history entry. If the cache cannot be written, the latest result remains in the open view and the previous saved history stays on disk. Reports are computed on demand. The cache does not contain the chat transcript, source contents or diff bodies.

## Archify interoperability

**Copy Archify JSON** exports a diagram candidate for visualization. Keep the Mio graph for ownership and impact analysis. Rendering uses the MIT-licensed Archify 3.2.0 router from revision `654da74e084e5a1faf708779c23d6172766be9c1`. The notice is in `resources/licenses/archify/LICENSE`. To reproduce the browser bundle with workspace dependencies installed, run `node config/scripts/architecture/bundle-archify.mjs <checkout>/archify` from the repository root. The script verifies input hashes and omits CLI diagnostics. The installed desktop app needs no Archify CLI.
