import { pathExists } from '../../filesystem/path-exists'
import { join, resolve } from 'node:path'

export async function resolveMacOSComputerUseAppPath(): Promise<string | null> {
  const override = process.env.MIO_COMPUTER_MACOS_HELPER_APP_PATH
  if (override && (await pathExists(override))) {
    return override
  }

  const packaged = [join(process.resourcesPath ?? '', 'Mio Computer Use.app')]
  const dev = [
    // ast-grep-ignore: no-cwd-relative-helper-resolution -- dev-only fallback behind the packaged candidate; tracked for the app-root helper port (upstream #54378).
    join(process.cwd(), 'native/computer-use-macos/.build/release/Mio Computer Use.app'),
    resolve(__dirname, '../../native/computer-use-macos/.build/release/Mio Computer Use.app')
  ]
  const candidates = process.resourcesPath ? [...packaged, ...dev] : dev

  for (const candidate of candidates) {
    if (candidate && (await pathExists(candidate))) {
      return candidate
    }
  }
  return null
}

export async function resolveMacOSComputerUseExecutablePath(): Promise<string | null> {
  const appPath = await resolveMacOSComputerUseAppPath()
  if (!appPath) {
    return null
  }
  const executablePath = join(appPath, 'Contents', 'MacOS', 'mio-computer-use-macos')
  return (await pathExists(executablePath)) ? executablePath : null
}
