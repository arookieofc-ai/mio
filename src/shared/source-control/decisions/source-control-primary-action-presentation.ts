import type { SourceControlPrimaryActionDecision } from './source-control-primary-action-decision-types'

type ActionKind = SourceControlPrimaryActionDecision['kind']
type TitleIntent = SourceControlPrimaryActionDecision['titleIntent']
type LabelIntent = SourceControlPrimaryActionDecision['labelIntent']

export function primaryAction(
  kind: ActionKind,
  titleIntent: TitleIntent,
  labelIntent: LabelIntent = kind
): SourceControlPrimaryActionDecision {
  return { kind, labelIntent, titleIntent, disabled: false }
}

export function disabledPrimaryAction(
  kind: ActionKind,
  titleIntent: TitleIntent,
  labelIntent: LabelIntent = kind
): SourceControlPrimaryActionDecision {
  return { kind, labelIntent, titleIntent, disabled: true }
}
