import { z } from 'zod'
import { lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import { isQualifiedPluginKey } from '../../plugins/frames/plugin-tab-key'
import {
  PLUGIN_PANEL_REQUEST_MAX_TIMEOUT_MS,
  pluginBridgeNameSchema,
  pluginPanelCallerSchema
} from '../../plugins/workers/plugin-panel-bridge-protocol'
import { pluginShotActsSchema } from '../../plugins/view/plugin-shot-acts'
import { pluginEditorShotActsSchema } from '../../plugins/view/plugin-editor-shot-acts'
import { PLUGIN_DECLARATIVE_RENDER_LANE } from '../../plugins/declarative/plugin-declarative-limits'

// Why optional: only `approval_required` hands it out; older hosts strip it and older callers omit it.
const approvalFingerprintParam = lazyZodSchema(() => z.string().min(1).max(128).optional())

export const PluginSetEnabledParams = lazyZodObject(() => ({
  pluginKey: z.string().refine(isQualifiedPluginKey, 'invalid qualified plugin key'),
  enabled: z.boolean(),
  approvalFingerprint: approvalFingerprintParam
}))

export const PluginSetSystemEnabledParams = lazyZodObject(() => ({ enabled: z.boolean() }))

/** Over RPC, approval needs the explicit CLI fingerprint; the desktop review dialog uses IPC. */
export const PluginRpcConsentParams = lazyZodSchema(() =>
  z
    .object({
      pluginKey: z.string().min(1),
      reviewedFingerprint: z.string().min(1).max(256).optional(),
      decision: z.enum(['approve', 'keep-disabled']),
      approvalFingerprint: approvalFingerprintParam
    })
    .strip()
)

export const PluginReadPanelEntryParams = lazyZodObject(() => ({
  pluginKey: z.string().min(1),
  panelId: z.string().min(1),
  theme: z
    .object({
      colorScheme: z.enum(['light', 'dark']),
      tokens: z.string()
    })
    .optional()
}))

export const PluginInvokeCommandParams = lazyZodObject(() => ({
  pluginKey: z.string().min(1),
  commandId: z.string().min(1),
  args: z.unknown().optional(),
  timeoutMs: z.number().int().positive().max(120_000).optional()
}))

export const PluginsPanelActionParams = lazyZodSchema(() => z.unknown())

// Why 32 KiB: the same bound settings keep for each development folder entry.
const devFolderPathParam = lazyZodSchema(() =>
  z
    .string()
    .min(1)
    .max(32 * 1024)
)

export const PluginDevLoadParams = lazyZodObject(() => ({
  path: devFolderPathParam,
  approvalFingerprint: approvalFingerprintParam
}))

export const PluginDevUnloadParams = lazyZodSchema(() =>
  z
    .object({
      path: devFolderPathParam.optional(),
      pluginKey: z.string().refine(isQualifiedPluginKey, 'invalid qualified plugin key').optional()
    })
    .refine((params) => (params.path === undefined) !== (params.pluginKey === undefined), {
      message: 'pass exactly one of path or pluginKey'
    })
)

/** `mio plugin dev emit`: the host checks `event` against its own event list so older names get a clear refusal. */
export const PluginDevEmitParams = lazyZodSchema(() =>
  z
    .object({
      path: devFolderPathParam.optional(),
      pluginKey: z.string().refine(isQualifiedPluginKey, 'invalid qualified plugin key').optional(),
      event: z.string().min(1).max(128),
      payload: z.unknown().optional()
    })
    .refine((params) => (params.path === undefined) !== (params.pluginKey === undefined), {
      message: 'pass exactly one of path or pluginKey'
    })
)

/** `mio plugin dev hook`: one hook through a development plugin's worker alone. */
export const PluginDevHookParams = PluginDevEmitParams

/** `mio plugin dev request`: one `plugin.request` to a development plugin's worker. */
export const PluginDevRequestParams = lazyZodSchema(() =>
  z
    .object({
      path: devFolderPathParam.optional(),
      pluginKey: z.string().refine(isQualifiedPluginKey, 'invalid qualified plugin key').optional(),
      name: pluginBridgeNameSchema,
      input: z.json().optional(),
      /** The caller panel id the handler sees, so a test can target `mio.panels.post`. */
      panel: pluginPanelCallerSchema.shape.id.optional(),
      timeoutMs: z.number().int().min(1).max(PLUGIN_PANEL_REQUEST_MAX_TIMEOUT_MS).optional()
    })
    .refine((params) => (params.path === undefined) !== (params.pluginKey === undefined), {
      message: 'pass exactly one of path or pluginKey'
    })
)

export const PluginGetLogsParams = lazyZodObject(() => ({
  pluginKey: z.string().refine(isQualifiedPluginKey, 'invalid qualified plugin key'),
  /** `cursor` from an earlier reply; only later lines come back. Older hosts ignore it. */
  after: z.string().max(64).optional()
}))

export const PluginDevInspectParams = lazyZodObject(() => ({
  pluginKey: z.string().refine(isQualifiedPluginKey, 'invalid qualified plugin key')
}))

export const PluginRestartParams = lazyZodObject(() => ({
  pluginKey: z.string().refine(isQualifiedPluginKey, 'invalid qualified plugin key')
}))

const pluginKeyParam = lazyZodSchema(() =>
  z.string().refine(isQualifiedPluginKey, 'invalid qualified plugin key')
)
const contributionIdParam = lazyZodSchema(() => z.string().min(1).max(128))

/** `mio plugin open`: a panel (default: the first) or, with `filePath`, a file in its editor. */
export const PluginOpenParams = lazyZodSchema(() =>
  z
    .object({
      pluginKey: pluginKeyParam,
      panelId: contributionIdParam.optional(),
      /** Absolute path on the host. */
      filePath: devFolderPathParam.optional()
    })
    .refine((params) => params.panelId === undefined || params.filePath === undefined, {
      message: 'pass at most one of panelId or filePath'
    })
)

export const PLUGIN_SHOT_MIN_WIDTH = 160
export const PLUGIN_SHOT_MAX_WIDTH = 4000

export const PluginShotParams = lazyZodObject(() => ({
  pluginKey: pluginKeyParam,
  panelId: contributionIdParam.optional(),
  colorScheme: z.enum(['light', 'dark']).optional(),
  width: z.number().int().min(PLUGIN_SHOT_MIN_WIDTH).max(PLUGIN_SHOT_MAX_WIDTH).optional(),
  /** Capture only while the panel is the open right-sidebar tab; never open or switch to it. */
  ifShown: z.boolean().optional(),
  /** Input to run on a components panel before the capture; older hosts strip it. */
  acts: pluginShotActsSchema.optional()
}))

export const PLUGIN_SHOT_MIN_HEIGHT = 120
export const PLUGIN_SHOT_MAX_HEIGHT = 4000

/** `mio plugin shot --editor`: its own method, so an older host fails `method_not_found`
 *  instead of quietly shooting the plugin's panel. */
export const PluginShotEditorParams = lazyZodObject(() => ({
  pluginKey: pluginKeyParam,
  /** Absolute path on the host. */
  filePath: devFolderPathParam,
  colorScheme: z.enum(['light', 'dark']).optional(),
  width: z.number().int().min(PLUGIN_SHOT_MIN_WIDTH).max(PLUGIN_SHOT_MAX_WIDTH).optional(),
  height: z.number().int().min(PLUGIN_SHOT_MIN_HEIGHT).max(PLUGIN_SHOT_MAX_HEIGHT).optional(),
  acts: pluginEditorShotActsSchema.optional(),
  /** With acts: act on the file itself instead of a temporary copy. */
  inPlace: z.boolean().optional()
}))

/** `mio plugin shot --status-bar` / `--window`: Mio's own chrome, where plugins draw too. */
export const PluginShotChromeParams = lazyZodObject(() => ({
  pluginKey: pluginKeyParam,
  region: z.enum(['status-bar', 'window']),
  colorScheme: z.enum(['light', 'dark']).optional()
}))

// Why the render lane's cap: the same bytes a live panel may send Mio for one tree.
export const PLUGIN_SHOT_REPLAY_MAX_TREE_BYTES = PLUGIN_DECLARATIVE_RENDER_LANE.maxBytes

function jsonBytes(value: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8')
  } catch {
    return Number.POSITIVE_INFINITY
  }
}

/** `mio plugin shot --scenario`: a tree the CLI rendered locally, drawn detached from the plugin.
 *  Its own method so an older host fails `method_not_found` instead of shooting the live panel. */
export const PluginShotReplayParams = lazyZodObject(() => ({
  pluginKey: pluginKeyParam,
  panelId: contributionIdParam,
  title: z.string().min(1).max(256).optional(),
  scenario: z.string().min(1).max(128),
  /** Re-validated in main with the declarative tree parser. */
  tree: z
    .unknown()
    .refine(
      (tree) => jsonBytes(tree) <= PLUGIN_SHOT_REPLAY_MAX_TREE_BYTES,
      `tree is over ${PLUGIN_SHOT_REPLAY_MAX_TREE_BYTES / 1024} KiB`
    ),
  colorScheme: z.enum(['light', 'dark']).optional(),
  width: z.number().int().min(PLUGIN_SHOT_MIN_WIDTH).max(PLUGIN_SHOT_MAX_WIDTH).optional()
}))

// Why raw strings: the host parses Git inputs and catalog names so every client reads them alike.
const installInputParam = lazyZodSchema(() => z.string().trim().min(1).max(4096))

export const PluginInstallParams = lazyZodObject(() => ({
  source: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('catalog'),
      pluginKey: pluginKeyParam,
      catalog: installInputParam.optional()
    }),
    z.object({ kind: z.literal('git'), input: installInputParam }),
    z.object({ kind: z.literal('local-path'), path: devFolderPathParam })
  ]),
  approvalFingerprint: approvalFingerprintParam
}))

export const PluginUpdateParams = lazyZodSchema(() =>
  z
    .object({
      pluginKey: pluginKeyParam.optional(),
      all: z.literal(true).optional(),
      approvalFingerprint: approvalFingerprintParam
    })
    .refine((params) => (params.pluginKey === undefined) !== (params.all === undefined), {
      message: 'pass exactly one of pluginKey or all'
    })
)

export const PluginUninstallParams = lazyZodObject(() => ({ pluginKey: pluginKeyParam }))

export const PluginCatalogAddParams = lazyZodObject(() => ({
  input: installInputParam,
  ref: installInputParam.optional(),
  approvalFingerprint: approvalFingerprintParam
}))

export const PluginCatalogRemoveParams = lazyZodObject(() => ({ catalog: installInputParam }))
