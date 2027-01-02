import { hostAdminMethod, workspaceMethod } from '../method-by-permission'
import { AUTOMATIC_WORK_RESUME_UNSUPPORTED } from '../../../../../shared/terminal/pty/admission/spawn-admission-contract'

// `automaticWork: null` means no gate to report or resume, unless `terminalHostPredatesResume`.
export const AUTOMATIC_WORK_METHODS = [
  workspaceMethod('runtime.automaticWork.status', null, async (_params, { runtime }) => ({
    automaticWork: await runtime.getAutomaticWorkStatus()
  })),
  hostAdminMethod('runtime.automaticWork.resume', null, async (_params, { runtime }) => {
    const outcome = await runtime.resumeAutomaticWork()
    return outcome === AUTOMATIC_WORK_RESUME_UNSUPPORTED
      ? { automaticWork: null, terminalHostPredatesResume: true }
      : { automaticWork: outcome }
  })
]
