import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'

// Separate from `mio account` (agent accounts): this is the host's own Mio account.
export const AUTH_COMMAND_SPECS: CommandSpec[] = [
  commandSpec('auth login [--org <id|name>] [--switch]', {
    summary: "Sign this host's Mio in to your Mio account",
    notes: [
      'Prints a link to open in any browser, and a code. Sign in there, check the page shows the same code, and approve; nothing is pasted back.',
      'The running Mio on this host keeps the sign-in; this command never writes it. Start Mio on this host first.',
      '--switch replaces an account that is already signed in. --org picks the organization when you belong to more than one.'
    ],
    examples: ['mio auth login', 'mio auth login --org Acme', 'mio auth login --switch']
  }),
  commandSpec('auth status', {
    summary: "Show which Mio account this host's Mio is signed in to",
    notes: ['Exits 0 when signed in and 1 otherwise.'],
    examples: ['mio auth status']
  }),
  commandSpec('auth logout', {
    summary: "Sign this host's Mio out of its Mio account",
    examples: ['mio auth logout']
  })
]
