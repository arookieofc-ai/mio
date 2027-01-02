import React from 'react'
import { ShortcutRecorderButton } from './ShortcutRecorderButton'
import { ShortcutRemoveButton } from './ShortcutRemoveButton'

type ShortcutBindingSubRowProps = Omit<
  React.ComponentProps<typeof ShortcutRecorderButton>,
  'compact'
> & {
  onRemove: React.ComponentProps<typeof ShortcutRemoveButton>['onRemove']
}

// Align extra bindings with the command row’s recorder.
export function ShortcutBindingSubRow(props: ShortcutBindingSubRowProps): React.JSX.Element {
  const { isAppendSlot = false } = props
  return (
    <div className="group/binding flex min-h-8 items-center gap-1 rounded-md py-0.5 pr-2 pl-5 transition-colors hover:bg-accent/30">
      <div className="min-w-0 flex-1" />
      {/* Reveal removal on hover/focus; reserve the append slot’s column to keep recorders aligned. */}
      {isAppendSlot ? (
        <span className="size-6 shrink-0" aria-hidden="true" />
      ) : (
        <div className="can-hover:opacity-0 shrink-0 transition-opacity group-hover/binding:opacity-100 group-focus-within/binding:opacity-100">
          <ShortcutRemoveButton
            actionId={props.actionId}
            title={props.title}
            bindingIndex={props.bindingIndex}
            onRemove={props.onRemove}
          />
        </div>
      )}
      <div className="shrink-0">
        <ShortcutRecorderButton
          actionId={props.actionId}
          title={props.title}
          platform={props.platform}
          isDigitIndex={props.isDigitIndex}
          binding={props.binding}
          bindingIndex={props.bindingIndex}
          bindingCount={props.bindingCount}
          recording={props.recording}
          isAppendSlot={isAppendSlot}
          onStartRecording={props.onStartRecording}
          onCancelRecording={props.onCancelRecording}
          onCapture={props.onCapture}
          onClearError={props.onClearError}
        />
      </div>
    </div>
  )
}
