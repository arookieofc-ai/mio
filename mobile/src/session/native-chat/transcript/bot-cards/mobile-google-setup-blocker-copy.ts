import type {
  GoogleSetupAction,
  GoogleSetupBlocker
} from '../../../../../../src/shared/google/google-setup-blocker'
import {
  googleSetupActionText as actionText,
  googleSetupBlockerText as blockerText
} from '../../../../../../src/shared/google/google-setup-card-messages'
import type { Translate } from '../../../../i18n/mobile-i18n'
import { googleServicesList, googleSetupStepTitle } from './mobile-google-setup-copy'

function copy(t: Translate, locale: string): Parameters<typeof actionText>[1] {
  return {
    say: (key, fallback, ...options) => t(`chat.botCards.google.${key}`, fallback, ...options),
    services: (choices) => googleServicesList(t, locale, choices),
    step: (step) => googleSetupStepTitle(t, locale, step, [])
  }
}

export function googleSetupActionText(
  t: Translate,
  locale: string,
  action: GoogleSetupAction
): string {
  return actionText(action, copy(t, locale))
}

export function googleSetupBlockerText(
  t: Translate,
  locale: string,
  blocker: GoogleSetupBlocker
): string {
  return blockerText(blocker, copy(t, locale))
}

export function googleAdminRequest(t: Translate, clientId: string): string {
  return t(
    'chat.botCards.google.adminRequest',
    'Please mark this Google app as Trusted in the Admin console (Security › API controls › Manage third-party app access): {{clientId}}',
    { clientId }
  )
}
