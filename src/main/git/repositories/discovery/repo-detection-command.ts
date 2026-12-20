import { gitExecFileAsync } from '../../command-runner/git-exec-file'

export async function runGitRepoOutput(args: string[], options: { cwd: string }): Promise<string> {
  const { stdout } = await gitExecFileAsync(args, {
    cwd: options.cwd,
    // Host Git on purpose: read-only detection of whether and where a folder is a repo.
    hostGit: true,
    timeout: 15_000
  })
  return stdout
}
