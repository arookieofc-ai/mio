export function formatFieldLine([key, value]: [string, unknown]): string {
  return `${key}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`
}
