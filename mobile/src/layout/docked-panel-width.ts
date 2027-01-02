export const DOCKED_PANEL_MIN_MAIN_WIDTH = 360

export function canFitDockedPanel(args: {
  isWideLayout: boolean
  availableWidth: number
  dockWidth: number
  minMainWidth?: number
}): boolean {
  return (
    args.isWideLayout &&
    args.availableWidth >= args.dockWidth + (args.minMainWidth ?? DOCKED_PANEL_MIN_MAIN_WIDTH)
  )
}
