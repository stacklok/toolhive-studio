import { render, screen, act, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../tooltip'

function setTruncation(
  el: HTMLElement,
  {
    scrollWidth = 100,
    clientWidth = 100,
    scrollHeight = 20,
    clientHeight = 20,
  }: {
    scrollWidth?: number
    clientWidth?: number
    scrollHeight?: number
    clientHeight?: number
  }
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
    value: scrollHeight,
  })
  Object.defineProperty(el, 'clientHeight', {
    configurable: true,
    value: clientHeight,
  })
}

describe('Tooltip', () => {
  const originalResizeObserver = globalThis.ResizeObserver
  const originalMutationObserver = globalThis.MutationObserver
  let resizeEntries: Array<{
    target: Element
    cb: () => void
    disconnected: boolean
  }> = []
  let mutationEntries: Array<{
    target: Node
    cb: () => void
    disconnected: boolean
  }> = []

  beforeEach(() => {
    resizeEntries = []
    mutationEntries = []

    globalThis.ResizeObserver = class MockResizeObserver {
      private cb: () => void
      private entries: Array<{
        target: Element
        cb: () => void
        disconnected: boolean
      }> = []
      constructor(cb: ResizeObserverCallback) {
        this.cb = () => cb([], this as unknown as ResizeObserver)
      }
      observe(target: Element) {
        const entry = { target, cb: this.cb, disconnected: false }
        this.entries.push(entry)
        resizeEntries.push(entry)
      }
      unobserve() {}
      disconnect() {
        for (const entry of this.entries) {
          entry.disconnected = true
        }
      }
    } as unknown as typeof ResizeObserver

    globalThis.MutationObserver = class MockMutationObserver {
      private cb: () => void
      private entries: Array<{
        target: Node
        cb: () => void
        disconnected: boolean
      }> = []
      constructor(cb: MutationCallback) {
        this.cb = () => cb([], this as unknown as MutationObserver)
      }
      observe(target: Node) {
        const entry = { target, cb: this.cb, disconnected: false }
        this.entries.push(entry)
        mutationEntries.push(entry)
      }
      disconnect() {
        for (const entry of this.entries) {
          entry.disconnected = true
        }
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

  it('checks truncation lazily on open and attaches its own observers only while open', async () => {
    const user = userEvent.setup()

    // Measure Radix's baseline ResizeObserver count on a normal open Tooltip so
    // we can distinguish Tooltip's own truncation observer from Radix's Popper observer.
    const baseline = render(
      <TooltipProvider delayDuration={0}>
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button">Baseline trigger</button>
          </TooltipTrigger>
          <TooltipContent>Baseline content</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    )
    const baselineTrigger = screen.getByRole('button', {
      name: 'Baseline trigger',
    })
    await user.hover(baselineTrigger)
    await waitFor(() => {
      expect(screen.getByRole('tooltip')).toHaveTextContent('Baseline content')
    })
    const baselineResizeObserversOnTrigger = resizeEntries.filter(
      (e) => e.target === baselineTrigger && !e.disconnected
    ).length
    baseline.unmount()
    resizeEntries = []
    mutationEntries = []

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
    const triggerResizeEntries = () =>
      resizeEntries.filter((e) => e.target === trigger)
    const triggerMutationEntries = () =>
      mutationEntries.filter((e) => e.target === trigger)

    // No ResizeObserver or MutationObserver mounted on the trigger while closed
    expect(triggerResizeEntries()).toHaveLength(0)
    expect(triggerMutationEntries()).toHaveLength(0)

    // When not truncated, hovering does not open the tooltip or attach observers
    setTruncation(trigger, { scrollWidth: 100, clientWidth: 100 })
    await user.hover(trigger)
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    expect(triggerResizeEntries()).toHaveLength(0)
    expect(triggerMutationEntries()).toHaveLength(0)

    await user.unhover(trigger)

    // Once truncated, hovering opens the tooltip and attaches Tooltip's own observers
    setTruncation(trigger, { scrollWidth: 250, clientWidth: 100 })
    await user.hover(trigger)

    await waitFor(() => {
      expect(screen.getByRole('tooltip')).toHaveTextContent('Full tooltip text')
    })
    const activeTriggerResizeEntries = triggerResizeEntries().filter(
      (e) => !e.disconnected
    )
    expect(activeTriggerResizeEntries).toHaveLength(
      baselineResizeObserversOnTrigger + 1
    )
    expect(
      triggerMutationEntries().filter((e) => !e.disconnected)
    ).toHaveLength(1)

    // When a resize makes the label fit, the open tooltip closes and disconnects every observer
    setTruncation(trigger, { scrollWidth: 100, clientWidth: 100 })
    act(() => {
      for (const entry of activeTriggerResizeEntries) {
        entry.cb()
      }
    })

    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    })
    expect(triggerResizeEntries().every((e) => e.disconnected)).toBe(true)
    expect(triggerMutationEntries().every((e) => e.disconnected)).toBe(true)
  })

  it('opens for vertically truncated elements and closes when mutation makes text fit', async () => {
    const user = userEvent.setup()

    render(
      <TooltipProvider delayDuration={0}>
        <Tooltip onlyWhenTruncated>
          <TooltipTrigger asChild>
            <button type="button">Multi-line clamped label</button>
          </TooltipTrigger>
          <TooltipContent>Full multi-line text</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    )

    const trigger = screen.getByRole('button', {
      name: 'Multi-line clamped label',
    })
    setTruncation(trigger, { scrollHeight: 60, clientHeight: 20 })

    await user.hover(trigger)
    await waitFor(() => {
      expect(screen.getByRole('tooltip')).toHaveTextContent(
        'Full multi-line text'
      )
    })

    const triggerMutation = mutationEntries.find(
      (e) => e.target === trigger && !e.disconnected
    )
    expect(triggerMutation).toBeDefined()

    setTruncation(trigger, { scrollHeight: 20, clientHeight: 20 })
    act(() => {
      triggerMutation?.cb()
    })

    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    })
    expect(triggerMutation?.disconnected).toBe(true)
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
    setTruncation(trigger, { scrollWidth: 220, clientWidth: 100 })

    await user.hover(trigger)
    await waitFor(() => {
      expect(screen.getByRole('tooltip')).toHaveTextContent('Expanded text')
    })

    setTruncation(trigger, { scrollWidth: 100, clientWidth: 100 })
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
