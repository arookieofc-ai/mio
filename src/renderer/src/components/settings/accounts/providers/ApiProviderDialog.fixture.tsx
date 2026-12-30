import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { ApiProviderDialog } from './ApiProviderDialog'

function fixture(provider: 'claude' | 'codex', editing: boolean) {
  return defineFixture({
    width: 720,
    render: () => (
      <div style={{ height: 680 }}>
        <ApiProviderDialog
          provider={provider}
          target={{ kind: 'local' }}
          runtime={{ runtime: 'host', label: 'Local' }}
          account={
            editing
              ? {
                  accountId: '00000000-0000-4000-8000-000000000001',
                  label: 'Work API',
                  baseUrl: 'https://api.example.com/v1',
                  models: ['model-first', 'model-second']
                }
              : null
          }
          save={async (settings) => settings}
          onSaved={() => {}}
          onClose={() => {}}
        />
      </div>
    )
  })
}

export const claudeCreate = fixture('claude', false)
export const codexEdit = fixture('codex', true)
