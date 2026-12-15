import { useAppStore } from '@/store/index'
import { buildSampleWorkflowYaml } from './workflow-yaml'

export function openWorkbenchFileInEditor(args: {
  filePath: string
  relativePath: string
  worktreeId: string | undefined
  language: string
  mode: 'edit' | 'markdown-preview'
}): boolean {
  if (!args.worktreeId) {
    return false
  }
  const state = useAppStore.getState()
  state.openFile({
    filePath: args.filePath,
    relativePath: args.relativePath,
    worktreeId: args.worktreeId,
    language: args.language,
    mode: args.mode
  })
  state.setActiveView('terminal')
  return true
}

export function openWorkbenchYamlGuide(
  rootPath: string | null,
  worktreeId: string | undefined
): void {
  if (!rootPath) {
    return
  }
  const relativePath = 'docs/workbench-yaml-guide.md'
  openWorkbenchFileInEditor({
    filePath: `${rootPath.replace(/[\\/]+$/, '')}/${relativePath}`,
    relativePath,
    worktreeId,
    language: 'markdown',
    mode: 'markdown-preview'
  })
}

/** Ensure each relative directory segment exists under `rootPath` (safe on local and non-recursive SFTP). */
export async function ensureWorkbenchDirs(
  rootPath: string,
  segments: readonly string[],
  connectionId?: string
): Promise<void> {
  let current = rootPath.replace(/[\\/]+$/, '')
  for (const segment of segments) {
    current = `${current}/${segment}`
    try {
      await window.api.fs.createDir({ dirPath: current, connectionId })
    } catch {
      // Ignore already-exists errors; the subsequent write surfaces real permission or IO errors.
    }
  }
}

export async function writeWorkbenchFile(
  rootPath: string,
  dirSegments: readonly string[],
  fileName: string,
  content: string,
  connectionId?: string
): Promise<{ relPath: string; filePath: string }> {
  await ensureWorkbenchDirs(rootPath, dirSegments, connectionId)
  const relPath = [...dirSegments, fileName].join('/')
  const filePath = `${rootPath.replace(/[\\/]+$/, '')}/${relPath}`
  await window.api.fs.writeFile({ filePath, content, connectionId })
  return { relPath, filePath }
}

export async function createSampleWorkflowYamlFile(
  rootPath: string,
  connectionId?: string
): Promise<{ fileName: string; relPath: string; filePath: string }> {
  const slug = `workflow-${Date.now().toString().slice(-4)}`
  const fileName = `${slug}.yml`
  const content = buildSampleWorkflowYaml(`Custom Workflow (${slug})`)
  const { relPath, filePath } = await writeWorkbenchFile(
    rootPath,
    ['.mio', 'workflows'],
    fileName,
    content,
    connectionId
  )
  return { fileName, relPath, filePath }
}
