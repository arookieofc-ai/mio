// Reuse the action bundle across unrelated store writes so app-wide effects stay mounted.
export function createAppActionSelector<Actions extends object>(
  project: (state: Actions) => Actions
): (state: Actions) => Actions {
  let cached: Actions | undefined

  function matches(actions: Actions, state: Actions): boolean {
    for (const key in actions) {
      if (Object.hasOwn(actions, key) && actions[key] !== state[key]) {
        return false
      }
    }
    return true
  }

  return (state) => {
    if (!cached || !matches(cached, state)) {
      cached = project(state)
    }
    return cached
  }
}
