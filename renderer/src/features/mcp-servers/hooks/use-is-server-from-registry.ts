import {
  getApiV1BetaRegistryByNameServersOptions,
  getApiV1BetaWorkloadsByNameOptions,
} from '@common/api/generated/@tanstack/react-query.gen'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { gt as semverGt, valid as semverValid } from 'semver'
import type {
  RegistryImageMetadata,
  RegistryRemoteServerMetadata,
  V1ListServersResponse,
} from '@common/api/registry-types'

const REGISTRY_INDEX_STALE_TIME_MS = 60_000

interface RegistryServerIndex {
  byUrl: Map<string, RegistryRemoteServerMetadata>
  byImage: Map<string, RegistryImageMetadata>
}

const registryIndexCache = new WeakMap<
  V1ListServersResponse,
  RegistryServerIndex
>()

function getRegistryIndex(
  data: V1ListServersResponse | undefined
): RegistryServerIndex | null {
  if (!data) return null
  const cached = registryIndexCache.get(data)
  if (cached) return cached

  const byUrl = new Map<string, RegistryRemoteServerMetadata>()
  for (const item of data.remote_servers ?? []) {
    if (item.url && !byUrl.has(item.url)) {
      byUrl.set(item.url, item)
    }
  }

  const byImage = new Map<string, RegistryImageMetadata>()
  for (const item of data.servers ?? []) {
    const key = getImageNameWithoutTag(item.image)
    if (key && !byImage.has(key)) {
      byImage.set(key, item)
    }
  }

  const index = { byUrl, byImage }
  registryIndexCache.set(data, index)
  return index
}

export interface ServerWorkloadHint {
  image?: string
  remote?: boolean
}

export interface IsFromRegistryToolDiff {
  hasExactMatch: boolean
  addedTools: string[]
  missingTools: string[]
}

function getImageNameWithoutTag(image: string | undefined): string {
  if (!image) return ''
  const lastColonIndex = image.lastIndexOf(':')
  return lastColonIndex !== -1 ? image.slice(0, lastColonIndex) : image
}

function getImageTag(image: string | undefined): string {
  if (!image) return ''
  const lastColonIndex = image.lastIndexOf(':')
  return lastColonIndex !== -1 ? image.slice(lastColonIndex + 1) : ''
}

function hasRegistryTagUpdate(registryTag: string, localTag: string): boolean {
  if (registryTag === localTag) return false

  const registryVersion = semverValid(registryTag)
  const localVersion = semverValid(localTag)

  if (registryVersion && localVersion) {
    return semverGt(registryVersion, localVersion)
  }

  // Non-semver tags keep the previous "any difference is drift" behavior.
  return true
}

export function useIsServerFromRegistry(
  serverName: string,
  workloadHint?: ServerWorkloadHint
) {
  const hasInlineContainerImage = Boolean(
    workloadHint &&
    !workloadHint.remote &&
    workloadHint.image &&
    workloadHint.image !== 'remote' &&
    !workloadHint.image.startsWith('remote ')
  )
  const { data: fetchedWorkload } = useQuery({
    ...getApiV1BetaWorkloadsByNameOptions({
      path: { name: serverName || '' },
    }),
    enabled: !!serverName && !hasInlineContainerImage,
    staleTime: REGISTRY_INDEX_STALE_TIME_MS,
    retry: false,
  })
  const { data } = useQuery({
    ...getApiV1BetaRegistryByNameServersOptions({ path: { name: 'default' } }),
    enabled: !!serverName,
    staleTime: REGISTRY_INDEX_STALE_TIME_MS,
    retry: false,
  })

  const workloadImage = hasInlineContainerImage
    ? workloadHint?.image
    : fetchedWorkload?.image
  const workloadUrl = hasInlineContainerImage ? undefined : fetchedWorkload?.url

  const matchedRegistryItem = useMemo(() => {
    const index = getRegistryIndex(data as V1ListServersResponse | undefined)
    if (!index) return undefined
    // If workload has a URL defined, it's a remote server - match by URL
    if (workloadUrl) {
      return index.byUrl.get(workloadUrl)
    }
    if (workloadImage?.length) {
      return index.byImage.get(getImageNameWithoutTag(workloadImage))
    }
    return undefined
  }, [data, workloadUrl, workloadImage])

  const isFromRegistry =
    matchedRegistryItem && !!matchedRegistryItem?.tools?.length

  // Only check tag drift for container servers (not remote servers)
  const registryTag =
    matchedRegistryItem && 'image' in matchedRegistryItem
      ? getImageTag(matchedRegistryItem.image)
      : undefined
  const localTag = workloadImage ? getImageTag(workloadImage) : undefined

  const hasTagDrift =
    registryTag !== undefined && localTag !== undefined
      ? hasRegistryTagUpdate(registryTag, localTag)
      : false

  const drift = hasTagDrift
    ? {
        localTag: localTag!,
        registryTag: registryTag!,
      }
    : null

  const getToolsDiffFromRegistry = (
    tools: string[]
  ): IsFromRegistryToolDiff | null => {
    if (!matchedRegistryItem?.tools) {
      return null
    }

    // Check for exact match first
    if (matchedRegistryItem.tools.length === tools.length) {
      const sortedRegistryTools = [...matchedRegistryItem.tools].sort()
      const sortedTools = [...tools].sort()

      const hasExactMatch = sortedRegistryTools.every(
        (name, i) => sortedTools[i] === name
      )

      if (hasExactMatch) {
        return {
          hasExactMatch: true,
          addedTools: [],
          missingTools: [],
        }
      }
    }

    // Calculate diff if no exact match
    const registryToolsSet = new Set<string>(
      matchedRegistryItem.tools as string[]
    )
    const serverToolsSet = new Set(tools)

    // Tools in server but not in registry (deduplicated)
    const addedTools = Array.from(serverToolsSet).filter(
      (tool) => !registryToolsSet.has(tool)
    )

    // Tools in registry but not in server (deduplicated)
    const missingTools = Array.from(registryToolsSet).filter(
      (tool) => !serverToolsSet.has(tool)
    )

    return {
      hasExactMatch: false,
      addedTools,
      missingTools,
    }
  }

  if (!isFromRegistry || !serverName)
    return {
      getToolsDiffFromRegistry,
      isFromRegistry: false,
      registryTools: [],
      drift,
      matchedRegistryItem: undefined,
    }

  return {
    getToolsDiffFromRegistry,
    isFromRegistry,
    registryTools: matchedRegistryItem.tools,
    drift,
    matchedRegistryItem,
  }
}
