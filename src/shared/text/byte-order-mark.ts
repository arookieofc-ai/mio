export const BYTE_ORDER_MARK = '\uFEFF'

export function hasByteOrderMark(content: string): boolean {
  return content.startsWith(BYTE_ORDER_MARK)
}

export function stripByteOrderMark(content: string): string {
  return hasByteOrderMark(content) ? content.slice(1) : content
}

export function withByteOrderMarkOf(fileText: string, text: string): string {
  return text && hasByteOrderMark(fileText) ? BYTE_ORDER_MARK + text : text
}
