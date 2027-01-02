// Git display paths use only '/' as a separator.
export function splitRelativePathLabel(path: string): { name: string; folder: string } {
  const slash = path.lastIndexOf('/')
  return slash === -1
    ? { name: path, folder: '' }
    : { name: path.slice(slash + 1), folder: path.slice(0, slash) }
}
