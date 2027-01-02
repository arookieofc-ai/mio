import { ENVIRONMENT_DOCTOR_METHOD } from '../../../../../shared/workspace-setup/environment-doctor/environment-doctor-runtime'
import { EnvironmentDoctorParams } from '../../../../../shared/rpc-contract/host-management/environment-doctor-params'
import { runEnvironmentDoctor } from '../../../../environment-doctor/environment-doctor'
import { createHostEnvironmentDoctorDeps } from '../../../../environment-doctor/environment-doctor-host'
import { workspaceMethod } from '../method-by-permission'

export const ENVIRONMENT_DOCTOR_METHODS = [
  // A desktop creating a workspace on a VM asks the VM's own server, so the checks see its tools.
  workspaceMethod(ENVIRONMENT_DOCTOR_METHOD, EnvironmentDoctorParams, async ({ path }) =>
    runEnvironmentDoctor(
      { worktreePath: path },
      createHostEnvironmentDoctorDeps({ refreshShellPath: true })
    )
  )
]
