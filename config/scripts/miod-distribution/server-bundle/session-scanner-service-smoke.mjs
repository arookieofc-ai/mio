import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { runProcessSync } from '@mio/process-host'
import { describeProcessFailure } from '../../tool-invocation/process-failure-message.mjs'
import { MIOD_SESSION_SCANNER_SERVICE_ENTRY } from '../../../../src/shared/remote-runtime/miod-distribution/miod-artifacts.ts'
import { AI_VAULT_SERVICE_PROTOCOL_VERSION } from '../../../../src/main/ai-vault/scan-service/session-scanner-service-protocol.ts'

// Probe forks with shipped runtime’s execPath; judge exit code, never matched output.
const PROBE = `
const { fork } = require('node:child_process')
const { readdirSync } = require('node:fs')
const { dirname, join } = require('node:path')
const [entry, home, protocol, cacheFile, helperProgram] = process.argv.slice(2)
const fail = (code, message) => {
  console.error(message)
  process.exit(code)
}
let stage = 'bootstrap'
let stderr = ''
let scanVerified = false
const sessions = []
const child = fork(helperProgram ? 'scanner' : entry, [], {
  ...(helperProgram ? { execPath: helperProgram, execArgv: [] } : {}),
  cwd: home,
  stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home, MIO_BACKGROUND_LAUNCH: '1' },
  windowsHide: true
})
child.stderr.on('data', (chunk) => { stderr += String(chunk) })
setTimeout(() => { child.kill('SIGKILL'); fail(3, 'session scanner timed out during ' + stage + '\\n' + stderr) }, 30000).unref()
child.on('error', (error) => fail(4, String(error && error.stack || error)))
child.on('exit', (code, signal) => {
  if (!scanVerified) {
    fail(5, 'session scanner exited ' + code + ' ' + signal + '\\n' + stderr)
  }
  if (code !== 0 || signal) {
    fail(5, 'session scanner shutdown failed: exit ' + code + ' ' + signal + '\\n' + stderr)
  }
  verifyParseCache()
})
child.on('message', (message) => {
  if (message && message.type === 'ready') {
    stage = 'scan'
    child.send({ type: 'request', id: 1, operation: 'scan', options: { limit: 5 } })
    return
  }
  if (!message || message.id !== 1 || message.type === 'progress') {
    return
  }
  if (message.type === 'sessions') {
    sessions.push(...message.sessions)
    return
  }
  if (message.type !== 'result' || message.operation !== 'scan') {
    fail(6, 'scan failed ' + JSON.stringify(message).slice(0, 2000))
  }
  sessions.push(...message.value.result.sessions)
  const seeded = sessions.find((session) => session.agent === 'claude' && session.sessionId === 'smoke-session')
  if (!seeded || seeded.cwd !== '/smoke' ||
      !/smoke-session\\.jsonl$/.test(String(seeded.filePath).replace(/\\\\/g, '/'))) {
    fail(6, 'scan answered ' + JSON.stringify(message).slice(0, 2000))
  }
  scanVerified = true
  stage = 'shutdown'
  child.send({ type: 'shutdown' })
})
child.send({
  type: 'init',
  protocol: Number(protocol),
  sessionParseCache: { filePath: cacheFile, appVersion: 'smoke' },
  sessionSearch: null
})

// The scanner owns a per-version SQLite cache beside the legacy JSON; its flush
// on shutdown is the one moment the rows must exist. Read them back here so a
// helper that cannot open its database loses the bundle instead of shipping.
function verifyParseCache() {
  stage = 'parse-cache'
  let names
  try {
    names = readdirSync(dirname(cacheFile))
      .filter((name) => /^session-parse-cache\\.v\\d+\\.sqlite$/.test(name))
  } catch (error) {
    fail(6, 'parse-cache directory unreadable: ' + error)
  }
  if (names.length !== 1) {
    fail(6, 'parse-cache flush left ' + JSON.stringify(names) + ', expected one session-parse-cache.v*.sqlite')
  }
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(join(dirname(cacheFile), names[0]))
  try {
    const version = db.prepare('SELECT sqlite_version() AS v').get().v
    const rows = db.prepare('SELECT path, session FROM rows').all()
    const hit = rows.some((row) => {
      if (!String(row.path).replace(/\\\\/g, '/').endsWith('smoke-session.jsonl')) {
        return false
      }
      try {
        return JSON.parse(String(row.session)).sessionId === 'smoke-session'
      } catch {
        return false
      }
    })
    if (!hit) {
      fail(6, 'parse-cache lacks the smoke session; rows=' +
        JSON.stringify(rows.map((row) => row.path)).slice(0, 2000))
    }
    console.log('session scanner parse-cache verified: sqlite=' + version + ' rows=' + rows.length)
    process.exit(0)
  } catch (error) {
    fail(6, 'parse-cache database unreadable: ' + (error && error.stack || error))
  } finally {
    db.close()
  }
}
`

/**
 * Fork the built session scanner child, list a seeded Claude session through it, and verify
 * the parse-cache SQLite it flushes on shutdown contains that session.
 * @param outDir - miod output directory holding the entry.
 * @param options.runtimePath - Node to run under; the build's own Node when omitted.
 */
export function smokeSessionScannerService(
  outDir,
  { runtimePath, helperProgram, timeoutMs = 60_000 } = {}
) {
  const directory = mkdtempSync(join(tmpdir(), 'mio-session-scanner-smoke-'))
  try {
    const home = join(directory, 'home')
    const project = join(home, '.claude', 'projects', 'smoke-project')
    mkdirSync(project, { recursive: true })
    writeFileSync(
      join(project, 'smoke-session.jsonl'),
      `${JSON.stringify({
        type: 'user',
        sessionId: 'smoke-session',
        timestamp: '2026-01-01T00:00:00.000Z',
        cwd: '/smoke',
        message: { role: 'user', content: 'smoke' }
      })}\n`
    )
    const probe = join(directory, 'probe.cjs')
    writeFileSync(probe, PROBE)
    const result = runProcessSync({
      program: runtimePath ?? process.execPath,
      args: [
        probe,
        resolve(outDir, MIOD_SESSION_SCANNER_SERVICE_ENTRY),
        home,
        String(AI_VAULT_SERVICE_PROTOCOL_VERSION),
        join(directory, 'userData', 'session-parse-cache.json'),
        ...(helperProgram ? [helperProgram] : [])
      ],
      env: { ...process.env, MIO_BACKGROUND_LAUNCH: '1' },
      timeoutMs,
      maxOutputBytes: 64 * 1024
    })
    if (result.code !== 0 || result.timedOut) {
      throw new Error(`Session scanner service smoke failed: ${describeProcessFailure(result)}`)
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
