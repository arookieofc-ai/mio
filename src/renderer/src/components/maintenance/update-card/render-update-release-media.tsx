export type UpdateReleaseMediaState = {
  prefersReducedMotion: boolean
  mediaFailed: boolean
  mediaLoaded: boolean
  onMediaError: () => void
  onMediaLoad: () => void
}

export function renderUpdateReleaseMedia(
  mediaUrl: string | undefined,
  {
    prefersReducedMotion,
    mediaFailed,
    mediaLoaded,
    onMediaError,
    onMediaLoad
  }: UpdateReleaseMediaState
): React.JSX.Element | null {
  if (
    !mediaUrl ||
    mediaFailed ||
    (prefersReducedMotion && mediaUrl.toLowerCase().endsWith('.gif'))
  ) {
    return null
  }
  return (
    <div className="relative overflow-hidden rounded-md">
      {!mediaLoaded && (
        <div
          className="w-full bg-muted/50 animate-pulse rounded-md"
          style={{ aspectRatio: '16/9' }}
        />
      )}
      <img
        src={mediaUrl}
        alt=""
        className={`w-full rounded-md ${mediaLoaded ? '' : 'absolute inset-0'}`}
        style={!mediaLoaded ? { visibility: 'hidden' } : undefined}
        onError={onMediaError}
        onLoad={onMediaLoad}
      />
    </div>
  )
}
