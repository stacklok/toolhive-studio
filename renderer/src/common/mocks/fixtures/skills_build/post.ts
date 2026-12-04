import type {
  PostApiV1BetaSkillsBuildResponse,
  PostApiV1BetaSkillsBuildData,
} from '@common/api/generated/types.gen'
import { AutoAPIMock } from '@mocks'
import { HttpResponse } from 'msw'

export const mockedPostApiV1BetaSkillsBuild = AutoAPIMock<
  PostApiV1BetaSkillsBuildResponse,
  PostApiV1BetaSkillsBuildData
>({
  reference: 'ghcr.io/org/skill-one:v1',
})
  .scenario('server-error', (mock) =>
    mock.overrideHandler(() =>
      HttpResponse.json({ error: 'Failed to build' }, { status: 500 })
    )
  )
  .scenario('user-error', (mock) =>
    mock.overrideHandler(() =>
      HttpResponse.json({ error: 'SKILL.md missing' }, { status: 400 })
    )
  )
  .scenario('conflict', (mock) =>
    mock.overrideHandler(() =>
      HttpResponse.json(
        {
          error:
            'tag "skill-a:v0.1.0" already points to a build of skill "skill-a" (building "skill-b"); pass --force to overwrite',
        },
        { status: 409 }
      )
    )
  )
