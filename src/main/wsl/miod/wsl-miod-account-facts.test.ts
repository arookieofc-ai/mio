import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { removeTempDirs } from '../../../shared/testing/remove-temp-dirs.test-support'
import {
  readWslAccountFacts,
  WSL_ACCOUNT_FACTS_COMMAND,
  wslAccountFactsCommand
} from './wsl-miod-account-facts'
import {
  readWslHostFacts,
  refuseUnpairedHostAccount,
  WSL_HOST_FACTS_COMMAND
} from './wsl-miod-held-context'
import { withWslHostLinuxUser } from './wsl-miod-host-user'

// A managed miod's argv as `ps -eo uid=,args=` prints it; it listens on 6800 or the next free port.
const ROOT_MIOD =
  '    0 /root/.mio-remote/1.4.274/node /root/.mio-remote/1.4.274/miod.js --json --bind 127.0.0.1 --port 6768'

function run(command: string): ReturnType<typeof readWslAccountFacts> {
  const [userLine = '', keyLine = '', peerLine = ''] = execFileSync('sh', ['-c', command], {
    encoding: 'utf8'
  }).split('\n')
  return readWslAccountFacts(userLine, keyLine, peerLine)
}

describe.skipIf(process.platform === 'win32')('WSL account facts probe', () => {
  const dirs: string[] = []
  afterEach(async () => await removeTempDirs(dirs.splice(0)))

  // The probe's own shell carries the miod argv it scans for, under this account: never a peer.
  it('names this account and no other server', () => {
    const facts = run(WSL_ACCOUNT_FACTS_COMMAND)
    expect(facts?.account?.uid).toBe(String(process.getuid?.()))
    expect(facts?.otherServerAccount).toBeUndefined()
  })

  // The whole facts command, in the distro's usual sh (dash on Ubuntu): the account lines parse.
  it('keeps the facts output in the shape the parser accepts', () => {
    const shell = process.platform === 'darwin' ? '/bin/dash' : 'sh'
    const output = execFileSync(shell, ['-c', WSL_HOST_FACTS_COMMAND], { encoding: 'utf8' })
    expect(readWslHostFacts(output)?.account?.uid).toBe(String(process.getuid?.()))
  })

  it('identifies the runtime owner through wrappers and spaced paths', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mio-wsl-facts-'))
    dirs.push(dir)
    const runtime = '/home/dev box/.mio-remote/bun-runtime'
    const entry = '/home/dev box/.mio-remote/miod.js --json --bind 127.0.0.1'
    const lines = [
      `10001 /usr/bin/su guest -s /bin/sh -c ${runtime} ${entry}`,
      `10001 sh -c ${runtime} ${entry}`,
      `10002 ${runtime} --max-old-space-size=4096 ${entry}`
    ]
    writeFileSync(join(dir, 'ps'), `${lines.join('\n')}\n`)
    const facts = run(wslAccountFactsCommand({ processes: `cat '${join(dir, 'ps')}'` }))
    expect(facts?.otherServerAccount?.uid).toBe('10002')
  })

  it("names another account's managed miod", () => {
    const dir = mkdtempSync(join(tmpdir(), 'mio-wsl-facts-'))
    dirs.push(dir)
    writeFileSync(join(dir, 'ps'), `${ROOT_MIOD}\n`)
    const facts = run(wslAccountFactsCommand({ processes: `cat '${join(dir, 'ps')}'` }))
    expect(facts?.otherServerAccount?.uid).toBe('0')
  })
})

describe('WSL account facts parsing', () => {
  it("refuses output that isn't the probe's, and reads a missing key as none", () => {
    expect(
      readWslAccountFacts('Welcome to Ubuntu', '__MIO_WSL_KEY__ ', '__MIO_WSL_PEER__  ')
    ).toBeNull()
    expect(
      readWslAccountFacts('__MIO_WSL_USER__ 1001 qauser', '__MIO_WSL_KEY__ ', '__MIO_WSL_PEER__  ')
    ).toEqual({ account: { uid: '1001', name: 'qauser' }, ownKey: null })
  })
})

// #49180 repro: after the default user became qauser, Mio deployed a new server for it and then
// refused it as foreign. The check runs on the facts, before anything is deployed.
describe('an unpinned host whose default account lacks the paired key', () => {
  const qauser = { account: { uid: '1001', name: 'qauser' }, ownKey: 'QQQQ' }
  it('is refused before deploy unless that account holds the key or the host is pinned', async () => {
    expect(() => refuseUnpairedHostAccount('Ubuntu', qauser, 'RRRR')).toThrow(/qauser/)
    expect(() => refuseUnpairedHostAccount('Ubuntu', { ...qauser, ownKey: null }, 'RRRR')).toThrow(
      /qauser/
    )
    expect(() => refuseUnpairedHostAccount('Ubuntu', qauser, 'QQQQ')).not.toThrow()
    expect(() => refuseUnpairedHostAccount('Ubuntu', qauser, undefined)).not.toThrow()
    await withWslHostLinuxUser('Ubuntu', 'root', async () =>
      expect(() => refuseUnpairedHostAccount('Ubuntu', qauser, 'RRRR')).not.toThrow()
    )
  })
})

// A pinned account's changed key is only a hint before deploy: the server may still prove the
// paired key, so only the handshake's refusal seals (wsl-miod-pairing-identity.test.ts).
describe('a pinned host whose account now holds another key', () => {
  const qauser = { account: { uid: '1001', name: 'qauser' }, ownKey: 'QQQQ' }
  it('flags a readable mismatch of the pinned account without refusing the deploy', async () => {
    await withWslHostLinuxUser('Ubuntu', 'qauser', async () => {
      expect(refuseUnpairedHostAccount('Ubuntu', qauser, 'RRRR')).toBe(true)
      expect(refuseUnpairedHostAccount('Ubuntu', { ...qauser, ownKey: null }, 'RRRR')).toBe(false)
      expect(refuseUnpairedHostAccount('Ubuntu', qauser, 'QQQQ')).toBe(false)
    })
  })
})
