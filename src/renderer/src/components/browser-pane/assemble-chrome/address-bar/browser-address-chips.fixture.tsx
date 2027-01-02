import { useRef } from 'react'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import BrowserAddressBar from './BrowserAddressBar'
import { BrowserOpenSourceFileButton } from './browser-address-chips'

function AddressBar(): React.JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <BrowserAddressBar
      pageId="address-icons"
      value="file:///workspace/report.html"
      inputRef={inputRef}
      onChange={() => {}}
      onSubmit={() => {}}
      onNavigate={() => {}}
      trailing={<BrowserOpenSourceFileButton onOpen={() => {}} />}
    />
  )
}

export const addressIcons = defineFixture({ width: 560, render: () => <AddressBar /> })
