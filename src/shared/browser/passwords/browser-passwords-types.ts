/**
 * Contract for Mio's built-in password manager.
 *
 * Trust layout: the guest preload only describes forms and applies a fill it was handed; main owns
 * every secret, origin and save decision; the renderer sees ids, origins and usernames, and a
 * password only after an explicit, re-authenticated reveal in Settings.
 */

/** Global settings the password manager owns; all optional so older profiles load unchanged. */
export type BrowserPasswordsGlobalSettings = {
  /** Advanced: offer to save after a login works; absent means on. */
  browserPasswordsOfferToSave?: boolean
  /** Advanced: confirm with Touch ID before every fill; absent means off. */
  browserPasswordsFillRequiresReauth?: boolean
}

export type BrowserPasswordGuestRect = { x: number; y: number; width: number; height: number }

export type BrowserPasswordFieldRole = 'username' | 'password' | 'new-password'

export type BrowserPasswordFillResult = {
  requestId: string
  ok: boolean
  /** Why the preload refused: field gone, hidden, disabled or readonly, or another account's username is fixed in place. */
  reason?: 'field-gone' | 'not-visible' | 'not-editable' | 'username-mismatch'
}

// ── Renderer ↔ main ────────────────────────────────────────────────────────────

/** Saved login as the renderer may see it: never the password. */
export type BrowserPasswordEntrySummary = {
  id: string
  /** `scheme://host[:port]` of the frame the login was saved from. */
  origin: string
  username: string
  createdAt: number
  updatedAt: number
  lastUsedAt: number | null
}

export type BrowserPasswordSuggestion = {
  entryId: string
  username: string
  origin: string
  /** False when matched by registrable domain only; the dropdown labels these with their origin. */
  exactOrigin: boolean
}

export type BrowserPasswordFieldFocusEvent = {
  browserPageId: string
  fieldToken: string
  role: BrowserPasswordFieldRole
  rect: BrowserPasswordGuestRect
  viewportWidth: number
  suggestions: BrowserPasswordSuggestion[]
  keyboardSelection?: boolean
}

export type BrowserPasswordFieldBlurEvent = {
  browserPageId: string
  fieldToken: string
}

export type BrowserPasswordSavePromptMode = 'save' | 'update'

export type BrowserPasswordSavePrompt = {
  promptId: string
  browserPageId: string
  origin: string
  username: string
  mode: BrowserPasswordSavePromptMode
}

export type BrowserPasswordSavePromptAction = 'save' | 'never' | 'dismiss'

export type BrowserPasswordSavePromptResponse = {
  promptId: string
  action: BrowserPasswordSavePromptAction
  /** Edited username from the prompt; ignored unless action is 'save'. */
  username?: string
}

export type BrowserPasswordsAvailability =
  | { available: true }
  | { available: false; reason: string }

export type BrowserPasswordImportSummary = {
  imported: number
  /** Already saved with the same password. */
  duplicates: number
  /** Same origin and username already saved with a different password; kept as saved. */
  conflicts: number
  /** Rows without a usable http(s) URL or password. */
  invalid: number
  /** Chromium rows Mio cannot decrypt (Windows app-bound encryption); export a CSV instead. */
  undecryptable: number
}

export type BrowserPasswordImportResult =
  | { ok: true; summary: BrowserPasswordImportSummary }
  | { ok: false; reason: 'canceled' | 'unavailable' | 'failed'; message?: string }

/** What Settings shows for one login after the OS confirmed the user. */
export type BrowserPasswordEntryDetailsResult =
  | { ok: true; password: string; note: string }
  | { ok: false; reason: 'auth-failed' | 'not-found' | 'unavailable' }

export type BrowserPasswordEntryInput = {
  /** A site as typed, e.g. `github.com` or `https://github.com/login`; reduced to its origin. */
  site: string
  username: string
  password: string
  note: string
}

export type BrowserPasswordEntryEditResult =
  | { ok: true }
  | { ok: false; reason: 'invalid-site' | 'invalid-password' | 'duplicate' | 'unavailable' }

/**
 * How the OS confirms the user before a password is shown or copied. `touch-id-unavailable`: Touch ID
 * is set up but can't prompt right now (locked out, lid closed), so protected actions are refused.
 */
export type BrowserPasswordReauthMethod = 'touch-id' | 'touch-id-unavailable' | 'none'

export type BrowserPasswordsStatus = {
  availability: BrowserPasswordsAvailability
  reauthMethod: BrowserPasswordReauthMethod
}

export type BrowserPasswordProtectedActionResult =
  | { ok: true }
  | { ok: false; reason: 'auth-failed' | 'not-found' | 'unavailable' }

export type BrowserPasswordFillOutcome =
  | BrowserPasswordFillResult
  | { ok: false; reason: 'unavailable' }
