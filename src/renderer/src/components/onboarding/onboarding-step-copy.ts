import { translate } from '@/i18n/i18n'

const defaultAgentTitle = (): string =>
  translate('auto.components.onboarding.OnboardingFlow.198b148b3c', 'Pick your default agent')

export const stepCopy = {
  agent_surface: {
    title: () =>
      translate(
        'components.onboarding.flow.agentSurface.title',
        'How do you want to work with agents?'
      ),
    subtitle: () =>
      translate(
        'components.onboarding.flow.agentSurface.pickWhereAgentsOpen',
        'Pick where new agents open.'
      )
  },
  agent_chat: {
    title: defaultAgentTitle,
    subtitle: () =>
      translate(
        'components.onboarding.flow.agentChat.subtitle',
        'Pick a Chat UI agent. Agents without chat support open in a terminal instead.'
      )
  },
  agent: {
    title: defaultAgentTitle,
    subtitle: () =>
      translate(
        'components.onboarding.flow.agentTerminal.subtitle',
        "Mio works with every CLI agent. Choose the one you'll reach for most."
      )
  },
  theme: {
    title: () =>
      translate('auto.components.onboarding.OnboardingFlow.f396db9f20', 'Make it feel like home'),
    subtitle: () =>
      translate('components.onboarding.theme.changeAnyTime', 'Change any time in Settings.')
  },
  notifications: {
    title: () =>
      translate('auto.components.onboarding.OnboardingFlow.b054332836', 'Set up notifications'),
    subtitle: () =>
      translate(
        'auto.components.onboarding.OnboardingFlow.ff92d15436',
        'Mio will notify you when agents are done or need help.'
      )
  },
  integrations: {
    title: () =>
      translate('auto.components.onboarding.OnboardingFlow.ae3b00ca82', 'Set up GitHub tasks'),
    subtitle: () =>
      translate(
        'auto.components.onboarding.OnboardingFlow.97c42cda00',
        'Install the GitHub CLI to:'
      )
  },
  windows_terminal: {
    title: () =>
      translate(
        'auto.components.onboarding.OnboardingFlow.windowsTerminalTitle',
        'Set Windows terminal defaults'
      ),
    subtitle: () =>
      translate(
        'auto.components.onboarding.OnboardingFlow.windowsTerminalSubtitle',
        'Choose the DEFAULT Shell for new panes and how right-click behaves in the terminal.'
      )
  }
} as const

export const stepTooltipLabels = {
  agent_surface: () =>
    translate('components.onboarding.flow.stepTooltip.agentSurface', 'Chat or Terminal'),
  agent: () => translate('components.onboarding.flow.stepTooltip.agent', 'Default Agent'),
  theme: () => translate('components.onboarding.flow.stepTooltip.theme', 'Appearance'),
  windows_terminal: () =>
    translate('components.onboarding.flow.stepTooltip.windowsTerminal', 'Windows Terminal'),
  notifications: () =>
    translate('components.onboarding.flow.stepTooltip.notifications', 'Notifications'),
  integrations: () =>
    translate('components.onboarding.flow.stepTooltip.integrations', 'Integrations')
} as const
