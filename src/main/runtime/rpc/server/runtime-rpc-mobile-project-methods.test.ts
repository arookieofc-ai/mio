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

  it('allows capable hosts and keeps architecture ask/generate desktop-only', () => {
    for (const method of MOBILE_PROJECT_ADMISSION_RPC_METHODS) {
      expect(denyMobileProjectAdmission(method, ['mobile.project-admission.v1']), method).toBeNull()
    }
    expect(MOBILE_PROJECT_RPC_METHODS).not.toContain('project.architecture.knowledgeGraphAsk')
    expect(MOBILE_PROJECT_RPC_METHODS).not.toContain('project.architecture.knowledgeGraphGenerate')
  })
})
