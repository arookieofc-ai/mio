import { forkProcess } from '@mio/process-host/fork-process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export async function smokeDesktopDaemon(program) {
  const home = mkdtempSync(join(tmpdir(), 'mio-daemon-'))
  const socket = join(home, 'd.sock')
  try {
    const child = forkProcess({
      modulePath: 'daemon',
      args: ['--socket', socket, '--token', join(home, 'token')],
      execPath: program,
      execArgv: [],
      cwd: home,
      env: {
        HOME: home,
        USERPROFILE: home,
        PATH: process.env.PATH,
        MIO_USER_DATA_PATH: home,
        MIO_BACKGROUND_LAUNCH: '1'
      },
      stdio: ['ignore', 'ignore', 'pipe', 'ipc']
    })
    let stderr = ''
    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk)
    })
    await new Promise((resolve, reject) => {
      let ready = false
      const timer = setTimeout(() => child.kill('SIGKILL'), 30_000)
      child.on('message', (value) => {
        if (value?.type === 'ready' && value.pid === child.pid) {
          ready = true
          child.kill('SIGTERM')
        }
      })
      child.once('error', (error) => {
        clearTimeout(timer)
        reject(error)
      })
      child.once('exit', (code, signal) => {
        clearTimeout(timer)
        if (ready && code === 0) {
          resolve()
        } else {
          const stage = ready ? 'shutdown' : 'startup'
          const detail = stderr.trim() ? `\nstderr:\n${stderr.trim().slice(-2000)}` : ''
          reject(
            new Error(`Mio helper daemon smoke failed during ${stage} (${signal ?? code})${detail}`)
          )
        }
      })
    })
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}
