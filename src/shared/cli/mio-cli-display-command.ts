import { isCommandToolName } from '../native-chat/tools/native-chat-tool-activity'
import { escapeRegex } from '../text/regex-escaping'

/** How bot prompts launch this session's Mio CLI on POSIX shells; a login shell's PATH can name another install. */
export const MIO_CLI_SHELL_LAUNCHER = '"${MIO_CLI_COMMAND:-mio}"'

/** The launcher's absolute path as one plain word, as a local Codex bot is given it. */
const MIO_CLI_PATH = String.raw`/(?:[\w./:=@,+-]*/)?mio(?:-dev|-ide)?`
const WHOLE_MIO_CLI_PATH = new RegExp(`^${MIO_CLI_PATH}$`)

/** By name only: a client can't know its host's launcher path, so this never approves a command. */
export function isMioCliPath(word: string): boolean {
  return WHOLE_MIO_CLI_PATH.test(word)
}

// A run position: input start or a command separator, then any reserved word, env assignment or
// `timeout N` before the command. Quoted strings and escaped characters are consumed whole (quotes to the
// end when unclosed), so a launcher inside a quoted argument or after `\;` is never at a run position.
const RUN_PREFIX = String.raw`(?:^|[;&|(\n])(?:[ \t]*(?:(?:if|then|elif|else|do|while|until|!|\{)(?=[ \t])|[A-Za-z_]\w*=(?:[^\s;&|()'"\\]|\\.|'[^']*'|"(?:\\[\s\S]|[^"\\])*")*(?=[ \t])|timeout[ \t]+[^\s;&|()'"]+(?=[ \t])))*[ \t]*`
function atRunPosition(launcher: string): RegExp {
  return new RegExp(
    String.raw`(${RUN_PREFIX})(?:${launcher})|'[^']*(?:'|$)|"(?:\\[\s\S]|[^"\\])*(?:"|$)|\\[\s\S]`,
    'g'
  )
}
const SHELL_LAUNCHER = escapeRegex(MIO_CLI_SHELL_LAUNCHER)
const SHELL_LAUNCHER_AT_RUN_POSITION = atRunPosition(SHELL_LAUNCHER)
const LAUNCHER_AT_RUN_POSITION = atRunPosition(
  String.raw`${SHELL_LAUNCHER}|${MIO_CLI_PATH}(?=[\s;&|)]|$)`
)

function plainLauncher(match: string, runPrefix: string | undefined): string {
  return runPrefix === undefined ? match : `${runPrefix}mio`
}

/** A shell tool's command as the owner reads it: the launcher reads `mio` where it runs, and a search for it stays as written. Display only.
 *  Never pass `shortensPath` for a permission ask: a repo can ship its own `mio`, so an ask shows which one runs. */
export function mioCliDisplayToolInput(
  toolName: string | null | undefined,
  input: string,
  shortensPath = false
): string {
  const mayRunLauncher =
    input.includes(MIO_CLI_SHELL_LAUNCHER) || (shortensPath && input.includes('/mio'))
  return mayRunLauncher && isCommandToolName(toolName ?? '')
    ? input.replace(
        shortensPath ? LAUNCHER_AT_RUN_POSITION : SHELL_LAUNCHER_AT_RUN_POSITION,
        plainLauncher
      )
    : input
}
