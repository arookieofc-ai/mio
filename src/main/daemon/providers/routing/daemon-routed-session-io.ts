import type { DaemonPtyAdapter } from '../adapter/daemon-pty-adapter'
import type { WriteSettlement } from '../../../../shared/terminal/pty/lifecycle/pty-write-settlement'

type RoutedAdapterResolver = (sessionId: string) => DaemonPtyAdapter

export function writeRoutedDaemonSession(
  adapterFor: RoutedAdapterResolver,
  id: string,
  data: string
): boolean {
  return adapterFor(id).write(id, data)
}

export function writeRoutedDaemonSessionWithSettlement(
  adapterFor: RoutedAdapterResolver,
  id: string,
  data: string
): Promise<WriteSettlement> {
  return adapterFor(id).writeWithSettlement(id, data)
}

export function resizeRoutedDaemonSession(
  adapterFor: RoutedAdapterResolver,
  id: string,
  cols: number,
  rows: number
): void {
  adapterFor(id).resize(id, cols, rows)
}

export function pauseRoutedDaemonSessionProducer(
  adapterFor: RoutedAdapterResolver,
  id: string
): void {
  adapterFor(id).pauseProducer(id)
}

export function resumeRoutedDaemonSessionProducer(
  adapterFor: RoutedAdapterResolver,
  id: string
): void {
  adapterFor(id).resumeProducer(id)
}

export function setRoutedDaemonSessionBackgrounded(
  adapterFor: RoutedAdapterResolver,
  id: string,
  background: boolean
): void {
  adapterFor(id).setPtyBackgrounded(id, background)
}

export async function sendRoutedDaemonSessionSignal(
  adapterFor: RoutedAdapterResolver,
  id: string,
  signal: string
): Promise<void> {
  await adapterFor(id).sendSignal(id, signal)
}

export async function getRoutedDaemonSessionCwd(
  adapterFor: RoutedAdapterResolver,
  id: string
): Promise<string> {
  return adapterFor(id).getCwd(id)
}

export function getRoutedDaemonSessionInitialCwd(
  adapterFor: RoutedAdapterResolver,
  id: string
): Promise<string> {
  return adapterFor(id).getInitialCwd(id)
}

export async function getRoutedDaemonSessionAppliedSize(
  adapterFor: RoutedAdapterResolver,
  id: string
): Promise<{ cols: number; rows: number } | null> {
  return (await adapterFor(id).getAppliedSize?.(id)) ?? null
}

export function acknowledgeRoutedDaemonDataEvent(
  adapterFor: RoutedAdapterResolver,
  id: string,
  charCount: number
): void {
  adapterFor(id).acknowledgeDataEvent(id, charCount)
}

export function hasRoutedDaemonChildProcesses(
  adapterFor: RoutedAdapterResolver,
  id: string
): Promise<boolean> {
  return adapterFor(id).hasChildProcesses(id)
}

export function getRoutedDaemonBufferSnapshot(
  adapterFor: RoutedAdapterResolver,
  id: string,
  opts?: Parameters<DaemonPtyAdapter['getBufferSnapshot']>[1]
) {
  return adapterFor(id).getBufferSnapshot(id, opts)
}

export function clearRoutedDaemonBuffer(
  adapterFor: RoutedAdapterResolver,
  id: string
): Promise<void> {
  return adapterFor(id).clearBuffer(id)
}

export function resetRoutedDaemonInputModes(
  adapterFor: RoutedAdapterResolver,
  id: string
): Promise<void> {
  return adapterFor(id).resetInputModes(id)
}
