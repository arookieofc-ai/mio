import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'

export const BOT_COMPOSIO_COMMAND_SPECS: CommandSpec[] = [
  commandSpec('bot composio setup [--app <slug>] [--name <app name>]', {
    summary:
      "Put the next Composio setup card in this bot's chat: the owner's key, then the app's sign-in",
    notes: [
      "Run it from the bot's chat. Mio draws the card from its own state; you can't post cards yourself.",
      'The owner\'s clicks reach you as "Card composio-setup/<card> answered: …". Run it again with --app after the key is added if you had no app then.'
    ]
  }),
  commandSpec('bot composio events --hook <hook id> --trigger <TRIGGER_SLUG> [--config <json>]', {
    summary:
      "Put the card in this bot's chat that sends a Composio trigger's events to one of its webhooks",
    notes: [
      "Make the webhook's automation first; `mio webhooks list --bot <name>` gives its hook id.",
      "One click on the card points the Composio project's events at the hook, saves Composio's signing secret on it and turns the trigger on. Your owner's answer reaches you as \"Card composio-setup/events answered: …\"."
    ]
  })
]
