import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

// Declare renderer one-shot dismissals to avoid whole-payload rejections for paired clients.
// Split from client-ui-params.ts to keep it under the max-lines limit.
export const ClientUiOneShotDismissalFields = {
  setupGuideSidebarDismissed: lazyZodSchema(() => z.boolean().optional()),
  setupGuideBrowserMilestoneMigrated: lazyZodSchema(() => z.boolean().optional()),
  setupGuideBrowserMilestoneLegacyComplete: lazyZodSchema(() => z.boolean().optional()),
  browserImportHintHidden: lazyZodSchema(() => z.boolean().optional()),
  mobileEmulatorTabIntroDismissed: lazyZodSchema(() => z.boolean().optional()),
  mobileEmulatorAgentSetupDismissed: lazyZodSchema(() => z.boolean().optional()),
  projectOrderManualDefaultNoticeDismissed: lazyZodSchema(() => z.boolean().optional()),
  usagePercentageDisplayChangeNoticeDismissed: lazyZodSchema(() => z.boolean().optional()),
  statusBarCompactChangeNoticeDismissed: lazyZodSchema(() => z.boolean().optional()),
  usageEmptyStateDismissed: lazyZodSchema(() => z.boolean().optional()),
  pluginsAlphaNoticeDismissed: lazyZodSchema(() => z.boolean().optional()),
  codexTerminalServerIsolationNoticeSeen: lazyZodSchema(() => z.boolean().optional()),
  codexSharedSettingsNoticeSeen: lazyZodSchema(() => z.boolean().optional()),
  worktreeCardsUpdateNoticeSeen: lazyZodSchema(() => z.boolean().optional()),
  worktreeCardsIntroNoticeSeen: lazyZodSchema(() => z.boolean().optional()),
  threadsStatusTipSeen: lazyZodSchema(() => z.boolean().optional()),
  speechModelUpdateNoticeSeen: lazyZodSchema(() => z.boolean().optional()),
  claudeDiffPanelNoticeSeen: lazyZodSchema(() => z.boolean().optional()),
  claudeAccountSignInNoticeSeen: lazyZodSchema(() => z.boolean().optional())
}
