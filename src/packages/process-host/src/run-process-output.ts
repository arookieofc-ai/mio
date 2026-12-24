import type { ChildProcess } from 'node:child_process'
import type { createOutputSink } from './bounded-output-sink'
import type { ProcessResult, ProcessSpec } from './process-spec'

type OutputSink = ReturnType<typeof createOutputSink>

export function attachRunProcessOutputCapture({
  child,
  stdout,
  stderr,
  spec,
  stopAndSettle
}: {
  child: ChildProcess
  stdout: OutputSink
  stderr: OutputSink
  spec: ProcessSpec
  stopAndSettle: () => void
}): void {
  child.stdout?.on('data', (chunk: Buffer | string) => {
    stdout.write(chunk)
    spec.onStdout?.(chunk)
    if (spec.killOnOutputLimit && stdout.truncated()) {
      stopAndSettle()
    }
  })
  child.stderr?.on('data', (chunk: Buffer | string) => {
    stderr.write(chunk)
    spec.onStderr?.(chunk)
    if (spec.killOnOutputLimit && stderr.truncated()) {
      stopAndSettle()
    }
    if (typeof spec.terminationBarrier === 'object') {
      spec.terminationBarrier.observeStderr?.(chunk)
    }
  })
  // Stream errors (including stdin EPIPE) are otherwise uncaught; the exit still reaches callers.
  for (const stream of [child.stdin, child.stdout, child.stderr]) {
    stream?.on('error', () => {})
  }
}

export function runProcessResultFromClose({
  code,
  signal,
  spec,
  stdout,
  stderr,
  timedOut
}: {
  code: number | null
  signal: NodeJS.Signals | null
  spec: ProcessSpec
  stdout: OutputSink
  stderr: OutputSink
  timedOut: boolean
}): ProcessResult {
  return {
    code,
    signal,
    stdout: spec.captureStdoutAsBytes ? '' : stdout.text(),
    ...(spec.captureStdoutAsBytes ? { stdoutBytes: stdout.buffer() } : {}),
    stderr: spec.captureStderrAsBytes ? '' : stderr.text(),
    ...(spec.captureStderrAsBytes ? { stderrBytes: stderr.buffer() } : {}),
    timedOut,
    outputTruncated: stdout.truncated() || stderr.truncated(),
    stdoutTruncated: stdout.truncated(),
    stderrTruncated: stderr.truncated()
  }
}
