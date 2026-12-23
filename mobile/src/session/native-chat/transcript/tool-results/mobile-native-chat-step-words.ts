// The words a phone row says for one step: what it was for, never a wall of shell.
import { nativeChatToolInputText } from '../../../../../../src/shared/native-chat/tools/native-chat-tool-input-text'
import type { NativeChatToolLineLabel } from '../../../../../../src/shared/native-chat/tools/native-chat-tool-line-label'
import { nativeChatLooksLikeCommand } from '../../../../../../src/shared/native-chat/tools/native-chat-tidy-command'

/** The agent's own short description of a shell call (Claude's Bash sends one); null when it has none
 *  or the "description" is the command itself. */
export function mobileNativeChatStepDescription(input: unknown): string | null {
  const description = nativeChatToolInputText(input, 'description')?.trim()
  return description && !nativeChatLooksLikeCommand(description) ? description : null
}

/** The skill a Skill step loaded ("orchestration"), or null for any other step. */
export function mobileNativeChatLoadedSkill(name: string, input: unknown): string | null {
  if (name !== 'Skill' || typeof input !== 'object' || input === null || !('skill' in input)) {
    return null
  }
  return typeof input.skill === 'string' && input.skill.trim() ? input.skill.trim() : null
}

/** The whole command a mobile step sheet should show, even when desktop leaves `commandDetail` null. */
export function mobileNativeChatStepCommandDetail(
  label: Pick<
    NativeChatToolLineLabel,
    'command' | 'commandDetail' | 'fullCommand' | 'target'
  > | null
): string | null {
  if (!label?.command) {
    // A generic row (e.g. an ACP title) that carries a command opens to it, as desktop's does.
    return label?.commandDetail ?? null
  }
  const command = label.commandDetail ?? label.fullCommand ?? (label.target || null)
  return command && command.trim().length > 0 ? command : null
}

/** Whether a mobile step hides any part of its command behind a description, tidying, or clipping. */
export function mobileNativeChatStepHasHiddenCommand({
  commandDetail,
  description,
  target
}: {
  commandDetail: string | null
  description: string | null
  target: string
}): boolean {
  return commandDetail !== null && (description !== null || commandDetail.trim() !== target.trim())
}

/** Only a failing nonzero integer exit code is news; 0 or absent stays quiet. */
export function mobileNativeChatStepExitCode(exitCode: unknown): number | undefined {
  return typeof exitCode === 'number' && Number.isSafeInteger(exitCode) && exitCode !== 0
    ? exitCode
    : undefined
}
