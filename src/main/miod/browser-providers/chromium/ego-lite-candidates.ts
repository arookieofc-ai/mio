import { posix, win32 } from 'node:path'
import { isWindowsAbsolutePathLike } from '../../../../shared/file-access/cross-platform-path'
import { pushUniqueWindowsPathCandidate } from '../../../windows/windows-command-paths'

export function installedEgoLiteCandidates(
  platform: NodeJS.Platform,
  homePath: string,
  environment: NodeJS.ProcessEnv
): string[] {
  if (platform === 'darwin') {
    const executable = 'ego lite.app/Contents/MacOS/ego lite'
    return [
      posix.join('/Applications', executable),
      posix.join(homePath, 'Applications', executable)
    ]
  }
  if (platform !== 'win32') {
    return []
  }

  const candidates: string[] = []
  const seen = new Set<string>()
  for (const root of [
    environment.ProgramW6432,
    environment.ProgramFiles,
    environment['ProgramFiles(x86)'],
    environment.LOCALAPPDATA
  ]) {
    if (root && isWindowsAbsolutePathLike(root)) {
      const executable = win32.join(root, 'Citro Labs', 'ego lite', 'Application', 'ego.exe')
      pushUniqueWindowsPathCandidate(candidates, seen, executable)
    }
  }
  return candidates
}
