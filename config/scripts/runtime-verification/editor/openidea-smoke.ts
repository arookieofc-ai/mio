import { verifyProjectRuns } from './openidea-run-smoke'
import { verifyDebugChannel } from './openidea-debug-smoke'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import type { OpenIdeaDocuments } from '../../../../src/main/editor/openidea/openidea-documents'
import { acquireOpenIdeaProject } from '../../../../src/main/editor/openidea/openidea-project'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type { WorkspaceEdit } from '../../../../src/main/editor/openidea/openidea-workspace-edit'
import {
  configuredOpenIdeaServer,
  type startOpenIdeaServer
} from '../../../../src/main/editor/openidea/openidea-server'

async function verifyPythonMoveDrafts(
  root: string,
  server: ReturnType<typeof startOpenIdeaServer>,
  documents: OpenIdeaDocuments
): Promise<void> {
  const module = join(root, 'bird.py')
  const added = join(root, 'added.py')
  const removed = join(root, 'removed.py')
  const saved = join(root, 'saved.py')
  const original = 'flag = True\n'
  const imported = 'from bird import value\n'
  await Promise.all([
    writeFile(module, 'value = 42\n'),
    writeFile(added, original),
    writeFile(removed, imported),
    writeFile(saved, imported)
  ])
  for (const [path, text] of [
    [added, `# 🐋\n${imported}`],
    [removed, original]
  ]) {
    const opened = await documents.run(server, path, { kind: 'open', text })
    assert.equal(opened.kind, 'opened')
  }
  const { edit } = await server.invoke<{ edit: WorkspaceEdit }>('refactor_file_move_edits', {
    moves: [{ from: module, to: join(root, 'wing.py') }],
    request: 3
  })
  const files = edit.files.flatMap((f) =>
    f.kind === 'edit' ? [{ ...f, path: basename(f.path) }] : []
  )
  assert.deepEqual(files.map((f) => f.path).sort(), ['added.py', 'saved.py'])
  assert.deepEqual(files.find((f) => f.path === 'added.py')?.edits, [
    {
      range: { start: { line: 1, col: 5 }, end: { line: 1, col: 9 } },
      new_text: 'wing'
    }
  ])
  assert.equal(await readFile(added, 'utf8'), original)
  assert.equal(await readFile(removed, 'utf8'), imported)
}

async function verify(): Promise<void> {
  const binary = await configuredOpenIdeaServer()
  const python = process.env.OPENIDEA_SMOKE_PYTHON
  if (!binary || !python) {
    throw new Error(
      'Set MIO_OPENIDEA_SERVER and OPENIDEA_SMOKE_PYTHON to the server and a Python interpreter with debugpy.'
    )
  }
  const root = await mkdtemp(join(tmpdir(), 'mio ide smoke '))
  const source = join(root, 'main.ts')
  const program = join(root, 'example.py')
  const original = 'export const example = 1\n'
  process.env.MIO_BACKGROUND_LAUNCH = '1'
  let held: Awaited<ReturnType<typeof acquireOpenIdeaProject>> | undefined
  try {
    await Promise.all([
      writeFile(join(root, 'tsconfig.json'), '{"include":["*.ts"]}'),
      writeFile(source, original),
      writeFile(join(root, 'types.ts'), 'export interface Marker { value: number }\n'),
      writeFile(program, 'value = 40\nvalue += 2\nprint(value)\n')
    ])
    const owner = { root, worktreeId: 'folder:editor', caller: 'smoke-device', inheritTrust: true }
    held = await acquireOpenIdeaProject(binary, owner)
    const {
      server,
      project: { documents }
    } = held
    const isolated = await acquireOpenIdeaProject(binary, { ...owner, inheritTrust: false })
    try {
      const status = await isolated.server.invoke<{ trusted: boolean }>('project_trust_status', {
        path: root
      })
      assert.equal(status.trusted, false)
    } finally {
      isolated.server.close()
      isolated.release()
    }
    const draft = 'const label = "🍀中文";\nconst probe = { oldMember: true };\nprobe.'
    const views = await Promise.all(
      [0, 1].map(() => documents.run(server, source, { kind: 'open', text: draft }))
    )
    const [first, second] = views
    assert.ok(first.kind === 'opened' && second.kind === 'opened')
    const start = draft.indexOf('oldMember')
    const changes = [{ from: start, to: start + 'oldMember'.length, insert: 'unsavedOnly' }]
    const updated = await documents.run(server, source, {
      kind: 'edit',
      handle: first.handle,
      version: first.version,
      changes
    })
    assert.equal(updated.kind, 'updated')
    const current = draft.replace('oldMember', 'unsavedOnly')
    const stale = await documents.run(server, source, {
      kind: 'edit',
      handle: second.handle,
      version: second.version,
      changes
    })
    assert.deepEqual(stale, { kind: 'conflict', version: updated.version, text: current })
    await documents.run(server, source, { kind: 'close', handle: first.handle })
    const pos = { line: 2, col: 6 }
    const list = await documents.run(server, source, {
      kind: 'complete',
      handle: second.handle,
      version: updated.version,
      pos,
      trigger: '.'
    })
    assert.ok(
      list.kind === 'completion' && list.items.some((item) => item.label === 'unsavedOnly'),
      'missing draft member after closing first view'
    )
    const withImport = 'const marker: import("./types").Marker = { value: 2 }'
    const edited = await documents.run(server, source, {
      kind: 'edit',
      handle: second.handle,
      version: updated.version,
      changes: [{ from: 0, to: current.length, insert: withImport }]
    })
    assert.ok(edited.kind === 'updated')
    const ready = AbortSignal.timeout(20_000)
    while (true) {
      const hover = await documents.run(server, source, {
        kind: 'hover',
        handle: second.handle,
        version: edited.version,
        pos: { line: 0, col: withImport.indexOf('Marker') + 1 }
      })
      if (hover.kind === 'hover' && hover.hover?.contents.value.includes('Marker')) {
        break
      }
      await delay(150, undefined, { signal: ready })
    }
    for (const action of ['definition', 'references'] as const) {
      const found = await documents.run(server, source, {
        kind: 'navigate',
        action,
        handle: second.handle,
        version: edited.version,
        pos: { line: 0, col: withImport.indexOf('Marker') + 1 }
      })
      assert.ok(
        found.kind === 'locations' &&
          found.items.some((item) => item.path.endsWith('types.ts') && item.range.start.col === 17),
        action
      )
      if (action === 'references') {
        assert.ok(
          found.items.some(
            (item) =>
              item.path.endsWith('main.ts') && item.range.start.col === withImport.indexOf('Marker')
          )
        )
      }
    }
    const outline = await documents.run(server, source, {
      kind: 'outline',
      handle: second.handle,
      version: edited.version
    })
    assert.ok(
      outline.kind === 'outline' &&
        outline.items.some((item) => item.name === 'marker' && item.selection_range.start.col === 6)
    )
    const rename = {
      kind: 'previewRename',
      pos: { line: 0, col: withImport.indexOf('Marker') + 1 },
      newName: 'DraftMarker',
      handle: second.handle,
      version: edited.version
    } as const
    const firstRename = await documents.run(server, source, rename)
    assert.ok(firstRename.kind === 'renamePreview')
    assert.deepEqual(firstRename.files.map((f) => f.path).sort(), ['main.ts', 'types.ts'])
    const types = join(root, 'types.ts')
    const originalType = await readFile(types, 'utf8')
    // A change outside the IDE between preview and apply must preserve both files.
    await writeFile(types, `${originalType}// concurrent edit\n`)
    const apply = {
      kind: 'applyRename',
      handle: second.handle,
      version: edited.version,
      ticket: firstRename.ticket
    } as const
    await assert.rejects(documents.run(server, source, apply), /changed|stale|preview|out of sync/i)
    assert.equal(await readFile(types, 'utf8'), `${originalType}// concurrent edit\n`)
    assert.equal(await readFile(source, 'utf8'), original)
    const fresh = await documents.run(server, source, rename)
    assert.ok(fresh.kind === 'renamePreview' && fresh.ticket !== firstRename.ticket)
    const commit = { ...apply, ticket: fresh.ticket, drafts: [second.handle] }
    assert.deepEqual(await documents.run(server, source, commit, 'another-workspace'), {
      kind: 'expired'
    })
    assert.deepEqual(await documents.run(server, source, commit), { kind: 'renameApplied' })
    assert.deepEqual(await documents.run(server, source, commit), { kind: 'renameApplied' })
    assert.deepEqual(
      await documents.run(server, source, {
        kind: 'renameDraft',
        handle: second.handle,
        draft: second.handle,
        ticket: fresh.ticket,
        offset: 0
      }),
      {
        kind: 'renameDraft',
        text: withImport.replace('Marker', 'DraftMarker'),
        remaining: false
      }
    )
    assert.equal(
      await readFile(types, 'utf8'),
      `${originalType.replace('Marker', 'DraftMarker')}// concurrent edit\n`
    )
    assert.equal(await readFile(source, 'utf8'), original)
    const after = await documents.run(server, source, {
      kind: 'outline',
      handle: second.handle,
      version: edited.version
    })
    assert.ok(
      after.kind === 'conflict' && after.text === withImport.replace('Marker', 'DraftMarker')
    )
    const undo = {
      kind: 'undoWorkspaceEdit' as const,
      handle: second.handle,
      ticket: fresh.ticket,
      drafts: [second.handle]
    }
    assert.deepEqual(await documents.run(server, source, undo, 'another-workspace'), {
      kind: 'expired'
    })
    const restored = await documents.run(server, source, undo)
    assert.deepEqual(restored, { kind: 'workspaceEditStatus', phase: 'undone', canUndo: false })
    assert.deepEqual(await documents.run(server, source, undo), restored)
    assert.equal(await readFile(types, 'utf8'), `${originalType}// concurrent edit\n`)
    const restoredDraft = await documents.run(server, source, {
      kind: 'workspaceEditDraft',
      handle: second.handle,
      ticket: fresh.ticket,
      draft: second.handle,
      offset: 0
    })
    assert.deepEqual(restoredDraft, {
      kind: 'workspaceEditDraft',
      text: withImport,
      remaining: false
    })
    await documents.run(server, source, { kind: 'close', handle: second.handle })
    assert.deepEqual(
      await documents.run(server, source, { kind: 'renew', handle: second.handle }),
      { kind: 'expired' }
    )
    const items = await server.invoke<{ label: string }[]>('lsp_snapshot_completion', {
      path: source,
      pos,
      text: current,
      request: 2
    })
    assert.ok(
      items.some((item) => item.label === 'unsavedOnly'),
      'missing snapshot member'
    )
    assert.equal(await readFile(source, 'utf8'), original)

    await verifyPythonMoveDrafts(root, server, documents)
    await verifyDebugChannel(binary, root, program, python)
    await verifyProjectRuns(binary, root)
    console.log(
      'Verified project run ownership, idempotent launch, live output, stop and test failure navigation, split-view draft completion, cross-file definition and references, transactional rename and draft recovery, Python module move previews from unsaved imports, debug ownership, event replay, stepping and evaluation.'
    )
  } finally {
    held?.server.close()
    held?.release()
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}

void verify().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
