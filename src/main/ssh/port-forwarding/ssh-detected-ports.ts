import type { DetectedPort } from '../../../shared/remote-runtime/ssh/ssh-types'
import { parseProcNetTcpEndpoint } from '../../ports/linux-proc-net-tcp-rows'
import { parseLsofListeningOutput } from '../../ports/local-workspace-port-address'
import type { SshConnection } from '../connection/ssh-connection'
import { execCommand } from '../remote-exec/remote-exec-command'

// Restrict the result on the host, before any socket information crosses SSH.
const LISTENERS = `uid=$(id -u) || exit 1
if command -v lsof >/dev/null 2>&1; then
  lsof -nP -a -u "$uid" -iTCP -sTCP:LISTEN -Fpcn 2>/dev/null | head -n 2048
elif [ -r /proc/net/tcp ]; then
  awk -v uid="$uid" '$4 == "0A" && $8 == uid && $10 != 0 { print "x" $2 }' /proc/net/tcp /proc/net/tcp6 2>/dev/null | head -n 512
fi`

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '0.0.0.0', '*', '::', '::1'])

function readListeners(output: string): DetectedPort[] {
  const ports = new Map<number, DetectedPort>()
  const listeners = parseLsofListeningOutput(output)
  for (const line of output.split(/\r?\n/)) {
    if (/^x(?:[0-9A-F]{8}|[0-9A-F]{32}):[0-9A-F]{4}$/i.test(line)) {
      const endpoint = parseProcNetTcpEndpoint(line.slice(1))
      if (endpoint) {
        listeners.push(endpoint)
      }
    }
  }
  for (const { host, port, pid, processName } of listeners) {
    if (
      !LOOPBACK.has(host) ||
      !Number.isInteger(port) ||
      port < 1024 ||
      port > 65535 ||
      processName === 'sshd'
    ) {
      continue
    }
    if (!ports.has(port) || host === '127.0.0.1') {
      ports.set(port, {
        host: host === '*' ? 'localhost' : host,
        port,
        pid,
        processName: processName?.slice(0, 80)
      })
    }
  }
  return [...ports.values()]
}

const scans = new WeakMap<SshConnection, { generation: number; result: Promise<DetectedPort[]> }>()

export function listSshDetectedPorts(connection: SshConnection): Promise<DetectedPort[]> {
  if (connection.getState().remotePlatform === 'win32') {
    return Promise.resolve([])
  }
  const generation = connection.getConnectGeneration()
  const active = scans.get(connection)
  if (active?.generation === generation) {
    return active.result
  }
  const result = execCommand(connection, LISTENERS, { timeoutMs: 8000 })
    .then((output) =>
      connection.getConnectGeneration() === generation && !connection.isDisposed()
        ? readListeners(output)
        : []
    )
    .finally(() => {
      if (scans.get(connection)?.result === result) {
        scans.delete(connection)
      }
    })
  scans.set(connection, { generation, result })
  return result
}
