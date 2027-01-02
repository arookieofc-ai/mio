#!/usr/bin/env node
// Compare parking OFF→ON in one app session at many-worktree scale: JS heap, WebGL contexts and mounted managers.
// Prime each terminal’s scrollback, leave one active, then measure the delta after shortened hysteresis parks hidden views.
// Companion reveal benchmark measures the return cost.

import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { execFileSync } from 'node:child_process'
import {
  collectRendererDiagnostics,
  connectToApp,
  installRendererProbe,
  launchDevApp,
  pickFreePort,
  stopDevApp,
  waitForStoreReady
} from '../../../config/scripts/windows-apphang-repro/electron-dev-session.mjs'
import {
  delay as sleep,
  pollUntil
} from '../../../config/scripts/windows-apphang-repro/repro-timing.mjs'
import {
  activateWorktreeTerminal,
  createLocalRepoFixture,
  createShortUserDataDirectory,
  finishTerminalBenchmark,
  readWorktreePtyId,
  setupWorkspaces,
  waitForBoundTerminal,
  writeScrollback
} from './terminal-benchmark-fixture.mjs'

const PARK_DELAY_MS = 1_500
const SETTLE_AFTER_PARK_MS = 4_000
// Keep root short for macOS’s ~104-char Unix socket limit; longer temp paths break daemon startup and snapshot-backed parking.
const shortRoot = path.join(os.homedir(), '.ocpr')

function parseArgs() {
  const args = {
    label: 'run',
    worktrees: 8,
    scrollbackLines: 5000,
    reportPath: null,
    keep: false
  }
  for (const arg of process.argv.slice(2)) {
    if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: node tests/tools/benchmarks/terminal-cold-park-resource-bench.mjs [--label=name] [--worktrees=N] [--scrollback-lines=N] [--report=path] [--keep]'
      )
      process.exit(0)
    }
    if (arg === '--keep') {
      args.keep = true
      continue
    }
    const [name, value] = arg.split('=', 2)
    if (name === '--label') {
      args.label = value?.trim() || 'run'
    } else if (name === '--worktrees') {
      args.worktrees = Math.max(2, Number(value) || 8)
    } else if (name === '--scrollback-lines') {
      args.scrollbackLines = Math.max(0, Number(value) || 0)
    } else if (name === '--report') {
      args.reportPath = value
    }
  }
  return args
}

async function listWorktrees(page, repoId) {
  return page.evaluate(async (id) => {
    await window.__store
      ?.getState?.()
      ?.fetchWorktrees?.(id, { requireAuthoritative: true })
      .catch(() => undefined)
    const state = window.__store?.getState?.()
    const list = state?.worktreesByRepo?.[id] ?? []
    return list.map((w) => ({
      id: w.id,
      path: w.path,
      isMainWorktree: w.isMainWorktree
    }))
  }, repoId)
}

async function primeScrollback(page, worktreeId, lineCount) {
  if (lineCount <= 0) {
    return 0
  }
  const ptyId = await page.evaluate(readWorktreePtyId, worktreeId)
  if (!ptyId) {
    return 0
  }
  const cmd = `awk 'BEGIN{for(i=0;i<${lineCount};i++)printf "%04d %s\\n", i, "cold-park-resource-scrollback-priming-line-padding-to-eighty-cols"}'\n`
  return writeScrollback(page, worktreeId, ptyId, cmd, lineCount * 30)
}

async function setParkingEnabled(page, enabled) {
  await page.evaluate(async (value) => {
    const store = window.__store
    await store.getState().updateSettings?.({ terminalHiddenViewParking: value })
  }, enabled)
}

const toMB = (bytes) => (bytes == null ? null : Math.round((bytes / 1048576) * 10) / 10)

// Force repeated GC for lazily reclaimed xterm typed arrays, then read app process memory, renderer heap and pane/WebGL counts.
async function measureResources(page, cdp) {
  // Repeat GC with settling gaps so delayed collection cannot hide released typed-array storage.
  for (let i = 0; i < 4; i++) {
    await cdp.send('HeapProfiler.collectGarbage').catch(() => undefined)
    await sleep(400)
  }
  const metrics = await cdp.send('Performance.getMetrics').catch(() => ({ metrics: [] }))
  const metricMap = Object.fromEntries((metrics.metrics ?? []).map((m) => [m.name, m.value]))
  const renderer = await page.evaluate(async () => {
    const managers = window.__paneManagers
    let attachedWebgl = 0
    let paneCount = 0
    for (const [, manager] of managers?.entries?.() ?? []) {
      const diags = manager?.getRenderingDiagnostics?.() ?? []
      paneCount += diags.length
      for (const d of diags) {
        if (d.hasWebgl) {
          attachedWebgl += 1
        }
      }
    }
    const mem = performance?.memory ?? null
    // Use getAppMetrics process memory to include main’s daemon-snapshot cost, absent from renderer heap.
    const snapshot = await window.api?.memory?.getSnapshot?.().catch(() => null)
    return {
      paneManagerCount: managers?.size ?? 0,
      terminalPaneCount: paneCount,
      attachedWebglContexts: attachedWebgl,
      rendererJsHeapUsedMB: mem ? Math.round((mem.usedJSHeapSize / 1048576) * 10) / 10 : null,
      appMemory: snapshot?.app
        ? {
            totalMB: Math.round(((snapshot.app.memory ?? 0) / 1048576) * 10) / 10,
            mainMB: Math.round(((snapshot.app.main?.memory ?? 0) / 1048576) * 10) / 10,
            rendererMB: Math.round(((snapshot.app.renderer?.memory ?? 0) / 1048576) * 10) / 10,
            otherMB: Math.round(((snapshot.app.other?.memory ?? 0) / 1048576) * 10) / 10
          }
        : null
    }
  })
  return {
    ...renderer,
    cdpJsHeapUsedMB: toMB(metricMap.JSHeapUsedSize),
    cdpNodes: metricMap.Nodes ?? null,
    cdpLayoutCount: metricMap.LayoutCount ?? null
  }
}

async function main() {
  const args = parseArgs()
  const startedAt = Date.now()
  const report = {
    label: args.label,
    startedAt: new Date(startedAt).toISOString(),
    platform: `${process.platform} ${os.release()}`,
    parkDelayMs: PARK_DELAY_MS,
    args: { worktrees: args.worktrees, scrollbackLines: args.scrollbackLines },
    states: {},
    cleanupErrors: []
  }
  let fixture = null
  let userDataDir = null
  let launched = null
  let browser = null
  let page = null
  try {
    fixture = createLocalRepoFixture({
      shortRoot,
      title: 'cold-park resource',
      worktreeCount: args.worktrees
    })
    const cdpPort = await pickFreePort()
    userDataDir = createShortUserDataDirectory(shortRoot)
    process.env.MIO_E2E_TERMINAL_PARKING_DELAY_MS = String(PARK_DELAY_MS)
    console.log(
      `[cold-park-res] fixture=${fixture.baseDir} userData=${userDataDir} cdp=${cdpPort} worktrees=${args.worktrees}`
    )
    launched = launchDevApp({ cdpPort, userDataDir })
    const connected = await connectToApp(cdpPort)
    browser = connected.browser
    page = connected.page
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Performance.enable').catch(() => undefined)
    await cdp.send('HeapProfiler.enable').catch(() => undefined)
    await waitForStoreReady(page)
    await installRendererProbe(page)
    const setup = await setupWorkspaces(page, fixture, { includeWorktrees: false })
    const worktrees = await pollUntil(
      'worktrees registered',
      () => listWorktrees(page, setup.repoId),
      (list) => Array.isArray(list) && list.length >= args.worktrees,
      45_000,
      500
    )
    console.log(`[cold-park-res] ${worktrees.length} worktrees registered`)
    const primary = worktrees.find((w) => w.isMainWorktree) ?? worktrees[0]
    const anotherWorktree = worktrees.find((w) => w.id !== primary.id)

    // Keep parking off while mounting/filling every terminal for baseline.
    await setParkingEnabled(page, false)
    for (const wt of worktrees) {
      await activateWorktreeTerminal(page, wt.id)
      await waitForBoundTerminal(page, wt.id)
      await primeScrollback(page, wt.id, args.scrollbackLines)
    }
    // Activate primary while all other views remain mounted under disabled parking.
    await activateWorktreeTerminal(page, primary.id)
    await sleep(SETTLE_AFTER_PARK_MS)
    report.states.parkingOff = await measureResources(page, cdp)
    console.log(`[cold-park-res] parkingOff: ${JSON.stringify(report.states.parkingOff)}`)

    // Enable parking and toggle focus to reevaluate shortened hysteresis.
    await setParkingEnabled(page, true)
    await sleep(PARK_DELAY_MS + 500)
    // Re-focus primary to trigger the park policy effect re-run for the others.
    await activateWorktreeTerminal(page, anotherWorktree.id)
    await activateWorktreeTerminal(page, primary.id)
    await sleep(SETTLE_AFTER_PARK_MS)
    report.states.parkingOn = await measureResources(page, cdp)
    console.log(`[cold-park-res] parkingOn: ${JSON.stringify(report.states.parkingOn)}`)

    const off = report.states.parkingOff
    const on = report.states.parkingOn
    const subMB = (a, b) => (a != null && b != null ? Math.round((a - b) * 10) / 10 : null)
    report.delta = {
      paneManagersReleased: off.paneManagerCount - on.paneManagerCount,
      webglContextsReleased: off.attachedWebglContexts - on.attachedWebglContexts,
      cdpJsHeapSavedMB: subMB(off.cdpJsHeapUsedMB, on.cdpJsHeapUsedMB),
      rendererJsHeapSavedMB: subMB(off.rendererJsHeapUsedMB, on.rendererJsHeapUsedMB),
      appTotalSavedMB: subMB(off.appMemory?.totalMB, on.appMemory?.totalMB),
      appRendererSavedMB: subMB(off.appMemory?.rendererMB, on.appMemory?.rendererMB),
      appMainSavedMB: subMB(off.appMemory?.mainMB, on.appMemory?.mainMB),
      domNodesReleased:
        off.cdpNodes != null && on.cdpNodes != null ? off.cdpNodes - on.cdpNodes : null
    }
    report.finalDiagnostics = await collectRendererDiagnostics(page)
  } finally {
    report.elapsedMs = Date.now() - startedAt
    if (browser) {
      await browser.close().catch(() => undefined)
    }
    if (launched) {
      try {
        await stopDevApp(launched.child)
        // stopDevApp kills only top-level Vite on macOS/Linux; reap surviving Electron descendants so repeated benches cannot saturate the machine.
        if (launched.child?.pid && process.platform !== 'win32') {
          try {
            execFileSync('pkill', ['-9', '-P', String(launched.child.pid)], { stdio: 'ignore' })
          } catch {
            /* no descendants left — fine */
          }
        }
      } catch (error) {
        report.cleanupErrors.push(error instanceof Error ? error.message : String(error))
      }
      report.appLogsTail = launched.logs.slice(-40)
    }
    finishTerminalBenchmark('cold-park-res', { args, report, fixture, userDataDir })
    if (report.delta) {
      const d = report.delta
      console.log(
        `[cold-park-res] DELTA (off−on): paneManagers=${d.paneManagersReleased} webglContexts=${d.webglContextsReleased} domNodes=${d.domNodesReleased}`
      )
      console.log(
        `[cold-park-res]   memory saved: appTotal=${d.appTotalSavedMB}MB (renderer=${d.appRendererSavedMB}MB main=${d.appMainSavedMB}MB) rendererJsHeap=${d.rendererJsHeapSavedMB}MB cdpJsHeap=${d.cdpJsHeapSavedMB}MB`
      )
      if (report.states.parkingOff?.appMemory && report.states.parkingOn?.appMemory) {
        console.log(
          `[cold-park-res]   appTotal off=${report.states.parkingOff.appMemory.totalMB}MB on=${report.states.parkingOn.appMemory.totalMB}MB`
        )
      }
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack || error.message : String(error))
  process.exit(1)
})
