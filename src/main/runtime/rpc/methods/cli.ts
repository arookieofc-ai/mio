import { CliWslInstall } from '../../../../shared/rpc-contract/cli-params'
import {
  getCliInstallStatus,
  getWslCliInstallStatus,
  installCli,
  installWslCli,
  removeCli,
  removeWslCli
} from '../../../cli/cli-registration-service'
import { hostAdminMethod, workspaceMethod } from './method-by-permission'

export const CLI_METHODS = [
  workspaceMethod('cli.getInstallStatus', null, () => getCliInstallStatus()),
  hostAdminMethod('cli.install', null, () => installCli()),
  hostAdminMethod('cli.remove', null, () => removeCli()),
  workspaceMethod('cli.getWslInstallStatus', CliWslInstall, (params) =>
    getWslCliInstallStatus(params)
  ),
  hostAdminMethod('cli.installWsl', CliWslInstall, (params) => installWslCli(params)),
  hostAdminMethod('cli.removeWsl', CliWslInstall, (params) => removeWslCli(params))
]
