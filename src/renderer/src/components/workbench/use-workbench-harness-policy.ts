import { useCallback, useEffect, useState } from 'react'
import { useAppStore } from '@/store/index'
import {
  createHarnessPolicyFromPreset,
  type HarnessPolicy
} from '../../../../shared/harness/harness-policy'
import type { DetectedRepoProfile } from '../../../../shared/harness/repo-check-profiler'
import {
  HARNESS_POLICY_REL_PATH,
  loadEffectiveHarnessPolicy,
  saveHarnessPolicy
} from './harness-policy-io'

export function useWorkbenchHarnessPolicy({
  rootPath,
  connectionId,
  activeWorktreeId
}: {
  rootPath: string | null
  connectionId?: string
  activeWorktreeId?: string
}) {
  const [harnessPolicy, setHarnessPolicy] = useState<HarnessPolicy>(() =>
    createHarnessPolicyFromPreset('standard')
  )
  const [detectedProfile, setDetectedProfile] = useState<DetectedRepoProfile | null>(null)

  useEffect(() => {
    let cancelled = false
    void loadEffectiveHarnessPolicy(rootPath, connectionId).then(({ policy, profile }) => {
      if (!cancelled) {
        setHarnessPolicy(policy)
        setDetectedProfile(profile)
      }
    })
    return () => {
      cancelled = true
    }
  }, [connectionId, rootPath])

  const handleChangePolicy = useCallback(
    (next: HarnessPolicy) => {
      setHarnessPolicy(next)
      void saveHarnessPolicy(next, rootPath, connectionId)
    },
    [connectionId, rootPath]
  )

  const handleEditHarnessYaml = useCallback(async () => {
    if (!rootPath) {
      return
    }
    const savedPath = await saveHarnessPolicy(harnessPolicy, rootPath, connectionId)
    if (!savedPath) {
      return
    }
    const state = useAppStore.getState()
    state.openFile({
      filePath: savedPath,
      relativePath: HARNESS_POLICY_REL_PATH,
      worktreeId: activeWorktreeId ?? '',
      language: 'yaml',
      mode: 'edit'
    })
    state.setActiveView('terminal')
  }, [activeWorktreeId, connectionId, harnessPolicy, rootPath])

  return { harnessPolicy, detectedProfile, handleChangePolicy, handleEditHarnessYaml }
}
