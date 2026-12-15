export function insertForwardArgsBeforeDestination(
  args: readonly string[],
  forwardArgs: readonly string[]
): string[] {
  const destinationIndex = args.lastIndexOf('--')
  if (destinationIndex === -1) {
    return [...forwardArgs, ...args]
  }
  // Why: OpenSSH parses options only before `--`; after it, args are the destination and remote command.
  return [...args.slice(0, destinationIndex), ...forwardArgs, ...args.slice(destinationIndex)]
}
