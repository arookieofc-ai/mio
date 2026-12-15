import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import type { WorkflowCommandResult } from '@/web/tauri-native-workflow-command'
import {
  createHarnessPolicyFromPreset,
  HARNESS_PRESETS,
  validateCommitMessage,
  type HarnessCommitStyle,
  type HarnessPolicy,
  type HarnessPolicyPresetId,
  type HarnessRuleMode
} from '../../../../shared/harness/harness-policy'

import {
  applyDetectedRepoProfile,
  type DetectedRepoProfile
} from '../../../../shared/harness/repo-check-profiler'
import { discoverRepoCheckProfile, type RepoProfileReader } from './repo-check-discovery'
import { ensureWorkbenchDirs } from './workflow-yaml-io'
export const HARNESS_POLICY_REL_PATH = '.mio/harness.yml'

function normalizeMode(raw: unknown, fallback: HarnessRuleMode): HarnessRuleMode {
  return raw === 'block' || raw === 'warn' || raw === 'off' ? raw : fallback
}

function normalizeStyle(raw: unknown, fallback: HarnessCommitStyle): HarnessCommitStyle {
  return raw === 'off' || raw === 'conventional' || raw === 'google-cl' || raw === 'custom'
    ? raw
    : fallback
}

export function parseHarnessPolicyYaml(content: string): HarnessPolicy {
  const parsed: Record<string, unknown> | null = parseYaml(content)
  if (!parsed || typeof parsed !== 'object') {
    return createHarnessPolicyFromPreset('standard')
  }
  const rawPreset = parsed.preset
  const preset: HarnessPolicyPresetId =
    rawPreset === 'off' ||
    rawPreset === 'standard' ||
    rawPreset === 'google-cl' ||
    rawPreset === 'custom'
      ? rawPreset
      : 'custom'
  const base =
    preset !== 'custom'
      ? createHarnessPolicyFromPreset(preset)
      : createHarnessPolicyFromPreset('standard')
  base.preset = preset

  const rawRulesValue: unknown = parsed.rules
  const rawRules: Record<string, unknown> =
    rawRulesValue && typeof rawRulesValue === 'object'
      ? Object.fromEntries(Object.entries(rawRulesValue))
      : {}

  const commitFormatValue: unknown = rawRules.commitFormat
  const cf: Record<string, unknown> | undefined =
    commitFormatValue && typeof commitFormatValue === 'object'
      ? Object.fromEntries(Object.entries(commitFormatValue))
      : undefined
  if (cf) {
    base.rules.commitFormat = {
      mode: normalizeMode(cf.mode, base.rules.commitFormat.mode),
      style: normalizeStyle(cf.style, base.rules.commitFormat.style),
      maxSubjectLength:
        typeof cf.maxSubjectLength === 'number' && cf.maxSubjectLength > 0
          ? cf.maxSubjectLength
          : base.rules.commitFormat.maxSubjectLength,
      requireWhyBody:
        typeof cf.requireWhyBody === 'boolean'
          ? cf.requireWhyBody
          : base.rules.commitFormat.requireWhyBody,
      ...(typeof cf.customPattern === 'string' && cf.customPattern.trim()
        ? { customPattern: cf.customPattern.trim() }
        : {})
    }
  }

  const commitPerFeatureValue: unknown = rawRules.commitPerFeature
  const cpf: Record<string, unknown> | undefined =
    commitPerFeatureValue && typeof commitPerFeatureValue === 'object'
      ? Object.fromEntries(Object.entries(commitPerFeatureValue))
      : undefined
  if (cpf) {
    base.rules.commitPerFeature = {
      mode: normalizeMode(cpf.mode, base.rules.commitPerFeature.mode)
    }
  }

  const preCommitGateValue: unknown = rawRules.preCommitGate
  const pcg: Record<string, unknown> | undefined =
    preCommitGateValue && typeof preCommitGateValue === 'object'
      ? Object.fromEntries(Object.entries(preCommitGateValue))
      : undefined
  if (pcg) {
    base.rules.preCommitGate = {
      mode: normalizeMode(pcg.mode, base.rules.preCommitGate.mode),
      forbidNoVerify:
        typeof pcg.forbidNoVerify === 'boolean'
          ? pcg.forbidNoVerify
          : base.rules.preCommitGate.forbidNoVerify,
      commands: Array.isArray(pcg.commands)
        ? pcg.commands.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
        : base.rules.preCommitGate.commands
    }
  }

  return base
}

export function serializeHarnessPolicyYaml(policy: HarnessPolicy): string {
  return stringifyYaml(policy)
}

export async function runCommitNodeHarnessCheck(
  message: string,
  harnessPolicy: HarnessPolicy,
  runCommand: (command: string) => Promise<WorkflowCommandResult>
): Promise<{ ok: boolean; error?: string; warnings: string[] }> {
  const warnings: string[] = []
  const gate = harnessPolicy.rules.preCommitGate
  if (gate.mode !== 'off') {
    for (const gateCmd of gate.commands) {
      const cmdRes = await runCommand(gateCmd)
      if (!cmdRes.passed) {
        const reason = `Pre-commit gate failed (${gateCmd}): ${cmdRes.output || `exit ${cmdRes.exitCode}`}`
        if (gate.mode === 'block') {
          return { ok: false, error: reason, warnings }
        }
        warnings.push(`[Harness warning] ${reason}`)
      }
    }
  }
  const msgCheck = validateCommitMessage(message, harnessPolicy)
  if (!msgCheck.allowed) {
    return {
      ok: false,
      error: msgCheck.reason ?? 'Commit message rejected by harness.',
      warnings
    }
  }
  if (msgCheck.severity === 'warn' && msgCheck.reason) {
    warnings.push(`[Harness warning] ${msgCheck.reason}`)
  }
  return { ok: true, warnings }
}

export type LoadedHarnessPolicy = {
  policy: HarnessPolicy
  profile: DetectedRepoProfile
  fromRepoFile: boolean
}

const LOCAL_STORAGE_KEY = 'mio.workbench.harnessPolicy.v1'

export async function loadEffectiveHarnessPolicy(
  rootPath: string | null,
  connectionId?: string,
  reader?: Partial<RepoProfileReader>
): Promise<LoadedHarnessPolicy> {
  const [profile, base] = await Promise.all([
    discoverRepoCheckProfile(rootPath, connectionId, reader),
    (async (): Promise<{ policy: HarnessPolicy; fromRepoFile: boolean }> => {
      if (rootPath) {
        const filePath = `${rootPath.replace(/[\\/]+$/, '')}/${HARNESS_POLICY_REL_PATH}`
        try {
          const file = await (reader?.read
            ? reader.read(filePath)
            : window.api.fs.readFile({ filePath, connectionId }))
          if (!file.isBinary && file.content.trim()) {
            return { policy: parseHarnessPolicyYaml(file.content), fromRepoFile: true }
          }
        } catch {
          // Fall through to local preference or default preset.
        }
      }
      try {
        const cached = window.localStorage.getItem(LOCAL_STORAGE_KEY)
        if (cached) {
          return { policy: parseHarnessPolicyYaml(cached), fromRepoFile: false }
        }
      } catch {
        // Ignore storage read errors.
      }
      return { policy: structuredClone(HARNESS_PRESETS.standard), fromRepoFile: false }
    })()
  ])
  return {
    policy: applyDetectedRepoProfile(base.policy, profile),
    profile,
    fromRepoFile: base.fromRepoFile
  }
}

export async function loadHarnessPolicy(
  rootPath: string | null,
  connectionId?: string,
  read?: (path: string) => Promise<{ content: string; isBinary: boolean }>
): Promise<HarnessPolicy> {
  const loaded = await loadEffectiveHarnessPolicy(
    rootPath,
    connectionId,
    read ? { read } : undefined
  )
  return loaded.policy
}

export async function saveHarnessPolicy(
  policy: HarnessPolicy,
  rootPath: string | null,
  connectionId?: string
): Promise<string | null> {
  const yamlText = serializeHarnessPolicyYaml(policy)
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, yamlText)
  } catch {
    // Ignore storage quota errors.
  }
  if (!rootPath) {
    return null
  }
  await ensureWorkbenchDirs(rootPath, ['.mio'], connectionId)
  const filePath = `${rootPath.replace(/[\\/]+$/, '')}/${HARNESS_POLICY_REL_PATH}`
  await window.api.fs.writeFile({ filePath, content: yamlText, connectionId })
  return filePath
}
