export function cjk(ko, zh, ja) {
  return { ko, zh, ja }
}

export function zhJa(zh, ja) {
  return { zh, ja }
}

export function englishIncludes(pattern, replacement, whenEnIncludes) {
  return { pattern, replacement, whenEnIncludes }
}

export function englishMatches(pattern, replacement, whenEnMatches) {
  return { pattern, replacement, whenEnMatches }
}
