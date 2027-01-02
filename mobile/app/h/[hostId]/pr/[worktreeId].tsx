import { MobileSourceControlTabRedirect } from '../../../../src/source-control/panel/MobileSourceControlTabRedirect'

// Redirect legacy deep links to Source Control’s PR tab; wide SessionDockColumn opens that hub directly with initialTab="pr".
export default function PrRedirect() {
  return <MobileSourceControlTabRedirect tab="pr" />
}
