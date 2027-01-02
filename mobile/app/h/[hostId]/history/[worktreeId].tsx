import { MobileSourceControlTabRedirect } from '../../../../src/source-control/panel/MobileSourceControlTabRedirect'

// Redirect old deep links/cached navigation to the Source Control hub’s History tab.
export default function HistoryRedirect() {
  return <MobileSourceControlTabRedirect tab="history" />
}
