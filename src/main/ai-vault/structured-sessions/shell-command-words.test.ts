import { describe, expect, it } from 'vitest'
import { commandProgramIndex, shellCommands } from './shell-command-words'

describe('commandProgramIndex', () => {
  it('skips wsl and wsl.exe value flags to find the launched agent program', () => {
    const cases: [string, string][] = [
      ['wsl -d Ubuntu claude --resume sess-1', 'claude'],
      ['wsl.exe --distribution Ubuntu --cd /repo -u dev --exec codex resume sess-1', 'codex'],
      ['C:\\Windows\\System32\\wsl.exe -d Ubuntu --shell-type login gemini --resume 1', 'gemini'],
      ['wsl -d Ubuntu -- env -u CODEX_HOME codex resume sess-1', 'codex'],
      ['wsl ~ -d Ubuntu claude --resume s', 'claude'],
      ['wsl.exe ~ codex resume s', 'codex'],
      ['wsl --distribution-id {0d6c0a4c-3a8e-4f4e-9d4b-1c2d3e4f5a6b} claude --resume s', 'claude']
    ]
    for (const [command, expectedProgram] of cases) {
      const [words] = [...shellCommands(command)]
      const programIndex = commandProgramIndex(words!)
      expect(words?.[programIndex]).toBe(expectedProgram)
    }
  })

  it('returns -1 when wsl specifies only launcher options and no program', () => {
    expect(commandProgramIndex(['wsl', '-d', 'Ubuntu'])).toBe(-1)
    expect(commandProgramIndex(['wsl.exe', '--distribution', 'Ubuntu', '--cd', '/repo'])).toBe(-1)
  })

  it.each([
    ['npm exec -- claude --resume s', 'claude'],
    ['pnpm dlx kimi --session s', 'kimi'],
    ['npx --package pkg claude --resume s', 'claude'],
    ['timeout 30 claude --resume s', 'claude'],
    ['nice -n 5 claude --resume s', 'claude'],
    ['setsid claude --resume s', 'claude'],
    ['ionice -c 3 claude --resume s', 'claude'],
    ['stdbuf -oL claude --resume s', 'claude'],
    ['taskset 03 claude --resume s', 'claude'],
    ['chrt -o claude --resume s', 'claude'],
    ['flock -w 5 /tmp/mio.lock claude --resume s', 'claude'],
    ['unshare --map-root-user --net claude --resume s', 'claude'],
    ['chroot /srv/root claude --resume s', 'claude'],
    ['systemd-run --user --scope -p X=1 claude --resume s', 'claude'],
    ['numactl --cpunodebind 0 claude --resume s', 'claude'],
    ['strace -f -o /tmp/trace claude --resume s', 'claude'],
    ['bwrap --ro-bind / / --dev /dev --proc /proc claude --resume s', 'claude'],
    ['bwrap --setenv FOO bar --overlay /rw /work /repo claude --resume s', 'claude']
  ] as const)('finds the program wrapped by %s', (command, expectedProgram) => {
    const [words] = [...shellCommands(command)]
    expect(words?.[commandProgramIndex(words!)]).toBe(expectedProgram)
  })

  it.each([
    'ionice -c 3 echo claude --resume s',
    'stdbuf -oL echo claude --resume s',
    'taskset -c 0-3 echo claude --resume s',
    'chrt -i echo claude --resume s',
    'flock /tmp/mio.lock echo claude --resume s',
    'flock mio=lock echo claude --resume s',
    'chroot /srv/root echo claude --resume s',
    'unshare --net echo claude --resume s',
    'systemd-run --user echo claude --resume s',
    'numactl -i 0 echo claude --resume s',
    'strace -f echo claude --resume s',
    'bwrap --ro-bind / / echo claude --resume s',
    'bwrap --overlay-src /a --overlay /rw /work /repo echo claude --resume s'
  ])('does not skip past the wrapped program in %s', (command) => {
    const [words] = [...shellCommands(command)]
    expect(words?.[commandProgramIndex(words!)]).toBe('echo')
  })
})
