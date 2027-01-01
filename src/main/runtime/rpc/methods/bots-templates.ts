// Why: older desktops still offer "Suggest bots for my work"; for one release they get a clear answer
// from a newer server instead of an unknown-method failure.
import { workspaceMethod } from './method-by-permission'

export const BOT_TEMPLATE_METHODS = [
  workspaceMethod('bots.templates.suggest', null, async () => ({
    ok: false as const,
    error: 'Bot suggestions were removed. Update Mio on this computer.'
  }))
]
