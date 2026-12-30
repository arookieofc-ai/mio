import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WorkflowStore } from './workflow-events'

describe('WorkflowStore', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('selects the rule version that was active when a run started', () => {
    const directory = mkdtempSync(join(tmpdir(), 'mio-qa-workflow-'))
    const store = new WorkflowStore(join(directory, 'workflow.sqlite'))
    const now = vi.spyOn(Date, 'now')

    try {
      now.mockReturnValueOnce(1_000)
      store.configure('automation-1', 'workspace-1', {
        cwd: directory,
        command: 'pnpm test:old',
        project: null,
        ai: false
      })
      now.mockReturnValueOnce(2_000)
      store.configure('automation-1', 'workspace-1', {
        cwd: directory,
        command: 'pnpm test:new',
        project: null,
        ai: true
      })

      expect(store.rule('automation-1', 'workspace-1', 1_500)).toMatchObject({
        command: 'pnpm test:old',
        ai: false
      })
      expect(store.rule('automation-1', 'workspace-1', 2_500)).toMatchObject({
        command: 'pnpm test:new',
        ai: true
      })
    } finally {
      store.close()
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('migrates the original single-version rule table', () => {
    const directory = mkdtempSync(join(tmpdir(), 'mio-qa-workflow-'))
    const path = join(directory, 'workflow.sqlite')
    const legacy = new DatabaseSync(path)
    legacy.exec(`
      CREATE TABLE qa_rules (
        automation TEXT, workspace TEXT, since INTEGER, rule TEXT,
        PRIMARY KEY(automation, workspace));
    `)
    legacy
      .prepare('INSERT INTO qa_rules VALUES (?,?,?,?)')
      .run('automation-1', 'workspace-1', 1_000, JSON.stringify({ command: 'legacy' }))
    legacy.close()

    const store = new WorkflowStore(path)
    try {
      expect(store.rule('automation-1', 'workspace-1', 1_500)).toMatchObject({
        command: 'legacy'
      })
    } finally {
      store.close()
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
