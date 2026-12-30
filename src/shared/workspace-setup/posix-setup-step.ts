export type ImportedStep = { run: string; workingDirectory?: string }

export function posixSetupStep(step: ImportedStep, isolateStep: boolean): string {
  if (!isolateStep && !step.workingDirectory) {
    return step.run
  }
  const lines = ['(']
  if (step.workingDirectory) {
    lines.push(`cd ${step.workingDirectory} || exit 1`)
  }
  lines.push(step.run, ')')
  return lines.join('\n')
}
