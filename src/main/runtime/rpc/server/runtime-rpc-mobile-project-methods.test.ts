import { describe, expect, it } from 'vitest'
import {
  denyMobileProjectAdmission,
  MOBILE_PROJECT_ADMISSION_RPC_METHODS,
  MOBILE_PROJECT_RPC_METHODS
} from './runtime-rpc-mobile-project-methods'

describe('mobile project admission', () => {
  it('requires the host capability for every project mutation method', () => {
    for (const method of MOBILE_PROJECT_ADMISSION_RPC_METHODS) {
      expect(denyMobileProjectAdmission(method, []), method).toContain(
        'mobile.project-admission.v1'
      )
    }
  })

  it('requires separate clone cancellation support while admitting legacy clones', () => {
    const capabilities = ['mobile.project-admission.v1']
    expect(denyMobileProjectAdmission('repo.clone', capabilities)).toBeNull()
    for (const method of ['repo.cloneCancellable', 'repo.cloneCancel']) {
      expect(denyMobileProjectAdmission(method, capabilities)).toContain('mobile.clone-cancel.v1')
    }
  })

  it('allows capable hosts and keeps architecture ask/generate desktop-only', () => {
    for (const method of MOBILE_PROJECT_ADMISSION_RPC_METHODS) {
      expect(
        denyMobileProjectAdmission(method, [
          'mobile.project-admission.v1',
          'mobile.clone-cancel.v1'
        ]),
        method
      ).toBeNull()
    }
    expect(MOBILE_PROJECT_RPC_METHODS).not.toContain('project.architecture.knowledgeGraphAsk')
    expect(MOBILE_PROJECT_RPC_METHODS).not.toContain('project.architecture.knowledgeGraphGenerate')
  })
})
