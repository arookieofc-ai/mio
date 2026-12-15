import path from 'node:path'
import {
  extractFactoryRunSample,
  synthesizeFactoryReflectReport,
  type FactoryReflectReport,
  type FactoryRunSample,
  type FactorySkillDiagnostic
} from '../../shared/automations/factory-reflect'
import { readWorkspaceIntentLedger } from '../intent-ledger/intent-ledger-store'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { decodePipelineExecutionRow } from '../runtime/orchestration/db/tasks/pipeline-execution'
import { discoverSkills } from '../skills/discovery/skill-native-discovery'

const MAX_RECENT_EXECUTIONS = 40

function normalizePathForMatch(raw: string): string {
  return path.resolve(raw).replace(/\\/g, '/').toLowerCase()
}

function readRecentWorkspaceSamples(
  workdir: string,
  db: OrchestrationDb | null
): FactoryRunSample[] {
  if (!db) {
    return []
  }
  const normalizedTarget = normalizePathForMatch(workdir)
  try {
    const rows = db.db
      .prepare(
        `SELECT e.run_id, e.graph, e.visits, e.stopped
         FROM automation_pipeline_executions e
         LEFT JOIN runs r ON r.id = e.run_id
         ORDER BY COALESCE(r.created_at, '') DESC
         LIMIT ?`
      )
      .all(MAX_RECENT_EXECUTIONS)
    const samples: FactoryRunSample[] = []
    for (const row of rows) {
      if (typeof row !== 'object' || row === null || !('run_id' in row)) {
        continue
      }
      const runId = typeof row.run_id === 'string' ? row.run_id : ''
      if (!runId) {
        continue
      }
      try {
        const execution = decodePipelineExecutionRow(row)
        const runtimeCwd = execution.graph.runtimeTarget?.cwd
        if (!runtimeCwd || normalizePathForMatch(runtimeCwd) !== normalizedTarget) {
          continue
        }
        samples.push(extractFactoryRunSample(runId, execution))
      } catch {
        // Skip corrupt historical pipeline rows rather than failing reflection.
      }
    }
    return samples
  } catch {
    return []
  }
}

export async function analyzeWorkspaceFactoryReflect(
  workdir: string,
  db: OrchestrationDb | null
): Promise<FactoryReflectReport> {
  if (!workdir.trim()) {
    return synthesizeFactoryReflectReport({ samples: [], intentCount: 0, skillDiagnostics: [] })
  }
  const [intentEntries, discoveredSkills] = await Promise.all([
    readWorkspaceIntentLedger(workdir).catch(() => []),
    discoverSkills({ cwd: workdir, sourceKinds: ['repo'] }).catch(() => ({
      skills: [],
      sources: [],
      scannedAt: Date.now()
    }))
  ])
  const samples = readRecentWorkspaceSamples(workdir, db)
  const skillDiagnostics: FactorySkillDiagnostic[] = discoveredSkills.skills.flatMap((skill) =>
    skill.quality
      ? [
          {
            name: skill.name,
            status: skill.quality.status,
            estimatedTokens: skill.quality.estimatedTokens
          }
        ]
      : []
  )

  return synthesizeFactoryReflectReport({
    samples,
    intentCount: intentEntries.length,
    skillDiagnostics
  })
}
