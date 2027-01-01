import * as z from 'zod'
import { lazyStrictZodObject, lazyZodObject, lazyZodSchema } from '../schema/lazy-zod-schema'
import { BOT_TOOL_NAME_PATTERN, BotToolInputSchema } from '../bot-tools'
import { OptionalString } from './rpc-param-primitives'

// Absent botId: the bot whose chat ran the command.
const Target = { botId: OptionalString, callerSessionId: OptionalString }
const ToolName = lazyZodSchema(() =>
  z.string().regex(BOT_TOOL_NAME_PATTERN, 'A tool name is letters, digits, - and _')
)

export const BotToolsList = lazyZodSchema(() => z.object(Target))
// remote: only the URL servers, so the check starts no command.
export const BotToolProblems = lazyZodObject(() => ({
  ...Target,
  scope: z.enum(['all', 'remote']).optional()
}))

const BotToolPasteAdd = lazyStrictZodObject(() => ({
  ...Target,
  // An MCP server's URL, or the command line that starts it.
  source: z.string().trim().min(1, 'Paste a URL or the command that starts the server').max(4096),
  name: ToolName.optional()
}))

export const BotToolAdd = lazyZodSchema(() =>
  z.union([BotToolPasteAdd, z.strictObject({ ...Target, config: BotToolInputSchema })])
)
export const BotToolUpdate = lazyStrictZodObject(() => ({
  ...Target,
  name: ToolName,
  version: z.string().regex(/^[a-f0-9]{64}$/),
  config: BotToolInputSchema
}))

export const BotToolTarget = lazyZodObject(() => ({ ...Target, name: ToolName }))

// Whether the bot's sessions also take its host's MCP server list.
export const BotToolsSetHostMcpServers = lazyStrictZodObject(() => ({
  ...Target,
  enabled: z.boolean()
}))

// The address a sign-in's browser ended on, for a host the browser couldn't reach.
export const BotToolFinishSignIn = lazyZodObject(() => ({
  ...Target,
  name: ToolName,
  address: z.string().trim().min(1, 'Paste the address the sign-in page ended on').max(8192)
}))

// Mio's own sign-in run on the bot's host for the calling device. `routed`: the device opens the
// page in Mio's browser routed to the host, whose own listener takes the return; `paste`: the device
// sends back the query of the address its browser ended on.
export const BotToolSignInStart = lazyZodObject(() => ({
  ...Target,
  name: ToolName,
  mode: z.enum(['routed', 'paste'])
}))
const SignInFlow = {
  callerSessionId: OptionalString,
  flowId: lazyZodSchema(() => z.string().min(1).max(64))
}
export const BotToolSignInFlow = lazyZodSchema(() => z.object(SignInFlow))
export const BotToolSignInWait = lazyZodObject(() => ({
  ...SignInFlow,
  afterRevision: z.number().int().nonnegative().default(0)
}))
// Only the query the browser returned with; the host never fetches a client's address.
export const BotToolSignInFinish = lazyZodObject(() => ({
  ...SignInFlow,
  query: z.string().trim().min(1).max(8_192)
}))

export type BotToolsTargetParams = z.infer<typeof BotToolsList>
