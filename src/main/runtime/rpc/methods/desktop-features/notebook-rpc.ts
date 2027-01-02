import { readdir } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { z } from 'zod'
import { runProcess, spawnProcess } from '@mio/process-host'
import { defineStreamingMethod } from '../../core'
import { hostAdminMethod, workspaceMethod } from '../method-by-permission'
import {
  KERNEL_OUTPUT_TYPES,
  type CreateVenvResult,
  type KernelFrame,
  type KernelFrameEvent,
  type KernelStartResult,
  type PythonEnvironment
} from '../../../../../shared/editor/notebooks/notebook-kernel-types'
import {
  NotebookCreateVenvParams,
  NotebookDescribePythonParams,
  NotebookExecuteParams,
  NotebookFilePathParams,
  NotebookInstallIpykernelParams,
  NotebookListPythonParams,
  NotebookStartKernelParams
} from '../../../../../shared/rpc-contract/desktop-features/desktop-feature-params'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import {
  checkPythonExternallyManaged,
  hasPythonIpykernel,
  isExecutablePythonFile,
  listPythonEnvironments,
  pythonBinaryInVenv,
  readPythonVersion
} from './notebook-python-discovery'

const KERNEL_DRIVER_PY = [
  'import io, json, sys, traceback, contextlib',
  'ns = {"__name__": "__main__"}',
  'count = 0',
  'def emit(obj):',
  '    sys.__stdout__.write(json.dumps(obj) + "\\n")',
  '    sys.__stdout__.flush()',
  'for raw in sys.stdin:',
  '    line = raw.strip()',
  '    if not line:',
  '        continue',
  '    req = json.loads(line)',
  '    code = req.get("code", "")',
  '    count += 1',
  '    out_buf = io.StringIO()',
  '    err_buf = io.StringIO()',
  '    status = "ok"',
  '    try:',
  '        with contextlib.redirect_stdout(out_buf), contextlib.redirect_stderr(err_buf):',
  '            try:',
  '                compiled = compile(code, "<cell>", "eval")',
  '                val = eval(compiled, ns)',
  '                if val is not None:',
  '                    emit({"type": "execute_result", "content": {"execution_count": count, "data": {"text/plain": repr(val)}, "metadata": {}}})',
  '            except SyntaxError:',
  '                exec(compile(code, "<cell>", "exec"), ns)',
  '    except KeyboardInterrupt:',
  '        status = "error"',
  '        emit({"type": "error", "content": {"ename": "KeyboardInterrupt", "evalue": "", "traceback": ["KeyboardInterrupt"]}})',
  '    except BaseException as exc:',
  '        status = "error"',
  '        tb = traceback.format_exc().splitlines()',
  '        emit({"type": "error", "content": {"ename": type(exc).__name__, "evalue": str(exc), "traceback": tb}})',
  '    out_text = out_buf.getvalue()',
  '    err_text = err_buf.getvalue()',
  '    if out_text:',
  '        emit({"type": "stream", "content": {"name": "stdout", "text": out_text}})',
  '    if err_text:',
  '        emit({"type": "stream", "content": {"name": "stderr", "text": err_text}})',
  '    emit({"type": "done", "status": status, "execution_count": count})'
].join('\n')

const KernelFrameSchema = lazyZodSchema(() =>
  z.union([
    z.object({ type: z.enum(KERNEL_OUTPUT_TYPES), content: z.record(z.string(), z.unknown()) }),
    z.object({
      type: z.literal('done'),
      status: z.string(),
      execution_count: z.number().nullable()
    }),
    z.object({ type: z.literal('exit'), detail: z.string() })
  ])
)

type RunningKernel = {
  filePath: string
  python: string
  child: ReturnType<typeof spawnProcess>
  stderrTail: string
  lineBuffer: string
}

const activeKernels = new Map<string, RunningKernel>()
const frameListeners = new Set<(event: KernelFrameEvent) => void>()

function emitKernelFrame(filePath: string, frame: KernelFrame): void {
  for (const listener of frameListeners) {
    listener({ filePath, frame })
  }
}

function stopKernelForPath(filePath: string): void {
  const existing = activeKernels.get(filePath)
  if (!existing) {
    return
  }
  activeKernels.delete(filePath)
  try {
    existing.child.kill()
  } catch {
    // Already exited
  }
}

export const NOTEBOOK_RPC_METHODS = [
  workspaceMethod('notebook.listPythonEnvironments', NotebookListPythonParams, async (params) =>
    listPythonEnvironments(params.filePath, params.rootPath, params.runWorkspaceInterpreters)
  ),
  workspaceMethod(
    'notebook.describePython',
    NotebookDescribePythonParams,
    async (params): Promise<PythonEnvironment | null> => {
      if (!(await isExecutablePythonFile(params.path))) {
        return null
      }
      const version = await readPythonVersion(params.path)
      return version ? { path: params.path, name: basename(params.path, '.exe'), version } : null
    }
  ),
  hostAdminMethod(
    'notebook.startKernel',
    NotebookStartKernelParams,
    async (params): Promise<KernelStartResult> => {
      if (!(await isExecutablePythonFile(params.python))) {
        return { status: 'failed', detail: `Python interpreter not found: ${params.python}` }
      }
      if (!(await hasPythonIpykernel(params.python))) {
        return {
          status: 'missing-ipykernel',
          externallyManaged: await checkPythonExternallyManaged(params.python)
        }
      }
      stopKernelForPath(params.filePath)
      const cwd = dirname(params.filePath)
      const child = spawnProcess({
        program: params.python,
        args: ['-u', '-c', KERNEL_DRIVER_PY],
        cwd: (await readdir(cwd).then(
          () => true,
          () => false
        ))
          ? cwd
          : undefined
      })
      const kernel: RunningKernel = {
        filePath: params.filePath,
        python: params.python,
        child,
        stderrTail: '',
        lineBuffer: ''
      }
      activeKernels.set(params.filePath, kernel)
      child.stdout?.on('data', (chunk: Buffer | string) => {
        kernel.lineBuffer += chunk.toString()
        const lines = kernel.lineBuffer.split('\n')
        kernel.lineBuffer = lines.pop() ?? ''
        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed) {
            continue
          }
          try {
            const parsed = KernelFrameSchema.safeParse(JSON.parse(trimmed))
            if (parsed.success) {
              emitKernelFrame(params.filePath, parsed.data)
            }
          } catch {
            // Ignore non-JSON noise
          }
        }
      })
      child.stderr?.on('data', (chunk: Buffer | string) => {
        kernel.stderrTail = (kernel.stderrTail + chunk.toString()).slice(-2000)
      })
      child.on('exit', () => {
        if (activeKernels.get(params.filePath) === kernel) {
          activeKernels.delete(params.filePath)
          emitKernelFrame(params.filePath, { type: 'exit', detail: kernel.stderrTail.trim() })
        }
      })
      return { status: 'ready' }
    }
  ),
  hostAdminMethod(
    'notebook.installIpykernel',
    NotebookInstallIpykernelParams,
    async (params): Promise<{ ok: boolean; detail: string }> => {
      try {
        const res = await runProcess({
          program: params.python,
          args: ['-m', 'pip', 'install', 'ipykernel'],
          timeoutMs: 180_000
        })
        return res.code === 0
          ? { ok: true, detail: res.stdout.trim() }
          : { ok: false, detail: (res.stderr || res.stdout).trim() || 'pip install failed' }
      } catch (error) {
        return { ok: false, detail: error instanceof Error ? error.message : String(error) }
      }
    }
  ),
  hostAdminMethod(
    'notebook.createVenv',
    NotebookCreateVenvParams,
    async (params): Promise<CreateVenvResult> => {
      const venvDir = join(params.rootPath ?? dirname(params.filePath), '.venv')
      try {
        const createRes = await runProcess({
          program: params.python,
          args: ['-m', 'venv', venvDir],
          timeoutMs: 120_000
        })
        if (createRes.code !== 0) {
          return {
            ok: false,
            detail: (createRes.stderr || createRes.stdout).trim() || 'Failed to create .venv'
          }
        }
        const venvPython = pythonBinaryInVenv(venvDir)
        const pipRes = await runProcess({
          program: venvPython,
          args: ['-m', 'pip', 'install', 'ipykernel'],
          timeoutMs: 180_000
        })
        if (pipRes.code !== 0) {
          return {
            ok: false,
            detail:
              (pipRes.stderr || pipRes.stdout).trim() || 'Failed to install ipykernel in .venv'
          }
        }
        const version = await readPythonVersion(venvPython)
        return {
          ok: true,
          environment: { path: venvPython, name: '.venv', ...(version ? { version } : {}) }
        }
      } catch (error) {
        return { ok: false, detail: error instanceof Error ? error.message : String(error) }
      }
    }
  ),
  hostAdminMethod('notebook.execute', NotebookExecuteParams, async (params) => {
    const kernel = activeKernels.get(params.filePath)
    if (!kernel || !kernel.child.stdin || kernel.child.killed) {
      emitKernelFrame(params.filePath, { type: 'exit', detail: 'Kernel is not running.' })
      return { ok: false as const }
    }
    kernel.child.stdin.write(`${JSON.stringify({ code: params.code })}\n`)
    return { ok: true as const }
  }),
  hostAdminMethod('notebook.interrupt', NotebookFilePathParams, async (params) => {
    const kernel = activeKernels.get(params.filePath)
    if (kernel && !kernel.child.killed) {
      try {
        kernel.child.kill('SIGINT')
      } catch {
        // Ignore
      }
    }
    return { ok: true as const }
  }),
  hostAdminMethod('notebook.shutdownKernel', NotebookFilePathParams, async (params) => {
    stopKernelForPath(params.filePath)
    return { ok: true as const }
  }),
  defineStreamingMethod({
    name: 'notebook.subscribeFrames',
    permission: 'workspace',
    params: null,
    handler: async (_params, ctx, emit) => {
      await new Promise<void>((resolvePromise) => {
        const listener = (event: KernelFrameEvent): void => emit({ type: 'frame', event })
        frameListeners.add(listener)
        const subscriptionId = `notebook-frames-${ctx.connectionId ?? 'local'}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
        ctx.runtime.registerSubscriptionCleanup(
          subscriptionId,
          () => {
            frameListeners.delete(listener)
            emit({ type: 'end' })
            resolvePromise()
          },
          ctx.connectionId
        )
        emit({ type: 'ready', subscriptionId })
      })
    }
  })
]
