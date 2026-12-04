import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  postApiV1BetaSkillsBuild,
  type Options,
} from '@common/api/generated/sdk.gen'
import { getApiV1BetaSkillsBuildsQueryKey } from '@common/api/generated/@tanstack/react-query.gen'
import type { PostApiV1BetaSkillsBuildData } from '@common/api/generated/types.gen'
import { trackEvent } from '@/common/lib/analytics'

export class BuildSkillError extends Error {
  readonly status?: number
  constructor(message: string, status?: number) {
    super(message)
    this.name = 'BuildSkillError'
    this.status = status
  }
}

function extractBuildErrorMessage(error: unknown): string {
  if (typeof error === 'string' && error.trim()) {
    return error.trim()
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim()
  }
  if (
    typeof error === 'object' &&
    error !== null &&
    'error' in error &&
    typeof (error as { error: unknown }).error === 'string' &&
    (error as { error: string }).error.trim()
  ) {
    return (error as { error: string }).error.trim()
  }
  return 'Failed to build skill'
}

export function useMutationBuildSkill() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (variables: Options<PostApiV1BetaSkillsBuildData>) => {
      const result = await postApiV1BetaSkillsBuild({
        ...variables,
        throwOnError: false,
      })
      if (result.error !== undefined) {
        throw new BuildSkillError(
          extractBuildErrorMessage(result.error),
          result.response?.status
        )
      }
      return result.data
    },
    onSuccess: (data, variables) => {
      trackEvent('Skills: build succeeded', {
        has_tag: variables.body?.tag ? 'true' : 'false',
        has_reference: data?.reference ? 'true' : 'false',
        ...(variables.body?.force ? { force: 'true' } : {}),
      })
      queryClient.invalidateQueries({
        queryKey: getApiV1BetaSkillsBuildsQueryKey(),
      })
    },
    onError: (_error, variables) => {
      trackEvent('Skills: build failed', {
        has_tag: variables.body?.tag ? 'true' : 'false',
        ...(variables.body?.force ? { force: 'true' } : {}),
      })
    },
  })
}
