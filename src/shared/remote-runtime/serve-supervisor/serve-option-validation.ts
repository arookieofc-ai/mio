import '../../text/edit-distance'
import { isLoopbackBindHost } from '../miod-lifecycle/miod-bind-address'

export type ServeOptionValidationInput = {
  /** Explicit --bind value; undefined/null means the host's default listener. */
  bind?: string | null
  noPairing: boolean
  mobilePairing: boolean
  grantDesktopControl?: boolean
  allowPublic?: boolean
  refusePublic?: boolean
  recipeJson: boolean
  projectRoot: string | null | undefined
}

export function getServeOptionValidationError(options: ServeOptionValidationInput): string | null {
  if (options.noPairing && options.mobilePairing) {
    return 'Use either --mobile-pairing or --no-pairing, not both.'
  }
  if (options.mobilePairing && options.bind && isLoopbackBindHost(options.bind)) {
    // A phone cannot reach a loopback listener; a network interface such as a Tailscale IP can serve the offer.
    return '--mobile-pairing needs a network --bind (0.0.0.0 or an interface address such as a Tailscale IP); a loopback --bind cannot serve the mobile pairing offer.'
  }
  if (options.grantDesktopControl && (options.noPairing || options.mobilePairing)) {
    return '--grant-desktop-control applies only to the default runtime pairing offer.'
  }
  if (options.allowPublic && options.refusePublic) {
    return 'Use either --allow-public or --refuse-public, not both.'
  }
  if (options.recipeJson && options.noPairing) {
    return 'Recipe JSON output requires runtime pairing; remove --no-pairing.'
  }
  if (options.recipeJson && options.mobilePairing) {
    return 'Recipe JSON output requires runtime pairing; remove --mobile-pairing.'
  }
  if (options.recipeJson && !options.projectRoot) {
    return 'Recipe JSON output requires --project-root.'
  }
  return null
}
