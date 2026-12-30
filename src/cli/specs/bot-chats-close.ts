import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import type { CommandSpec } from '../discovery/command-spec'

export const BOT_CHATS_CLOSE_COMMAND_SPEC: CommandSpec = {
  path: ['bot', 'chats', 'close'],
  summary: 'Close chats a bot is done with; their history stays and they can be opened again',
  usage: 'mio bot chats close <chat-id>... [--bot <name>] [--json]',
  allowedFlags: [...GLOBAL_FLAGS, 'bot', 'chat'],
  positionalArgs: ['chat'],
  variadicPositional: true,
  repeatableFlags: ['chat'],
  destructive: true,
  notes: [
    'A bot lives on the computer that runs the command, in ~/.mio/bots/<name>.',
    "Run from a bot's chat it closes that bot's own chats; --bot closes another bot's.",
    'A closed chat stops and leaves the active list. Use mio bot chats --all to list earlier chats.',
    'Left open, each with the reason: a Home Chat, the chat you run this from, a chat that is working or waits for an answer, one with open items, workers, unread mail or an automation, one that answers Slack or another app, a group chat, or one someone is looking at.',
    'Takes up to 100 ids at once, as `mio bot chats` prints them. To close all old chats, take the ids from `mio bot chats --json` by lastActivityAt and pass them on: what must stay open does.'
  ],
  examples: [
    'mio bot chats close chat:mio_session_id:2f9e... --bot ranger',
    "mio bot chats --bot ranger --json | jq -r '.result.chats[] | select(.lastActivityAt < (now - 7*86400)*1000) | .id' | xargs -r -n 100 mio bot chats close --bot ranger"
  ]
}
