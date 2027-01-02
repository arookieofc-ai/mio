import * as React from 'react'
import { useComposedRefs } from 'radix-ui/internal'
import * as TooltipPrimitive from 'radix-ui/tooltip'

import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/class-names'
import { isKeyboardOrVirtualFocus, lastPressWasTouch } from '@/lib/keyboard/keyboard-input-modality'
import { PortalContainerContext, usePortalContainer } from './portal-container-context'

const TooltipProviderPresence = React.createContext(false)

function TooltipProvider({
  delayDuration = 600,
  skipDelayDuration = 0,
  disableHoverableContent = true,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  // Labels must not stay open through pointer hover and block the controls they describe.
  return (
    <TooltipProviderPresence value={true}>
      <TooltipPrimitive.Provider
        data-slot="tooltip-provider"
        delayDuration={delayDuration}
        skipDelayDuration={skipDelayDuration}
        disableHoverableContent={disableHoverableContent}
        {...props}
      />
    </TooltipProviderPresence>
  )
}

type TooltipInstanceState = {
  open: boolean
  trigger: Element | null
}

const TooltipInstanceContext = React.createContext<React.RefObject<TooltipInstanceState> | null>(
  null
)

function Tooltip({ ...props }: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  const instanceRef = React.useRef<TooltipInstanceState>({ open: false, trigger: null })
  return (
    <TooltipInstanceContext value={instanceRef}>
      <TooltipPrimitive.Root data-slot="tooltip" {...props} />
    </TooltipInstanceContext>
  )
}

function TooltipTrigger({
  ref,
  onFocus,
  onClickCapture,
  onClick,
  onPointerDown,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  const instanceRef = React.use(TooltipInstanceContext)
  const ariaDisabledAtClickCaptureRef = React.useRef<boolean | null>(null)
  const trackTrigger = React.useCallback(
    (node: HTMLButtonElement | null) => {
      if (instanceRef) {
        instanceRef.current.trigger = node
      }
    },
    [instanceRef]
  )
  const composedRef = useComposedRefs(ref, trackTrigger)

  return (
    <TooltipPrimitive.Trigger
      ref={composedRef}
      data-slot="tooltip-trigger"
      onFocus={(event) => {
        onFocus?.(event)
        // Why: focus restored to the trigger after a mouse-closed dialog/menu/panel must not pop the
        // label; preventDefault skips Radix's open-on-focus unless keyboard or assistive tech moved focus.
        if (!isKeyboardOrVirtualFocus()) {
          event.preventDefault()
        }
      }}
      onClickCapture={(event) => {
        // Why: Radix Slot runs an asChild child's onClick before this trigger's onClick, so snapshot first.
        ariaDisabledAtClickCaptureRef.current =
          event?.currentTarget?.getAttribute('aria-disabled') === 'true'
        onClickCapture?.(event)
      }}
      onClick={(event) => {
        const captured = ariaDisabledAtClickCaptureRef.current
        ariaDisabledAtClickCaptureRef.current = null
        const wasAriaDisabled =
          captured ?? event?.currentTarget?.getAttribute('aria-disabled') === 'true'
        onClick?.(event)
        // Why: a disabled control's tooltip says why; pressing it must not cancel or hide that.
        // Touch taps have no hover tooltip and may use onSelect to reveal an inline description.
        if (!lastPressWasTouch() && wasAriaDisabled) {
          event?.preventDefault?.()
        }
      }}
      onPointerDown={(event) => {
        onPointerDown?.(event)
        if (
          event?.pointerType !== 'touch' &&
          !lastPressWasTouch() &&
          event?.currentTarget?.getAttribute('aria-disabled') === 'true' &&
          Boolean(instanceRef?.current.open)
        ) {
          event.preventDefault()
        }
      }}
      {...props}
    />
  )
}

const FLOATING_SURFACE_CLASSES =
  'border border-black/14 bg-[rgba(255,255,255,0.82)] text-black shadow-[0_12px_28px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-2xl dark:border-white/14 dark:bg-[rgba(0,0,0,0.72)] dark:text-white dark:shadow-[0_16px_34px_rgba(0,0,0,0.40),inset_0_1px_0_rgba(255,255,255,0.04)]'

const TAB_PREVIEW_CLASSES = cn(
  'w-64 max-w-[calc(100vw-1rem)] p-3 motion-safe:animate-in motion-safe:fade-in-0 data-[state=closed]:animate-none',
  FLOATING_SURFACE_CLASSES
)

// Why: the arrow tip reaches past the padding, so it stacks under the content it would paint over.
const TOOLTIP_CONTENT_BASE_CLASSES =
  'isolate z-[90] rounded-md text-xs [&>span:has(>[data-slot=tooltip-arrow])]:-z-1'

const tooltipContentVariants = cva(TOOLTIP_CONTENT_BASE_CLASSES, {
  variants: {
    variant: {
      default: `pointer-events-none w-fit origin-(--radix-tooltip-content-transform-origin) animate-in px-3 py-1.5 text-balance shadow-[0_12px_28px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.14)] fade-in-0 zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 ${FLOATING_SURFACE_CLASSES}`,
      'tab-preview': ['pointer-events-none', TAB_PREVIEW_CLASSES],
      // Why: a preview with its own controls takes the pointer; pair it with hoverable content.
      'tab-preview-interactive': TAB_PREVIEW_CLASSES
    }
  },
  defaultVariants: { variant: 'default' }
})

function TooltipContent({
  ref,
  className,
  sideOffset = 0,
  showArrow = true,
  portalContainer,
  variant,
  onPointerDownOutside,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content> &
  VariantProps<typeof tooltipContentVariants> & {
    showArrow?: boolean
    onPlaced?: () => void
    portalContainer?: HTMLElement | null
  }) {
  const container = usePortalContainer(portalContainer)
  const instanceRef = React.use(TooltipInstanceContext)
  const trackContent = React.useCallback(
    (node: HTMLDivElement | null) => {
      if (instanceRef) {
        instanceRef.current.open = node !== null
      }
    },
    [instanceRef]
  )
  const composedRef = useComposedRefs(ref, trackContent)

  return (
    <PortalContainerContext value={container}>
      <TooltipPrimitive.Portal container={container ?? undefined}>
        <TooltipPrimitive.Content
          ref={composedRef}
          data-slot="tooltip-content"
          sideOffset={sideOffset}
          onPointerDownOutside={(event) => {
            onPointerDownOutside?.(event)
            // Why: pressing this tooltip's open aria-disabled trigger counts as pointerdown outside content.
            const trigger = instanceRef?.current.trigger
            const target = event?.detail?.originalEvent?.target ?? event?.target
            if (
              !lastPressWasTouch() &&
              trigger &&
              target instanceof Node &&
              trigger.contains(target) &&
              trigger.getAttribute('aria-disabled') === 'true'
            ) {
              event.preventDefault()
            }
          }}
          // Tooltip portals must layer above the menus/popovers that trigger them.
          className={cn(tooltipContentVariants({ variant }), className)}
          {...props}
        >
          {children}
          {showArrow ? (
            <TooltipPrimitive.Arrow
              data-slot="tooltip-arrow"
              className="size-2.5 translate-y-[calc(-50%_-_2px)] rotate-45 rounded-[2px] border border-black/14 bg-[rgba(255,255,255,0.82)] fill-[rgba(255,255,255,0.82)] dark:border-white/14 dark:bg-[rgba(0,0,0,0.72)] dark:fill-[rgba(0,0,0,0.72)]"
            />
          ) : null}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </PortalContainerContext>
  )
}

function TextTooltip({
  children,
  text,
  side = 'top'
}: {
  children: React.ReactElement
  text: string | null | undefined
  side?: React.ComponentProps<typeof TooltipPrimitive.Content>['side']
}): React.JSX.Element {
  const hasProvider = React.useContext(TooltipProviderPresence)
  const tooltip = (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      {text ? <TextTooltipContent side={side}>{text}</TextTooltipContent> : null}
    </Tooltip>
  )
  return hasProvider ? tooltip : <TooltipProvider>{tooltip}</TooltipProvider>
}

function TextTooltipContent({
  children,
  side = 'top'
}: {
  children: React.ReactNode
  side?: React.ComponentProps<typeof TooltipPrimitive.Content>['side']
}): React.JSX.Element {
  return (
    <TooltipContent side={side} sideOffset={4} className="max-w-80 break-words whitespace-pre-line">
      {children}
    </TooltipContent>
  )
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider, TextTooltip, TextTooltipContent }
