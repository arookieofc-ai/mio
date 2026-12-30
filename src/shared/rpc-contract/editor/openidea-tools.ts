import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { WorktreeSelector } from '../filesystem/files-target-params'

export const projectLanguageOptions = [
  'workspaceTypeScript',
  'basedpyright',
  'pyright',
  'ty',
  'ruff'
] as const
export type ProjectLanguageOption = (typeof projectLanguageOptions)[number]
export type ProjectLanguageOptions = Partial<Record<ProjectLanguageOption, boolean>>

export const OpenIdeaToolReadParams = lazyZodSchema(() =>
  WorktreeSelector.extend({ handle: z.uuid().optional(), usage: z.literal(true).optional() })
)
export const OpenIdeaToolInstallParams = lazyZodSchema(() =>
  WorktreeSelector.extend({
    operation: z.discriminatedUnion('kind', [
      z.object({
        kind: z.literal('languageOption'),
        expectedRoot: z.string().min(1),
        option: z.enum(projectLanguageOptions),
        enabled: z.boolean()
      }),
      z.object({
        kind: z.literal('languageServer'),
        expectedRoot: z.string().min(1),
        server: z.object({
          id: z
            .string()
            .trim()
            .regex(/^[A-Za-z0-9_-]+$/)
            .min(1)
            .max(128),
          command: z.string().trim().min(1).max(2048),
          args: z.array(z.string().max(4096)).max(128),
          enabled: z.boolean(),
          languages: z.array(z.string().trim().min(1).max(128)).max(32),
          rootMarkers: z.array(z.string().trim().min(1).max(256)).max(32)
        })
      }),
      z.object({
        kind: z.literal('removeLanguageServer'),
        expectedRoot: z.string().min(1),
        id: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9_-]+$/)
          .min(1)
          .max(128)
      }),
      z.object({
        kind: z.literal('install'),
        handle: z.uuid(),
        name: z.string().min(1).max(256),
        expectedRoot: z.string().min(1)
      }),
      z.object({
        kind: z.literal('installService'),
        method: z.enum(['prebuilt', 'source']).optional(),
        handle: z.uuid(),
        expectedRoot: z.string().min(1)
      }),
      z.object({ kind: z.literal('cancel'), handle: z.uuid() })
    ])
  })
)
export type ServiceInstallMethod = 'prebuilt' | 'source'
export type ToolInstallOperation = z.infer<typeof OpenIdeaToolInstallParams>['operation']
export type ProjectTool = {
  name: string
  displayName: string
  kind: 'languageServer' | 'debugger'
  status: 'installed' | 'onPath' | 'custom' | 'missing'
  languages: string[]
  version: string | null
  path: string | null
  canInstall: boolean
  reason: string | null
}
export type ProjectLanguageServer = {
  id: string
  displayName: string
  command: string
  args: string[]
  enabled: boolean
  languages: string[]
  rootMarkers: string[]
  custom: boolean
  editable: boolean
}
export type ToolInstall = {
  handle: string
  name: string
  state:
    | 'installing'
    | 'cancelling'
    | 'activating'
    | 'installed'
    | 'cancelled'
    | 'failed'
    | 'activationFailed'
  message: string
  fraction: number | null
}
export type ProjectToolCatalog =
  | {
      kind: 'service'
      root: string
      canInstall: boolean
      prebuild?: 'local' | 'release'
      latest: ToolInstall | null
    }
  | { kind: 'restricted'; root: string }
  | {
      kind: 'catalog'
      root: string
      tools: ProjectTool[]
      latest: ToolInstall | null
      options?: ProjectLanguageOptions
      languageServers: ProjectLanguageServer[]
    }
