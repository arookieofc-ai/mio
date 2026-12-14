import type { Translate } from '@/i18n/use-translate'

export function renderPaletteSessionAge(sessionAge: string, t: Translate): React.JSX.Element {
  return (
    <span
      aria-label={t(
        'auto.components.WorktreeJumpPalette.lastActiveTime',
        'Last active {{value0}} ago',
        { value0: sessionAge }
      )}
      className="shrink-0 text-[11px] font-medium tabular-nums text-muted-foreground/70"
    >
      {sessionAge}
    </span>
  )
}
