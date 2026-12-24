import { MIO_CLOUD_TEAM_POLICY_FLAGS } from '../../../shared/mio-profiles/mio-cloud-team-policy'
import { isTeamFeatureBlocked } from '../../mio-profiles/cloud-auth/active-team-capabilities'
import {
  AGENT_SKILL_SHARING_BLOCKED_BY_TEAM_CODE,
  AgentSkillSharingError
} from '../../../shared/skills/sharing/agent-skill-sharing-contract'

/** Checked before each write, and again as its request leaves. */
export function assertTeamAllowsSkillSharing(): void {
  if (isTeamFeatureBlocked(MIO_CLOUD_TEAM_POLICY_FLAGS.skillSharing)) {
    throw new AgentSkillSharingError(
      AGENT_SKILL_SHARING_BLOCKED_BY_TEAM_CODE,
      'Skill sharing is turned off by your team.'
    )
  }
}
