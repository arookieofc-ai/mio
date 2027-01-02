// The phone's words for the Google setup cards, in the computer's English (google-setup-card-copy,
// google-setup-blocker-copy and google-copy in the renderer).
import type { GoogleServiceChoice } from '../../../../../../src/shared/google/google-scopes'
import { googleSetupStepNotes as stepNotes } from '../../../../../../src/shared/google/google-setup-card-messages'
import type {
  GoogleSetupMode,
  GoogleSetupStep
} from '../../../../../../src/shared/google/google-setup-run'
import type { Translate } from '../../../../i18n/mobile-i18n'

export function googleSetupPathTitle(t: Translate, mode: GoogleSetupMode): string {
  switch (mode) {
    case 'do-it-for-me':
      return t('chat.botCards.google.path.doIt', 'Do it for me')
    case 'guide-here':
      return t('chat.botCards.google.path.guideHere', 'Guide me here')
    case 'guide-browser':
      return t('chat.botCards.google.path.guideBrowser', 'Guide me in my browser')
  }
}

export function googleSetupPathNote(t: Translate, mode: GoogleSetupMode, bot: string): string {
  switch (mode) {
    case 'do-it-for-me':
      return t('chat.botCards.google.path.doItNote', '{{bot}} clicks through it', { bot })
    case 'guide-here':
      return t('chat.botCards.google.path.guideHereNote', 'You click, in Mio')
    case 'guide-browser':
      return t('chat.botCards.google.path.guideBrowserNote', 'You click, in your browser')
  }
}

export function googleChoiceLabel(t: Translate, choice: GoogleServiceChoice): string {
  switch (choice) {
    case 'gmail':
      return t('chat.botCards.google.choice.gmail', 'Gmail')
    case 'calendar':
      return t('chat.botCards.google.choice.calendar', 'Calendar')
    case 'files':
      return t('chat.botCards.google.choice.files', 'Drive, Docs and Sheets')
  }
}

export function googleChoiceDescription(t: Translate, choice: GoogleServiceChoice): string {
  switch (choice) {
    case 'gmail':
      return t(
        'chat.botCards.google.choice.gmailDescription',
        'Search and read mail, write drafts, send when you say so'
      )
    case 'calendar':
      return t('chat.botCards.google.choice.calendarDescription', 'See, create and move events')
    case 'files':
      return t('chat.botCards.google.choice.filesDescription', 'Find, read and edit files')
  }
}

export function googleServicesList(
  t: Translate,
  locale: string,
  choices: readonly GoogleServiceChoice[]
): string {
  return new Intl.ListFormat(locale, { type: 'conjunction' }).format(
    choices.map((choice) => googleChoiceLabel(t, choice))
  )
}

/** A step's name in the progress list. */
export function googleSetupStepTitle(
  t: Translate,
  locale: string,
  step: GoogleSetupStep,
  choices: readonly GoogleServiceChoice[]
): string {
  switch (step) {
    case 'account':
      return t('chat.botCards.google.step.account', 'Sign in to Google')
    case 'project':
      return t('chat.botCards.google.step.project', 'Create a project')
    case 'apis':
      return t('chat.botCards.google.step.apis', 'Turn on {{services}}', {
        services: googleServicesList(t, locale, choices)
      })
    case 'branding':
      return t('chat.botCards.google.step.branding', 'Set up Google’s sign-in screen')
    case 'links':
      return t('chat.botCards.google.step.links', 'Add your app’s links')
    case 'publish':
      return t('chat.botCards.google.step.publish', 'Publish the app')
    case 'client':
      return t('chat.botCards.google.step.client', 'Create the app’s key')
    case 'connect':
      return t('chat.botCards.google.step.connect', 'Connect and check')
  }
}

/** What to do on a step, one line each, with its key words in <b>. */
export function googleSetupStepNotes(
  t: Translate,
  step: GoogleSetupStep,
  kind: 'work' | 'personal' | undefined
): string[] {
  return step === 'account' || step === 'connect'
    ? []
    : stepNotes(step, kind, (noteId, fallback) =>
        t(`chat.botCards.google.notes.${noteId}`, fallback)
      )
}

/** The owner's three cards: how, which services, then their sign-in. */
export function googleSetupOwnerStep(t: Translate, step: 1 | 2 | 3): string {
  return t('chat.botCards.google.ownerStep', 'Step {{step}} of 3', { step })
}
