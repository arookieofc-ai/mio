import { MIO_LAYOUT_OWNER_IS_MAIN } from '../../../../shared/workspace-layout/layout-owner-switch'

export function attachOnlyViewOf(args: { attachOnlyView?: unknown }): true | undefined {
  return MIO_LAYOUT_OWNER_IS_MAIN && args.attachOnlyView === true ? true : undefined
}
