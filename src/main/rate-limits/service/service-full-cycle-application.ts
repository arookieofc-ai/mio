import { RateLimitServiceFullCyclePreparation } from './service-full-cycle-preparation'
import { isZcodeUsageCredentialCurrent } from '../providers/zcode/zcode-usage-credentials'
import {
  resolveProviderFetchResult,
  type SettledProviderResult
} from './service-sibling-provider-result'
import { disabledUsageSnapshot } from './disabled-usage-snapshot'
import { prepareMuseUsageFetch } from './service-muse-usage-fetch'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'

function hasKnownProvenanceChange(
  previous: ProviderRateLimits | null,
  fresh: ProviderRateLimits
): boolean {
  const previousProvenance = previous?.usageMetadata?.authProvenance
  const freshProvenance = fresh.usageMetadata?.authProvenance
  return (
    previousProvenance !== undefined &&
    freshProvenance !== undefined &&
    previousProvenance !== freshProvenance
  )
}

export abstract class RateLimitServiceFullCycleApplication extends RateLimitServiceFullCyclePreparation {
  protected async runFetchAllCycle(
    signal: AbortSignal,
    options?: { force?: boolean }
  ): Promise<void> {
    const museBeforeFetch = this.state.muse
    const museResultPromise = this.startMuseUsageFetch(signal)
    const prepared = await this.prepareFetchAllCycle(signal, options)
    if (!prepared) {
      return
    }
    const {
      claudeTarget,
      claudeGeneration,
      claudeProvenance,
      codexTarget,
      previousState,
      codexFetchGated,
      codexStateBeforeFetch,
      codexProvenance,
      codexGeneration,
      opencodeConfigChanged,
      opencodeGeneration,
      miniMaxConfigChanged,
      miniMaxGeneration,
      zcodeConfigChanged,
      geminiGeneration,
      grokGeneration,
      zcodeGeneration,
      antigravityGeneration,
      claudeFetchGated,
      results: [
        claudeResult,
        codexResult,
        geminiResult,
        opencodeGoResult,
        kimiResult,
        miniMaxResult
      ],
      grokResultPromise,
      cursorResultPromise,
      zcodeResultPromise,
      antigravityResultPromise
    } = prepared
    if (signal.aborted) {
      return
    }

    const claude = resolveProviderFetchResult('claude', claudeResult)
    const codex = resolveProviderFetchResult('codex', codexResult)
    const gemini = resolveProviderFetchResult('gemini', geminiResult)
    const opencodeGo = resolveProviderFetchResult('opencode-go', opencodeGoResult)
    const kimi = resolveProviderFetchResult('kimi', kimiResult)
    const miniMax = resolveProviderFetchResult('minimax', miniMaxResult)

    const latestCodexHome = await this.resolveCodexHome(codexTarget)
    const latestClaudeAuthPreparation = await this.claudeAuthPreparationResolver?.(claudeTarget)
    if (signal.aborted) {
      return
    }
    const latestClaudeProvenance = latestClaudeAuthPreparation?.provenance ?? 'system'
    // Skips have no provenance and must not reattribute in-flight usage to System Default (#STA-4422).
    const shouldApplyCodex =
      !codexFetchGated &&
      !latestCodexHome.skip &&
      codexGeneration === this.codexFetchGeneration &&
      codexProvenance === this.getCodexProvenance(codexTarget, latestCodexHome.homePath)
    const codexBecameUnavailable =
      !codexFetchGated && latestCodexHome.skip && codexGeneration === this.codexFetchGeneration
    // Gated Claude made no attempt; passthrough must not advance failure or stale-policy clocks.
    const shouldApplyClaude =
      !claudeFetchGated &&
      claudeGeneration === this.claudeFetchGeneration &&
      claudeProvenance === latestClaudeProvenance &&
      this.isSameClaudeTarget(claudeTarget, this.claudeFetchTarget)
    const shouldApplyOpencode = opencodeGeneration === this.opencodeFetchGeneration
    const shouldApplyMiniMax = miniMaxGeneration === this.minimaxFetchGeneration

    if (shouldApplyClaude) {
      this.trackActiveFailureStreak('claude', claude)
      const home = prepared.claudeAuthPreparation?.configDir
      this.rememberUsageReadingAccount('claude', claudeTarget, home, claudeProvenance)
    }
    if (shouldApplyCodex) {
      this.trackActiveFailureStreak('codex', codex)
      const home = prepared.codexHomePath
      this.rememberUsageReadingAccount('codex', codexTarget, home, codexProvenance)
    }
    const shouldApplyGemini = geminiGeneration === this.geminiFetchGeneration
    if (shouldApplyGemini) {
      this.trackActiveFailureStreak('gemini', gemini)
    }
    if (shouldApplyOpencode) {
      this.trackActiveFailureStreak('opencode-go', opencodeGo)
    }
    if (!prepared.kimiSignal.aborted) {
      this.trackActiveFailureStreak('kimi', kimi)
    }
    if (shouldApplyMiniMax) {
      this.trackActiveFailureStreak('minimax', miniMax)
    }

    // Both generation and provenance must match before an in-flight Codex result can publish.
    this.updateState({
      ...this.state,
      claude: shouldApplyClaude
        ? this.resolveClaudeFetchApply(claude, previousState.claude)
        : this.state.claude,
      codex: shouldApplyCodex
        ? this.applyStalePolicy(codex, previousState.codex)
        : codexBecameUnavailable
          ? codexStateBeforeFetch
          : this.state.codex,
      gemini: shouldApplyGemini
        ? this.applyStalePolicy(gemini, previousState.gemini)
        : this.state.gemini,
      opencodeGo: shouldApplyOpencode
        ? opencodeConfigChanged
          ? opencodeGo
          : this.applyStalePolicy(opencodeGo, previousState.opencodeGo)
        : this.state.opencodeGo,
      kimi: prepared.kimiSignal.aborted
        ? this.state.kimi
        : this.applyStalePolicy(kimi, previousState.kimi),
      minimax: shouldApplyMiniMax
        ? miniMaxConfigChanged
          ? miniMax
          : this.applyStalePolicy(miniMax, previousState.minimax)
        : this.state.minimax
    })

    const [grokSettled, cursorSettled, zcodeSettled, antigravitySettled] = await Promise.all([
      grokResultPromise,
      cursorResultPromise,
      zcodeResultPromise,
      antigravityResultPromise
    ])
    if (signal.aborted) {
      return
    }
    const grok = resolveProviderFetchResult('grok', grokSettled)
    const cursor = resolveProviderFetchResult('cursor', cursorSettled)
    const settledZcode = resolveProviderFetchResult('zcode', zcodeSettled)
    const zcode = isZcodeUsageCredentialCurrent(settledZcode)
      ? settledZcode
      : {
          ...settledZcode,
          status: 'unavailable' as const,
          session: null,
          weekly: null,
          monthly: null,
          error: 'ZCode Coding Plan account changed during refresh'
        }
    const shouldApplyZcode = zcodeGeneration === this.zcodeFetchGeneration
    const antigravity = resolveProviderFetchResult('antigravity', antigravitySettled)
    const shouldApplyAntigravity = antigravityGeneration === this.antigravityFetchGeneration
    // Discard Cursor stale usage only for a known account change; unidentified transient failures retain their last reading.
    const cursorAccountChanged = hasKnownProvenanceChange(previousState.cursor, cursor)
    const previousZcodeAccount = previousState.zcode?.usageMetadata?.authProvenance
    const zcodeAccount = zcode.usageMetadata?.authProvenance
    const sameZcodeAccount =
      previousZcodeAccount !== undefined &&
      zcodeAccount !== undefined &&
      previousZcodeAccount === zcodeAccount
    const shouldApplyGrok = grokGeneration === this.grokFetchGeneration
    if (shouldApplyGrok) {
      this.trackActiveFailureStreak('grok', grok)
    }
    this.trackActiveFailureStreak('cursor', cursor)
    if (shouldApplyZcode) {
      this.trackActiveFailureStreak('zcode', zcode)
    }
    if (shouldApplyAntigravity) {
      this.trackActiveFailureStreak('antigravity', antigravity)
    }
    this.updateState({
      ...this.state,
      grok: shouldApplyGrok ? this.applyStalePolicy(grok, previousState.grok) : this.state.grok,
      cursor: cursorAccountChanged ? cursor : this.applyStalePolicy(cursor, previousState.cursor),
      zcode: !shouldApplyZcode
        ? this.state.zcode
        : zcodeConfigChanged
          ? zcode
          : zcode.status === 'error' && !sameZcodeAccount
            ? zcode
            : this.applyStalePolicy(zcode, previousState.zcode),
      // Another runtime's last reading must not stand in for this runtime's failure.
      antigravity: !shouldApplyAntigravity
        ? this.state.antigravity
        : hasKnownProvenanceChange(previousState.antigravity, antigravity)
          ? antigravity
          : this.applyStalePolicy(antigravity, previousState.antigravity)
    })

    // Published separately so a slow Muse CLI never delays the sibling batch above.
    const museSettled = await museResultPromise
    if (signal.aborted) {
      return
    }
    const muse = resolveProviderFetchResult('muse', museSettled)
    this.trackActiveFailureStreak('muse', muse)
    this.updateState({
      ...this.state,
      muse: this.applyStalePolicy(muse, museBeforeFetch)
    })
  }

  // Started before the shared preparation awaits; hidden meters skip the CLI spawn entirely.
  private startMuseUsageFetch(signal: AbortSignal): Promise<SettledProviderResult> {
    const enabled = this.museUsageEnabledResolver?.() ?? true
    const previous = this.state.muse
    const beforeFetch = enabled
      ? this.withFetchingStatus(previous, 'muse')
      : (previous ?? disabledUsageSnapshot('muse'))
    this.updateState({ ...this.state, muse: beforeFetch })
    return prepareMuseUsageFetch(signal, enabled, beforeFetch)
  }
}
