import { getSpawnArgsForWindows } from '../../../../shared/shell/launch/windows-batch-spawn'
import { execFileCapture } from './exec-file-capture'

export type CommandExecOptions = {
  cwd?: string
  encoding?: BufferEncoding
  maxBuffer?: number
  timeout?: number
  env?: NodeJS.ProcessEnv
  signal?: AbortSignal
  wslDistro?: string
}

export async function spawnCommandCapture(
  command: string,
  args: string[],
  options: CommandExecOptions
): Promise<{ stdout: string; stderr: string }> {
  const { spawnCmd, spawnArgs } = getSpawnArgsForWindows(command, args)
  const { stdout, stderr } = await execFileCapture(spawnCmd, spawnArgs, {
    cwd: options.cwd,
    encoding: options.encoding ?? 'utf-8',
    maxBuffer: options.maxBuffer,
    timeout: options.timeout,
    env: options.env,
    signal: options.signal,
    createTimeoutError: () => new Error(`${command} timed out.`),
    errorCommand: [command, ...args].join(' ')
  })
  return {
    stdout: typeof stdout === 'string' ? stdout : stdout.toString(options.encoding ?? 'utf-8'),
    stderr: typeof stderr === 'string' ? stderr : stderr.toString(options.encoding ?? 'utf-8')
  }
}
