import { describe, expect, it } from 'vitest'
import {
  ALIGNMENT_REQUIRED_MARKER,
  assessAnalysisShiftLeftAlignment,
  formatShiftLeftHoldRequirementError
} from './shift-left-alignment'

describe('shift-left-alignment', () => {
  it('allows L0 docs and L1 routine source plans to proceed without holding', () => {
    const docsPlan = 'Update `README.md` and `docs/guide.md` with setup examples.'
    expect(assessAnalysisShiftLeftAlignment(docsPlan)).toEqual({
      requiresAlignment: false,
      riskLevel: 'L0',
      explicitMarker: false,
      protectedPaths: [],
      plannedPaths: ['docs/guide.md']
    })

    const routinePlan = [
      'Planned files:',
      '- `src/renderer/src/components/workbench/IntentLedgerPopover.tsx`',
      '- `src/renderer/src/components/workbench/workbench-page.tsx`',
      'Reference: https://example.com/auth/docs --security'
    ].join('\n')
    expect(assessAnalysisShiftLeftAlignment(routinePlan)).toEqual({
      requiresAlignment: false,
      riskLevel: 'L1',
      explicitMarker: false,
      protectedPaths: [],
      plannedPaths: [
        'src/renderer/src/components/workbench/IntentLedgerPopover.tsx',
        'src/renderer/src/components/workbench/workbench-page.tsx'
      ]
    })
  })

  it('requires L2 upfront alignment when planned paths touch protected areas even without an explicit marker', () => {
    const authPlan = [
      'Modify `src/auth/token-rotation.ts` and `src/ui/login-form.tsx`.',
      'Also update `.github/workflows/ci.yml`.'
    ].join('\n')
    const assessment = assessAnalysisShiftLeftAlignment(authPlan)
    expect(assessment.requiresAlignment).toBe(true)
    expect(assessment.riskLevel).toBe('L2')
    expect(assessment.explicitMarker).toBe(false)
    expect(assessment.protectedPaths).toEqual([
      'src/auth/token-rotation.ts',
      '.github/workflows/ci.yml'
    ])
    expect(formatShiftLeftHoldRequirementError(assessment)).toContain(
      'src/auth/token-rotation.ts, .github/workflows/ci.yml'
    )
  })

  it('requires L2 upfront alignment when analysis explicitly emits ALIGNMENT_REQUIRED: L2', () => {
    const contractPlan = [
      'Refactor shared RPC payload shapes in `src/shared/rpc/protocol.ts`.',
      ALIGNMENT_REQUIRED_MARKER
    ].join('\n')
    const assessment = assessAnalysisShiftLeftAlignment(contractPlan)
    expect(assessment.requiresAlignment).toBe(true)
    expect(assessment.riskLevel).toBe('L2')
    expect(assessment.explicitMarker).toBe(true)
    expect(assessment.protectedPaths).toEqual([])
    expect(formatShiftLeftHoldRequirementError(assessment)).toContain('ALIGNMENT_REQUIRED: L2')
  })
})
