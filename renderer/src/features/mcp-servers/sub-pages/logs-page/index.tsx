import { useParams, useSearch } from '@tanstack/react-router'
import { Button } from '@/common/components/ui/button'
import { ChevronLeft, Copy } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  getApiV1BetaWorkloadsByNameLogsOptions,
  getApiV1BetaWorkloadsByNameProxyLogsOptions,
} from '@common/api/generated/@tanstack/react-query.gen'
import { RefreshButton } from '@/common/components/refresh-button'
import { LinkViewTransition } from '@/common/components/link-view-transition'
import { InputSearch } from '@/common/components/ui/input-search'
import { useCopyToClipboard } from '@/common/hooks/use-copy-to-clipboard'
import { createHighlightRegex, highlight } from './search'
import { Skeleton } from '@/common/components/ui/skeleton'

const LOG_LINE_HEIGHT_PX = 22
const VIRTUALIZE_THRESHOLD = 200

// Generate skeleton counts once to avoid calling Math.random during render
const SKELETON_COUNTS = Array.from(
  { length: 20 },
  () => Math.floor(Math.random() * 6) + 1
)

function SkeletonLogs() {
  return (
    <div
      className="flex w-full flex-col gap-4 p-10"
      data-testid="skeleton-logs"
    >
      {SKELETON_COUNTS.map((numSkeletons, i) => (
        <div key={i} className="flex w-full gap-2">
          <Skeleton className="h-4 w-12 shrink-0" />
          {Array.from({ length: numSkeletons }).map((_, j) => (
            <Skeleton key={j} className="h-4 flex-1" />
          ))}
        </div>
      ))}
    </div>
  )
}

function useLogs() {
  const { serverName, groupName } = useParams({
    from: '/logs/$groupName/$serverName',
  })
  const { remote } = useSearch({ from: '/logs/$groupName/$serverName' })
  return useQuery({
    ...(remote
      ? getApiV1BetaWorkloadsByNameProxyLogsOptions({
          path: { name: serverName },
        })
      : getApiV1BetaWorkloadsByNameLogsOptions({ path: { name: serverName } })),

    enabled: !!serverName && !!groupName,
  })
}

export function LogsPage() {
  'use no memo'
  const { serverName, groupName } = useParams({
    from: '/logs/$groupName/$serverName',
  })
  const [search, setSearch] = useState('')
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const { copy } = useCopyToClipboard()
  const { data: logs, refetch, isFetching, isLoading } = useLogs()
  const isLoadingState = isLoading || isFetching

  const logLines = useMemo(
    () =>
      typeof logs === 'string'
        ? logs.split('\n').filter((line) => line.trim())
        : [],
    [logs]
  )

  const filteredLogs = useMemo(() => {
    if (!search) return logLines
    const needle = search.toLowerCase()
    return logLines.filter((line) => line.toLowerCase().includes(needle))
  }, [logLines, search])

  const highlightRegex = useMemo(() => createHighlightRegex(search), [search])

  const shouldVirtualize = filteredLogs.length > VIRTUALIZE_THRESHOLD

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: shouldVirtualize ? filteredLogs.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => LOG_LINE_HEIGHT_PX,
    measureElement: (el) =>
      el.getBoundingClientRect().height || LOG_LINE_HEIGHT_PX,
    overscan: 20,
    initialRect: { width: 800, height: 600 },
    useFlushSync: false,
  })

  const virtualItems = shouldVirtualize ? virtualizer.getVirtualItems() : []

  return (
    <div className="flex h-full w-full flex-col">
      <div className="mb-2">
        <LinkViewTransition to="/group/$groupName" params={{ groupName }}>
          <Button variant="outline" aria-label="Back" className="rounded-full">
            <ChevronLeft className="size-4" />
            Back
          </Button>
        </LinkViewTransition>
      </div>
      <div className="flex flex-col gap-5">
        <h1 className="text-page-title m-0 p-0">{serverName}</h1>

        <div className="mb-4 flex justify-between">
          <InputSearch
            placeholder="Search log"
            value={search}
            onChange={(v) => setSearch(v)}
            aria-label="Search log"
          />

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={() => copy(filteredLogs.join('\n'))}
              disabled={filteredLogs.length === 0}
              aria-label="Copy logs"
            >
              <Copy className="size-4" />
              Copy logs
            </Button>
            <RefreshButton refresh={refetch} aria-label="Refresh" />
          </div>
        </div>
      </div>
      <div
        ref={scrollRef}
        className="bg-card dark:border-secondary max-h-[70vh] min-h-0 flex-1
          overflow-auto rounded-md border"
      >
        {isLoadingState ? (
          <SkeletonLogs />
        ) : (
          <pre
            className="text-foreground p-5 font-mono text-[13px] leading-[22px]
              font-normal"
          >
            {filteredLogs.length ? (
              shouldVirtualize ? (
                <div
                  style={{
                    height: `${virtualizer.getTotalSize()}px`,
                    width: '100%',
                    position: 'relative',
                  }}
                >
                  {virtualItems.map((virtualRow) => {
                    const line = filteredLogs[virtualRow.index]
                    if (line === undefined) return null
                    return (
                      <span
                        key={virtualRow.key}
                        data-index={virtualRow.index}
                        ref={virtualizer.measureElement}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          transform: `translateY(${virtualRow.start}px)`,
                        }}
                      >
                        {highlight(line, search, highlightRegex)}
                        {'\n'}
                      </span>
                    )
                  })}
                </div>
              ) : (
                filteredLogs.map((line, i) => (
                  <span key={i}>
                    {highlight(line, search, highlightRegex)}
                    {'\n'}
                  </span>
                ))
              )
            ) : (
              <div className="text-muted-foreground">
                {search ? 'No logs match your search' : 'No logs available'}
              </div>
            )}
          </pre>
        )}
      </div>
    </div>
  )
}
