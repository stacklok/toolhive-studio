import * as React from 'react'
import * as TooltipPrimitive from '@radix-ui/react-tooltip'

import { cn } from '@/common/lib/utils'

function isElementTruncated(element: HTMLElement | null): boolean {
  if (!element) return false
  return (
    element.scrollWidth > element.clientWidth ||
    element.scrollHeight > element.clientHeight
  )
}

const HasTooltipProviderContext = React.createContext(false)

function TooltipProvider({
  delayDuration = 0,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <HasTooltipProviderContext.Provider value={true}>
      <TooltipPrimitive.Provider
        data-slot="tooltip-provider"
        delayDuration={delayDuration}
        {...props}
      />
    </HasTooltipProviderContext.Provider>
  )
}

type TooltipProps = React.ComponentProps<typeof TooltipPrimitive.Root> & {
  onlyWhenTruncated?: boolean
}

const TruncateContext = React.createContext<{
  onlyWhenTruncated: boolean
  setTriggerElement: (node: HTMLElement | null) => void
} | null>(null)

function Tooltip({
  onlyWhenTruncated = false,
  onOpenChange,
  open,
  ...props
}: TooltipProps) {
  const hasProvider = React.useContext(HasTooltipProviderContext)
  const triggerRef = React.useRef<HTMLElement | null>(null)
  const [internalOpen, setInternalOpen] = React.useState(false)

  const setTriggerElement = React.useCallback((node: HTMLElement | null) => {
    triggerRef.current = node
  }, [])

  const contextValue = React.useMemo(
    () => (onlyWhenTruncated ? { onlyWhenTruncated, setTriggerElement } : null),
    [onlyWhenTruncated, setTriggerElement]
  )

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (onlyWhenTruncated) {
        // Measure truncation lazily on open instead of attaching ResizeObserver +
        // MutationObserver + window resize listeners to every mounted cell.
        const shouldOpen = nextOpen && isElementTruncated(triggerRef.current)
        setInternalOpen(shouldOpen)
        onOpenChange?.(shouldOpen)
        return
      }
      onOpenChange?.(nextOpen)
    },
    [onlyWhenTruncated, onOpenChange]
  )

  React.useEffect(() => {
    if (!onlyWhenTruncated || !internalOpen) return
    const checkAndCloseIfNotTruncated = () => {
      if (!isElementTruncated(triggerRef.current)) {
        setInternalOpen(false)
        onOpenChange?.(false)
      }
    }
    window.addEventListener('resize', checkAndCloseIfNotTruncated)
    const node = triggerRef.current
    const mutationObserver =
      node && typeof MutationObserver !== 'undefined'
        ? new MutationObserver(checkAndCloseIfNotTruncated)
        : null
    mutationObserver?.observe(node!, {
      characterData: true,
      childList: true,
      subtree: true,
    })
    const resizeObserver =
      node && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(checkAndCloseIfNotTruncated)
        : null
    if (node) resizeObserver?.observe(node)
    return () => {
      window.removeEventListener('resize', checkAndCloseIfNotTruncated)
      mutationObserver?.disconnect()
      resizeObserver?.disconnect()
    }
  }, [onlyWhenTruncated, internalOpen, onOpenChange])

  const resolvedOpen = onlyWhenTruncated ? internalOpen : open
  const resolvedOnOpenChange = onlyWhenTruncated
    ? handleOpenChange
    : onOpenChange

  const root = (
    <TruncateContext.Provider value={contextValue}>
      <TooltipPrimitive.Root
        data-slot="tooltip"
        {...props}
        open={resolvedOpen}
        onOpenChange={resolvedOnOpenChange}
      />
    </TruncateContext.Provider>
  )

  return hasProvider ? root : <TooltipProvider>{root}</TooltipProvider>
}

const TooltipTrigger = React.forwardRef<
  HTMLButtonElement,
  React.ComponentProps<typeof TooltipPrimitive.Trigger>
>(function TooltipTrigger({ ...props }, forwardedRef) {
  const ctx = React.useContext(TruncateContext)

  const setRefs = React.useCallback(
    (node: HTMLButtonElement | null) => {
      if (ctx) {
        ctx.setTriggerElement(node)
      }
      // forward to consumer
      if (typeof forwardedRef === 'function') {
        forwardedRef(node)
      } else if (forwardedRef) {
        ;(forwardedRef as React.RefObject<HTMLButtonElement | null>).current =
          node
      }
    },
    [ctx, forwardedRef]
  )

  return (
    <TooltipPrimitive.Trigger
      ref={ctx?.onlyWhenTruncated ? setRefs : forwardedRef}
      data-slot="tooltip-trigger"
      {...props}
    />
  )
})

function TooltipContent({
  className,
  sideOffset = 0,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(
          `bg-primary text-primary-foreground animate-in fade-in-0 zoom-in-95
          data-[state=closed]:animate-out data-[state=closed]:fade-out-0
          data-[state=closed]:zoom-out-95 data-[side=bottom]:slide-in-from-top-2
          data-[side=left]:slide-in-from-right-2
          data-[side=right]:slide-in-from-left-2
          data-[side=top]:slide-in-from-bottom-2 z-50 w-fit
          origin-(--radix-tooltip-content-transform-origin) rounded-md px-3
          py-1.5 text-xs text-balance`,
          className
        )}
        {...props}
      >
        {children}
        <TooltipPrimitive.Arrow
          className="bg-primary fill-primary z-50 size-2.5
            translate-y-[calc(-50%-2px)] rotate-45 rounded-[2px]"
        />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }
