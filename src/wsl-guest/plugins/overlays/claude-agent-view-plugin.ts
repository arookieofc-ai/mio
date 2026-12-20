import { createHash } from 'node:crypto'
import { join } from 'node:path'
import {
  installClaudeAgentView,
  removeClaudeAgentView
} from '../../../main/claude/agent-view/agent-view-install'
import { ensureClaudeAgentViewPlugin } from '../../../main/claude/agent-view/agent-view-plugin'

export class RelayClaudeAgentViewPlugin {
  private source = ''

  constructor(private readonly homeDir: string) {}

  setSource(source: string | undefined): void {
    if (source !== undefined) {
      this.source = source
    }
  }

  async materialize(
    instance: string,
    configDir = join(this.homeDir, '.claude')
  ): Promise<{ pluginDir: string; configDir: string } | undefined> {
    if (!this.source) {
      await removeClaudeAgentView(join(configDir, 'settings.json'))
      return undefined
    }
    if (!(await installClaudeAgentView(join(configDir, 'settings.json')))) {
      return undefined
    }
    const id = createHash('sha256').update(instance).digest('hex').slice(0, 32)
    return {
      pluginDir: await ensureClaudeAgentViewPlugin(
        join(this.homeDir, '.mio-relay', 'claude-plugins', id),
        this.source
      ),
      configDir
    }
  }
}
