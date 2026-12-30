/** PowerShell's `&` call operator before a program at the start of a line, with the spaces around it.
 * A `{` script block (the Codex image wrapper) is not a program, so it never matches. */
export const POWERSHELL_PROGRAM_CALL_OPERATOR = /^[ \t]*&[ \t]+(?![ \t{])/
