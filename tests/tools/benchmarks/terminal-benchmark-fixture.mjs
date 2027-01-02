import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  createCompletedOnboardingProfile,
  safeRemoveLocalDirectory
} from '../../../config/scripts/windows-apphang-repro/wsl-workspace-fixture.mjs'
import {
  pollUntil,
  rendererActionTimeoutMs,
  runWithTimeout,
  setupTimeoutMs
} from '../../../config/scripts/windows-apphang-repro/repro-timing.mjs'

function git(cwd, ...cmd) {
  execFileSync('git', cmd, { cwd, stdio: 'pipe', windowsHide: true })
}

export function createShortUserDataDirectory(shortRoot) {
  mkdirSync(shortRoot, { recursive: true })
  const userDataDir = mkdtempSync(path.join(shortRoot, 'ud-'))
  createCompletedOnboardingProfile(userDataDir)
  return userDataDir
}

export function createLocalRepoFixture({ title, shortRoot = null, worktreeCount = null }) {
  if (shortRoot) {
    mkdirSync(shortRoot, { recursive: true })
  }
  const baseDir = shortRoot
    ? mkdtempSync(path.join(shortRoot, 'fx-'))
    : mkdtempSync(path.join(os.tmpdir(), 'mio-termperf-'))
  const repoPath = path.join(baseDir, 'repo')
  mkdirSync(repoPath, { recursive: true })
  git(repoPath, 'init', '--initial-branch=main')
  git(repoPath, 'config', 'user.email', 'bench@mio.local')
  git(repoPath, 'config', 'user.name', 'Mio Bench')
  writeFileSync(path.join(repoPath, 'README.md'), `# ${title} fixture\n`)
  git(repoPath, 'add', '.')
  git(repoPath, 'commit', '-m', 'init', '--no-gpg-sign')
  const worktreePaths = []
  const defaultNames = ['wt-one', 'wt-two']
  for (let index = 0; index < (worktreeCount ?? defaultNames.length); index++) {
    const name = worktreeCount === null ? defaultNames[index] : `wt-${index}`
    const worktreePath = path.join(baseDir, name)
    git(repoPath, 'worktree', 'add', worktreePath, '-b', name)
    worktreePaths.push(worktreePath)
  }
  return { baseDir, repoPath, worktreePaths }
}

export async function setupWorkspaces(page, fixture, { includeWorktrees = true } = {}) {
  return await runWithTimeout(
    'fixture registration in Mio',
    () =>
      page.evaluate(
        async ({ repoPath, importedWorktreePaths, includeWorktrees }) => {
          const store = window.__store
          if (!store) {
            throw new Error('window.__store is unavailable.')
          }
          await store.getState().fetchSettings?.()
          const addResult = await window.api.repos.add({ path: repoPath, kind: 'git' })
          if ('error' in addResult) {
            throw new Error(addResult.error)
          }
          const owner = store.getState().settings?.activeRuntimeEnvironmentId ?? null
          await store.getState().fetchRepos({ runtimeEnvironmentId: owner })
          const state = store.getState()
          const repo =
            state.repos.find((candidate) => candidate.path === repoPath) ?? addResult.repo
          await state.updateRepo(repo.id, {
            externalWorktreeVisibility: 'show',
            externalWorktreeVisibilityPromptDismissedAt: Date.now(),
            importedExternalWorktreePaths: importedWorktreePaths,
            externalWorktreeInboxBaselinePaths: importedWorktreePaths
          })
          await store.getState().fetchWorktrees(repo.id, { requireAuthoritative: true })
          const nextState = store.getState()
          nextState.setSidebarOpen(true)
          nextState.setGroupBy('none')
          nextState.setSortBy('recent')
          nextState.setShowActiveOnly(false)
          nextState.setActiveView('terminal')
          if (!includeWorktrees) {
            return { repoId: repo.id }
          }
          const worktrees = nextState.worktreesByRepo[repo.id] ?? []
          return {
            repoId: repo.id,
            worktrees: worktrees.map((worktree) => ({
              id: worktree.id,
              path: worktree.path,
              displayName: worktree.displayName,
              isMainWorktree: worktree.isMainWorktree
            }))
          }
        },
        {
          repoPath: fixture.repoPath,
          importedWorktreePaths: fixture.worktreePaths,
          includeWorktrees
        }
      ),
    setupTimeoutMs
  )
}

export async function clickWorktreeCard(page, worktreeId) {
  const rect = await runWithTimeout(
    `locate worktree card ${worktreeId}`,
    () =>
      page.evaluate((id) => {
        const rows = Array.from(document.querySelectorAll('[data-worktree-id]'))
        const row = rows.find((candidate) => candidate.getAttribute('data-worktree-id') === id)
        if (!row) {
          return null
        }
        row.scrollIntoView({ block: 'center', inline: 'nearest' })
        const surface = row.querySelector('[data-worktree-card-surface="true"]') ?? row
        const bounds = surface.getBoundingClientRect()
        if (bounds.width <= 0 || bounds.height <= 0) {
          return null
        }
        return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }
      }, worktreeId),
    rendererActionTimeoutMs
  )
  if (!rect) {
    throw new Error(`Could not find rendered worktree card for ${worktreeId}`)
  }
  await runWithTimeout(
    `click worktree card ${worktreeId}`,
    () => page.mouse.click(rect.x, rect.y),
    rendererActionTimeoutMs
  )
}

export async function activateWorktreeTerminal(page, worktreeId) {
  await clickWorktreeCard(page, worktreeId)
  await pollUntil(
    `active worktree ${worktreeId}`,
    () =>
      page.evaluate((id) => {
        const state = window.__store?.getState?.()
        return state?.activeWorktreeId === id && state.activeTabType === 'terminal'
      }, worktreeId),
    Boolean,
    30_000
  )
}

export function readWorktreePtyId(id) {
  const state = window.__store?.getState?.()
  const tabId =
    state?.activeWorktreeId === id && state.activeTabType === 'terminal'
      ? state.activeTabId
      : (state?.activeTabIdByWorktree?.[id] ?? null)
  const manager = tabId ? window.__paneManagers?.get(tabId) : null
  const pane = manager?.getActivePane?.() ?? manager?.getPanes?.()?.[0] ?? null
  return pane?.container?.dataset?.ptyId ?? null
}

// Require a bound active PTY before hiding so the starting terminal is warm.
export async function waitForBoundTerminal(page, worktreeId) {
  return await pollUntil(
    `pty bound ${worktreeId}`,
    () => page.evaluate(readWorktreePtyId, worktreeId),
    Boolean,
    30_000,
    10
  )
}

export async function writeScrollback(page, worktreeId, ptyId, command, minimumLength) {
  await page.evaluate(({ id, c }) => window.api.pty.write(id, c), { id: ptyId, c: command })
  return await pollUntil(
    `scrollback primed ${worktreeId}`,
    () =>
      page.evaluate((id) => {
        const state = window.__store?.getState?.()
        const tabId =
          state?.activeWorktreeId === id && state.activeTabType === 'terminal'
            ? state.activeTabId
            : (state?.activeTabIdByWorktree?.[id] ?? null)
        const manager = tabId ? window.__paneManagers?.get(tabId) : null
        const pane = manager?.getActivePane?.() ?? manager?.getPanes?.()?.[0] ?? null
        return (pane?.serializeAddon?.serialize?.() ?? '').length
      }, worktreeId),
    (len) => Number.isFinite(len) && len > minimumLength,
    20_000,
    100
  ).catch(() => 0)
}

export function finishTerminalBenchmark(name, { args, report, fixture, userDataDir }) {
  if (!args.keep) {
    if (fixture) {
      safeRemoveLocalDirectory(fixture.baseDir, report.cleanupErrors)
    }
    if (userDataDir) {
      safeRemoveLocalDirectory(userDataDir, report.cleanupErrors)
    }
  }
  const stamp = report.startedAt.replace(/[:.]/g, '-')
  const reportPath = path.resolve(
    args.reportPath ??
      path.join(import.meta.dirname, 'results', `${name}-${args.label}-${stamp}.json`)
  )
  mkdirSync(path.dirname(reportPath), { recursive: true })
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`)
  console.log(`[${name}] report=${reportPath}`)
}
