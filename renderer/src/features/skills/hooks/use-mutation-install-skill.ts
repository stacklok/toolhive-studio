import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  postApiV1BetaSkills,
  type Options,
} from '@common/api/generated/sdk.gen'
import { getApiV1BetaSkillsQueryKey } from '@common/api/generated/@tanstack/react-query.gen'
import type {
  PkgApiV1InstallSkillRequest,
  PostApiV1BetaSkillsData,
} from '@common/api/generated/types.gen'
import { toast } from 'sonner'
import { trackEvent } from '@/common/lib/analytics'

export class InstallSkillError extends Error {
  readonly status?: number
  constructor(message: string, status?: number) {
    super(message)
    this.name = 'InstallSkillError'
    this.status = status
  }
}

export function extractInstallErrorMessage(error: unknown): string {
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
  return 'Failed to install skill'
}

export function useMutationInstallSkill() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (variables: Options<PostApiV1BetaSkillsData>) => {
      const result = await postApiV1BetaSkills({
        ...variables,
        throwOnError: false,
      })
      if (result.error !== undefined) {
        throw new InstallSkillError(
          extractInstallErrorMessage(result.error),
          result.response?.status
        )
      }
      return result.data
    },
    onSuccess: (data, variables) => {
      const body = variables.body as PkgApiV1InstallSkillRequest
      const skillName =
        data?.skill?.metadata?.name ?? data?.skill?.reference ?? 'Skill'
      toast.success(`${skillName} installed successfully`)
      trackEvent('Skills: install succeeded', {
        skill_name: skillName,
        scope: body.scope ?? 'unknown',
        has_version: body.version ? 'true' : 'false',
        clients_count: body.clients?.length ?? 0,
      })
      queryClient.invalidateQueries({
        queryKey: getApiV1BetaSkillsQueryKey(),
      })
    },
    onError: (_error, variables) => {
      const body = variables.body as PkgApiV1InstallSkillRequest
      trackEvent('Skills: install failed', {
        skill_name: body.name ?? 'unknown',
        scope: body.scope ?? 'unknown',
      })
    },
  })
}
