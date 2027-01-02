import { z } from 'zod'
import { lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'

export const AppIconImportParams = lazyZodObject(() => ({
  filePath: z
    .string()
    .min(1)
    .max(32 * 1024)
}))

export const ExportHtmlToPdfParams = lazyZodObject(() => ({
  html: z
    .string()
    .min(1)
    .max(20 * 1024 * 1024),
  title: z.string().max(512),
  destinationPath: z
    .string()
    .min(1)
    .max(32 * 1024)
}))

export const NotebookListPythonParams = lazyZodObject(() => ({
  filePath: z
    .string()
    .min(1)
    .max(32 * 1024),
  rootPath: z
    .string()
    .max(32 * 1024)
    .nullable(),
  runWorkspaceInterpreters: z.boolean()
}))

export const NotebookDescribePythonParams = lazyZodObject(() => ({
  path: z
    .string()
    .min(1)
    .max(32 * 1024)
}))

export const NotebookStartKernelParams = lazyZodObject(() => ({
  filePath: z
    .string()
    .min(1)
    .max(32 * 1024),
  python: z
    .string()
    .min(1)
    .max(32 * 1024)
}))

export const NotebookInstallIpykernelParams = lazyZodObject(() => ({
  python: z
    .string()
    .min(1)
    .max(32 * 1024)
}))

export const NotebookCreateVenvParams = lazyZodObject(() => ({
  filePath: z
    .string()
    .min(1)
    .max(32 * 1024),
  rootPath: z
    .string()
    .max(32 * 1024)
    .nullable(),
  python: z
    .string()
    .min(1)
    .max(32 * 1024)
}))

export const NotebookExecuteParams = lazyZodObject(() => ({
  filePath: z
    .string()
    .min(1)
    .max(32 * 1024),
  code: z.string().max(4 * 1024 * 1024)
}))

export const NotebookFilePathParams = lazyZodObject(() => ({
  filePath: z
    .string()
    .min(1)
    .max(32 * 1024)
}))

export const MioUninstallRunStepParams = lazyZodObject(() => ({
  step: z.enum([
    'agent-hooks',
    'cli-command',
    'background-service',
    'hook-scripts',
    'ssh-hosts',
    'terminal-daemon'
  ]),
  only: z.array(z.string().min(1).max(256)).max(64).optional()
}))

export const GoogleSetupReadClientFileParams = lazyZodObject(() => ({
  filePath: z
    .string()
    .min(1)
    .max(32 * 1024)
}))

export const GoogleSetupSaveAppFileParams = lazyZodObject(() => ({
  filePath: z
    .string()
    .min(1)
    .max(32 * 1024),
  text: z.string().max(256 * 1024)
}))

export const GoogleSetupFindDownloadedKeyParams = lazyZodObject(() => ({
  since: z.number(),
  projectId: z.string().min(1).max(256).optional()
}))

export const WslDriveProjectPreviewParams = lazyZodObject(() => ({
  projectId: z.string().min(1).max(512)
}))

export const WslDriveProjectConvertParams = lazyZodObject(() => ({
  projectId: z.string().min(1).max(512),
  alignLineEndings: z.boolean()
}))

export const SlackHandOffRedeemParams = lazyZodSchema(() =>
  z.object({
    code: z.string().min(1).max(1024)
  })
)
