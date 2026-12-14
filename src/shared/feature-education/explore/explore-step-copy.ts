export type ExploreStepCopy<Id extends string> = {
  readonly id: Id
  // Short label rendered in the rail.
  readonly name: string
  // Subtitle naming the current workflow slice, shown under the modal title.
  readonly subtitle: string
  // One-sentence summary rendered under the subtitle.
  readonly description: string
}

export function stepWithMatchingSubtitle<Id extends string>(
  id: Id,
  name: string,
  description: string
): ExploreStepCopy<Id> {
  return { id, name, subtitle: name, description }
}
