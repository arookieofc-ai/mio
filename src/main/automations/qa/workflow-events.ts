import type { QaRule, QaRun } from '../../../shared/automations/qa-workflow'
import SyncDatabase from '../../sqlite/sync-database'
import type { QaDatabase } from './qa-sqlite'

export type WorkflowEvent = {
  id: string
  topic: string
  runId: string
  revision: number
  at: number
}

// Consumer success acknowledges the event. Replays keep the same id.
export type WorkflowEventBus = {
  publish(event: WorkflowEvent): Promise<void>
  subscribe(group: string, handler: (event: WorkflowEvent) => Promise<void>): () => void
}

export class LocalWorkflowBus implements WorkflowEventBus {
  private readonly groups = new Map<string, (event: WorkflowEvent) => Promise<void>>()

  subscribe(group: string, handler: (event: WorkflowEvent) => Promise<void>) {
    if (this.groups.has(group)) {
      throw new Error('Duplicate workflow consumer')
    }
    this.groups.set(group, handler)
    return () => this.groups.delete(group)
  }

  async publish(event: WorkflowEvent) {
    await Promise.all(Array.from(this.groups.values(), (handler) => handler(event)))
  }
}

export class WorkflowStore {
  private readonly db: QaDatabase

  constructor(file: string) {
    this.db = new SyncDatabase(file)
    this.ensureRuleSchema()
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS qa_runs (id TEXT PRIMARY KEY, revision INTEGER, data TEXT);
      CREATE TABLE IF NOT EXISTS qa_events (
        id TEXT PRIMARY KEY, runId TEXT, revision INTEGER, topic TEXT, at INTEGER, sent INTEGER DEFAULT 0);
      CREATE INDEX IF NOT EXISTS by_run ON qa_events(runId, revision);
      CREATE INDEX IF NOT EXISTS pending ON qa_events(sent) WHERE sent=0;
    `)
  }

  private ensureRuleSchema() {
    const columns: { name?: unknown; pk?: unknown }[] = this.db
      .prepare('PRAGMA table_info(qa_rules)')
      .all()
    if (columns.length === 0) {
      this.db.exec(`
        CREATE TABLE qa_rules (
          automation TEXT, workspace TEXT, since INTEGER, rule TEXT,
          PRIMARY KEY(automation, workspace, since));
      `)
      return
    }
    const primaryKey = columns
      .filter((column) => Number(column.pk) > 0)
      .sort((left, right) => Number(left.pk) - Number(right.pk))
      .map((column) => String(column.name))
    if (primaryKey.join(',') === 'automation,workspace,since') {
      return
    }
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.exec(`
        CREATE TABLE qa_rules_v2 (
          automation TEXT, workspace TEXT, since INTEGER, rule TEXT,
          PRIMARY KEY(automation, workspace, since));
        INSERT INTO qa_rules_v2(automation,workspace,since,rule)
          SELECT automation,workspace,since,rule FROM qa_rules;
        DROP TABLE qa_rules;
        ALTER TABLE qa_rules_v2 RENAME TO qa_rules;
      `)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  close() {
    this.db.close()
  }

  rule(
    automation: string,
    workspace: string,
    started = Number.MAX_SAFE_INTEGER
  ): QaRule | undefined {
    const row = this.db
      .prepare(
        'SELECT rule FROM qa_rules WHERE automation=? AND workspace=? AND since<=? ORDER BY since DESC LIMIT 1'
      )
      .get(automation, workspace, started)
    return row && JSON.parse(String(row.rule))
  }

  configure(automation: string, workspace: string, rule?: QaRule) {
    if (rule) {
      const latest: { since?: unknown } | undefined = this.db
        .prepare('SELECT MAX(since) AS since FROM qa_rules WHERE automation=? AND workspace=?')
        .get(automation, workspace)
      const since = Math.max(
        Date.now(),
        Number.isSafeInteger(Number(latest?.since)) ? Number(latest?.since) + 1 : 0
      )
      this.db
        .prepare('INSERT OR REPLACE INTO qa_rules VALUES (?,?,?,?)')
        .run(automation, workspace, since, JSON.stringify(rule))
    } else {
      this.db
        .prepare('DELETE FROM qa_rules WHERE automation=? AND workspace=?')
        .run(automation, workspace)
    }
  }

  enabled() {
    return this.db
      .prepare('SELECT DISTINCT automation FROM qa_rules')
      .all()
      .map((row) => String(row.automation))
  }

  get(id: string): QaRun | undefined {
    const row = this.db.prepare('SELECT data FROM qa_runs WHERE id=?').get(id)
    return row && JSON.parse(String(row.data))
  }

  latest(automationId: string, workspaceId: string): QaRun | undefined {
    const row = this.db
      .prepare(
        `SELECT runs.data FROM qa_runs AS runs
         JOIN qa_events AS events ON events.runId=runs.id
         WHERE json_extract(runs.data,'$.automationId')=?
           AND json_extract(runs.data,'$.workspaceId')=?
         ORDER BY events.at DESC, events.revision DESC LIMIT 1`
      )
      .get(automationId, workspaceId)
    return row && JSON.parse(String(row.data))
  }

  waiting(): QaRun[] {
    return this.db
      .prepare(
        `SELECT data FROM qa_runs WHERE json_extract(data,'$.ticket') IS NOT NULL
         AND (json_extract(data,'$.pipeline.stages.waiting')='active'
           OR json_extract(data,'$.pipeline.stages.decision')='active')`
      )
      .all()
      .map((row) => JSON.parse(String(row.data)))
  }

  localWaiting(): QaRun[] {
    return this.db
      .prepare(`SELECT data FROM qa_runs WHERE json_extract(data,'$.rule.project') IS NULL
      AND json_extract(data,'$.pipeline.stages.waiting')='active'`)
      .all()
      .map((row) => JSON.parse(String(row.data)))
  }

  interrupted(): QaRun[] {
    return this.db
      .prepare(
        "SELECT data FROM qa_runs WHERE json_extract(data,'$.pipeline.stages.submitting')='active'"
      )
      .all()
      .map((row) => JSON.parse(String(row.data)))
  }

  busy(): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 FROM qa_runs WHERE
          json_extract(data,'$.pipeline.stages.testing')='active' OR
          json_extract(data,'$.pipeline.stages.ready')='active' OR
          json_extract(data,'$.pipeline.stages.submitting')='active' OR
          json_extract(data,'$.pipeline.stages.reconcile')='active' OR
          json_extract(data,'$.pipeline.stages.waiting')='active' OR
          json_extract(data,'$.pipeline.stages.analyzing')='active' OR
          json_extract(data,'$.pipeline.stages.decision')='active'
          LIMIT 1`
      )
      .get()
    return Boolean(row)
  }

  history(id: string) {
    return this.db
      .prepare('SELECT topic,at FROM qa_events WHERE runId=? ORDER BY revision')
      .all(id)
      .map((row) => ({ event: String(row.topic), at: Number(row.at) }))
  }

  // State and outbox share one transaction, including the optimistic revision check.
  save(run: QaRun, topic: string) {
    const next = { ...run, revision: run.revision + 1 }
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const data = JSON.stringify(next)
      const result =
        run.revision === 0
          ? this.db
              .prepare('INSERT OR IGNORE INTO qa_runs VALUES (?,?,?)')
              .run(run.id, next.revision, data)
          : this.db
              .prepare('UPDATE qa_runs SET revision=?,data=? WHERE id=? AND revision=?')
              .run(next.revision, data, run.id, run.revision)
      if (!result.changes) {
        throw new Error('Workflow changed. Refresh and try again.')
      }
      this.db
        .prepare('INSERT INTO qa_events(id,runId,revision,topic,at) VALUES(?,?,?,?,?)')
        .run(`${next.id}:${next.revision}`, next.id, next.revision, topic, Date.now())
      this.db.exec('COMMIT')
      return next
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  async flush(bus: WorkflowEventBus) {
    const rows = this.db.prepare('SELECT * FROM qa_events WHERE sent=0 ORDER BY rowid').all()
    for (const row of rows) {
      await bus.publish({
        id: String(row.id),
        runId: String(row.runId),
        revision: Number(row.revision),
        topic: String(row.topic),
        at: Number(row.at)
      })
      this.db.prepare('UPDATE qa_events SET sent=1 WHERE id=?').run(row.id)
    }
    return rows.length
  }
}
