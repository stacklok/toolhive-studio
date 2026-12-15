import { render, screen, act, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../tooltip'

function setHorizontalTruncation(
  el: HTMLElement,
  { scrollWidth, clientWidth }: { scrollWidth: number; clientWidth: number }
) {
  Object.defineProperty(el, 'scrollWidth', {
    configurable: true,
    value: scrollWidth,
  })
  Object.defineProperty(el, 'clientWidth', {
    configurable: true,
    value: clientWidth,
  })
  Object.defineProperty(el, 'scrollHeight', {
    configurable: true,
    value: 20,
  })
  Object.defineProperty(el, 'clientHeight', {
    configurable: true,
    value: 20,
  })
}

describe('Tooltip', () => {
  const originalResizeObserver = globalThis.ResizeObserver
  const originalMutationObserver = globalThis.MutationObserver
  let resizeEntries: Array<{ target: Element; cb: () => void }> = []
  let disconnectedResizeTargets: Element[] = []
  let observedMutationTargets: Node[] = []
  let disconnectedMutationTargets: Node[] = []

  beforeEach(() => {
    resizeEntries = []
    disconnectedResizeTargets = []
    observedMutationTargets = []
    disconnectedMutationTargets = []

    globalThis.ResizeObserver = class MockResizeObserver {
      private cb: () => void
      private observed: Element[] = []
      constructor(cb: ResizeObserverCallback) {
        this.cb = () => cb([], this as unknown as ResizeObserver)
      }
      observe(target: Element) {
        this.observed.push(target)
        resizeEntries.push({ target, cb: this.cb })
      }
      unobserve() {}
      disconnect() {
        disconnectedResizeTargets.push(...this.observed)
      }
    } as unknown as typeof ResizeObserver

    globalThis.MutationObserver = class MockMutationObserver {
      private observed: Node[] = []
      observe(target: Node) {
        this.observed.push(target)
        observedMutationTargets.push(target)
      }
      disconnect() {
        disconnectedMutationTargets.push(...this.observed)
      }
      takeRecords() {
        return []
      }
    } as unknown as typeof MutationObserver
  })

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver
    globalThis.MutationObserver = originalMutationObserver
  })

  it('checks truncation lazily on open and attaches observers only while open', async () => {
    const user = userEvent.setup()

    render(
      <TooltipProvider delayDuration={0}>
        <Tooltip onlyWhenTruncated>
          <TooltipTrigger asChild>
            <button type="button">Long truncated label</button>
          </TooltipTrigger>
          <TooltipContent>Full tooltip text</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    )

    const trigger = screen.getByRole('button', { name: 'Long truncated label' })
    const triggerResizeCount = () =>
      resizeEntries.filter((e) => e.target === trigger).length
    const triggerMutationCount = () =>
      observedMutationTargets.filter((n) => n === trigger).length

    // No ResizeObserver or MutationObserver mounted on the trigger while closed
    expect(triggerResizeCount()).toBe(0)
    expect(triggerMutationCount()).toBe(0)

    // When not truncated, hovering does not open the tooltip or attach observers
    setHorizontalTruncation(trigger, { scrollWidth: 100, clientWidth: 100 })
    await user.hover(trigger)
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    expect(triggerResizeCount()).toBe(0)
    expect(triggerMutationCount()).toBe(0)

    await user.unhover(trigger)

    // Once truncated, hovering opens the tooltip and attaches observers
    setHorizontalTruncation(trigger, { scrollWidth: 250, clientWidth: 100 })
    await user.hover(trigger)

    await waitFor(() => {
      expect(screen.getByRole('tooltip')).toHaveTextContent('Full tooltip text')
    })
    expect(triggerResizeCount()).toBeGreaterThanOrEqual(1)
    expect(triggerMutationCount()).toBe(1)

    // When a resize makes the label fit, the open tooltip closes and disconnects observers
    setHorizontalTruncation(trigger, { scrollWidth: 100, clientWidth: 100 })
    act(() => {
      for (const entry of resizeEntries) {
        if (entry.target === trigger) entry.cb()
      }
    })

    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    })
    expect(disconnectedResizeTargets).toContain(trigger)
    expect(disconnectedMutationTargets).toContain(trigger)
  })

  it('closes an open onlyWhenTruncated tooltip on window resize when text fits', async () => {
    const user = userEvent.setup()

    render(
      <TooltipProvider delayDuration={0}>
        <Tooltip onlyWhenTruncated>
          <TooltipTrigger asChild>
            <button type="button">Ellipsized text</button>
          </TooltipTrigger>
          <TooltipContent>Expanded text</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    )

    const trigger = screen.getByRole('button', { name: 'Ellipsized text' })
    setHorizontalTruncation(trigger, { scrollWidth: 220, clientWidth: 100 })

    await user.hover(trigger)
    await waitFor(() => {
      expect(screen.getByRole('tooltip')).toHaveTextContent('Expanded text')
    })

    setHorizontalTruncation(trigger, { scrollWidth: 100, clientWidth: 100 })
    act(() => {
      fireEvent(window, new Event('resize'))
    })

    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    })
  })

  it('reuses an ancestor TooltipProvider instead of mounting a nested default provider', async () => {
    vi.useFakeTimers()
    try {
      render(
        <TooltipProvider delayDuration={500}>
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button">Delayed trigger</button>
            </TooltipTrigger>
            <TooltipContent>Delayed content</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )

      const trigger = screen.getByRole('button', { name: 'Delayed trigger' })
      fireEvent.pointerMove(trigger, { pointerType: 'mouse' })

      // If Tooltip mounted its own inner TooltipProvider (delayDuration=0),
      // the tooltip would already be open after 50ms.
      await act(async () => {
        vi.advanceTimersByTime(50)
      })
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

      await act(async () => {
        vi.advanceTimersByTime(500)
      })
      expect(screen.getByRole('tooltip')).toHaveTextContent('Delayed content')
    } finally {
      vi.useRealTimers()
    }
  })
})
