import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { REVIEW_POLICY_PATH } from '../../shared/code-review/review-policy-path'
import { gitExecFileAsync } from '../git/command-runner/git-exec-file'

export type ReviewPolicy = {
  text: string | null
  source: 'default-branch' | 'working-tree' | 'none'
}

const MAX_POLICY_CHARS = 6_000

async function showFromRef(workdir: string, ref: string): Promise<string | null> {
  try {
    const { stdout } = await gitExecFileAsync(['show', `${ref}:${REVIEW_POLICY_PATH}`], {
      cwd: workdir,
      timeout: 5_000
    })
    return stdout.trim() || null
  } catch {
    return null
  }
}

/** Reads the review policy from the default branch so a change cannot loosen its own review. */
export async function loadReviewPolicy(workdir: string, base?: string): Promise<ReviewPolicy> {
  const refs: string[] = []
  try {
    const { stdout } = await gitExecFileAsync(
      ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'],
      { cwd: workdir, timeout: 5_000 }
    )
    refs.push(stdout.trim())
  } catch {
    // Fall back to the usual default branch names.
  }
  for (const ref of [...refs, base ?? '', 'origin/main', 'origin/master', 'main', 'master']) {
    const text = ref ? await showFromRef(workdir, ref) : null
    if (text) {
      return { text: text.slice(0, MAX_POLICY_CHARS), source: 'default-branch' }
    }
  }
  try {
    const text = (await readFile(join(workdir, REVIEW_POLICY_PATH), 'utf8')).trim()
    if (text) {
      return { text: text.slice(0, MAX_POLICY_CHARS), source: 'working-tree' }
    }
  } catch {
    // No review policy in this workspace.
  }
  return { text: null, source: 'none' }
}

export function formatReviewPolicyPromptSection(policy: ReviewPolicy): string | undefined {
  if (!policy.text) {
    return undefined
  }
  return `Repository review policy (${REVIEW_POLICY_PATH} from the ${policy.source}; follow it, it overrides the defaults above where they differ):\n${policy.text}`
}
