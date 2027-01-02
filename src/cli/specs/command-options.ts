import { CLI_GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import type { CommandSpec } from '../discovery/command-spec'

type CommandDetails = Omit<CommandSpec, 'path' | 'usage' | 'allowedFlags'>

// Use for commands whose flags follow help order after the base flags and positionals.
export function commandWithFlags(baseFlags: readonly string[]) {
  return (syntax: string, details: CommandDetails): CommandSpec => {
    const { aliases, destructive, hidden, summary, ...options } = details
    const [name] = syntax.split(/ (?=[^a-z])/, 1)
    const flags = new Set([...baseFlags, ...(details.positionalArgs ?? [])])
    for (const [, flag] of syntax.matchAll(/--([a-z][\w-]*)/g)) {
      flags.add(flag)
    }
    return {
      path: name.split(' '),
      ...(aliases && { aliases }),
      ...(destructive !== undefined && { destructive }),
      ...(hidden !== undefined && { hidden }),
      summary,
      usage: `mio ${syntax} [--json]`,
      allowedFlags: [...flags],
      ...options
    }
  }
}

export const commandSpec = commandWithFlags(CLI_GLOBAL_FLAGS)

export type CommandOption = { name: string; usage: string }

export function required(name: string, value = `<${name}>`): CommandOption {
  return { name, usage: `--${name} ${value}` }
}

export function optional(name: string, value?: string): CommandOption {
  return { name, usage: value ? `[--${name} ${value}]` : `[--${name}]` }
}

export function command(name: string, summary: string, ...options: CommandOption[]): CommandSpec {
  return {
    path: name.split(' '),
    summary,
    usage: [`mio ${name}`, ...options.map((option) => option.usage), '[--json]'].join(' '),
    allowedFlags: [...CLI_GLOBAL_FLAGS, ...options.map((option) => option.name)]
  }
}
