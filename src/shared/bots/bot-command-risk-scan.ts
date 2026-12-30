import { getCommandTokenPathBasename } from '../shell/command-resolution/command-token-scanner'

export type BotCommandRisk = 'pipe-to-shell' | 'sudo' | 'sends-file'

const FETCH_TOOLS = new Set([
  'curl',
  'wget',
  'irm',
  'iwr',
  'invoke-restmethod',
  'invoke-webrequest'
])
const SHELLS = new Set([
  'sh',
  'bash',
  'zsh',
  'dash',
  'ksh',
  'fish',
  'pwsh',
  'powershell',
  'cmd',
  'iex',
  'invoke-expression',
  'python',
  'python3',
  'node',
  'perl',
  'ruby'
])
const COMMAND_SEPARATORS = new Set(['|', '||', '&&', ';'])
// `bash <(curl …)`, `sh -c "$(curl …)"`, `iex (irm …)` and `iex ((New-Object Net.WebClient).DownloadString(…))`
// run a download as surely as a pipe does.
const FETCH_SUBSTITUTION =
  /(?:<\(|\$\(|\b(?:iex|invoke-expression)\s*\(+)\s*(?:curl|wget|irm|iwr|invoke-restmethod|invoke-webrequest)\b|\b(?:iex|invoke-expression)\s*\(+\s*new-object\b/i
// Options where a leading `@` tells curl to read body data from a file.
const DATA_OPTION = /^(?:-d|--data(?:-binary|-urlencode|-ascii)?|--json)$/
const FORM_OPTION = /^(?:-F|--form)$/
const UPLOAD_OPTION = /^(?:-T|--upload-file)$/
// A quoted Windows path such as "C:\Program Files\sudo.exe": one word where it names the command, as a shell reads it.
const COMMAND_WORD = /"[a-z]:[\\/][^"|&;]*"|\S+/gi

/** Whether the word at `index` is where a command starts: first, or after a pipe, &&, ; or a `$` prompt. */
function startsCommand(words: readonly string[], index: number): boolean {
  return index === 0 || COMMAND_SEPARATORS.has(words[index - 1]) || words[index - 1] === '$'
}

/** The line's words, with pipes, && and ; as words of their own and quotes stripped. */
function commandWords(line: string): string[] {
  const words: string[] = []
  for (const token of line.replace(/\|\|?|&&|;/g, ' $& ').match(COMMAND_WORD) ?? []) {
    const quotedArgument = token.startsWith('"') && !startsCommand(words, words.length)
    for (const piece of quotedArgument ? token.split(/\s+/) : [token]) {
      const word = piece.replace(/^["'`(]+|["'`)]+$/g, '')
      if (word) {
        words.push(word)
      }
    }
  }
  return words
}

/** The command a word names, the same for `/usr/bin/curl`, `curl` and `C:\Windows\System32\curl.exe`;
 *  none for an option, so `-d@C:\temp\curl.exe` stays an argument. */
function commandName(word: string): string {
  if (word.startsWith('-')) {
    return ''
  }
  return getCommandTokenPathBasename(word)
    .toLowerCase()
    .replace(/\.(?:exe|cmd|bat|ps1)$/, '')
}

// What sudo takes before the command it runs: options, `--` and NAME=value.
const SUDO_ARGUMENT = /^(?:-.|[a-z_]\w*=)/i
// The next word is the option's value: `-u root` or `-Eu root`, but not `-uroot` or `--user=root`.
const SUDO_VALUE_OPTION =
  /^(?:-[^-CDRTUghprtu]*[CDRTUghprtu]|--(?:chdir|chroot|close-from|command-timeout|group|host|other-user|prompt|role|type|user))$/

function pipesToShell(words: readonly string[], line: string): boolean {
  if (FETCH_SUBSTITUTION.test(line)) {
    return true
  }
  let fetched = false
  for (let index = 0; index < words.length; index++) {
    const name = commandName(words[index])
    if (FETCH_TOOLS.has(name)) {
      fetched = true
    } else if (fetched && words[index] === '|') {
      let next = index + 1
      while (
        next < words.length &&
        (commandName(words[next]) === 'sudo' ||
          (next > index + 1 && SUDO_ARGUMENT.test(words[next])))
      ) {
        const hasValue =
          SUDO_VALUE_OPTION.test(words[next]) && !COMMAND_SEPARATORS.has(words[next + 1])
        next += hasValue ? 2 : 1
      }
      if (next < words.length && SHELLS.has(commandName(words[next]))) {
        return true
      }
    }
  }
  return false
}

/** `sudo` where a command starts: first on the line, or after a pipe, && or ;. */
function runsSudo(words: readonly string[]): boolean {
  return words.some(
    (word, index) =>
      commandName(word) === 'sudo' && index + 1 < words.length && startsCommand(words, index)
  )
}

/** curl sending a local file: `-d @file`, `--json @file`, `-F field=@file` or `-T file`. */
function sendsFile(words: readonly string[]): boolean {
  let curl = false
  for (let index = 0; index < words.length; index++) {
    const word = words[index]
    if (commandName(word) === 'curl') {
      curl = true
      continue
    }
    if (!curl) {
      continue
    }
    if (COMMAND_SEPARATORS.has(word)) {
      curl = false
      continue
    }
    const equals = word.startsWith('--') ? word.indexOf('=') : -1
    const option = equals === -1 ? word : word.slice(0, equals)
    const value = equals === -1 ? (words[index + 1] ?? '') : word.slice(equals + 1)
    if (
      UPLOAD_OPTION.test(option) ||
      (DATA_OPTION.test(option) && value.startsWith('@')) ||
      (FORM_OPTION.test(option) && /^[^=]*=[@<]/.test(value)) ||
      /^-d@|^-F[^=]*=[@<]/.test(word)
    ) {
      return true
    }
  }
  return false
}

export function scanBotCommandRisks(line: string): BotCommandRisk[] {
  const words = commandWords(line)
  const risks: BotCommandRisk[] = []
  if (pipesToShell(words, line)) {
    risks.push('pipe-to-shell')
  }
  if (runsSudo(words)) {
    risks.push('sudo')
  }
  if (sendsFile(words)) {
    risks.push('sends-file')
  }
  return risks
}
