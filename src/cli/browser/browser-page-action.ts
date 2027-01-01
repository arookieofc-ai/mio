import type { CommandHandler, HandlerContext } from '../dispatch/dispatch'
import { getRequiredStringFlag } from '../arguments/flags'
import { printResult } from '../output/command-result-output'
import { getBrowserCommandTarget } from './browser-command-target'

type BrowserMethod = `browser.${string}`

type PageRequest<Result> = {
  params: Record<string, unknown>
  format: (result: Result) => string
}

export function pageRequest<Result = unknown>(
  method: BrowserMethod,
  prepare: (context: HandlerContext) => PageRequest<Result> | Promise<PageRequest<Result>>
): CommandHandler {
  return async (context) => {
    // Resolve the lazy runtime client before flag errors or stdin reads.
    const { flags, client, cwd, json } = context
    const { params, format } = await prepare(context)
    const target = await getBrowserCommandTarget(flags, cwd, client)
    const response = await client.call<Result>(method, { ...params, ...target })
    printResult(response, json, format)
  }
}

export function pageAction<Result = unknown>(
  method: BrowserMethod,
  format: (result: Result) => string,
  readParams?: (flags: HandlerContext['flags']) => Record<string, unknown>
): CommandHandler {
  return pageRequest<Result>(method, ({ flags }) => ({
    params: readParams?.(flags) ?? {},
    format
  }))
}

export function stringAction<Result = unknown>(
  method: BrowserMethod,
  flag: string,
  format: (result: Result, value: string) => string
): CommandHandler {
  return pageRequest<Result>(method, ({ flags }) => {
    const value = getRequiredStringFlag(flags, flag)
    return { params: { [flag]: value }, format: (result) => format(result, value) }
  })
}
