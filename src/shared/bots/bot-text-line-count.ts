/** A text's line count as an editor shows it: a final newline adds no line. */
export function textLineCount(text: string): number {
  return text.replace(/\n$/, '').split('\n').length
}
