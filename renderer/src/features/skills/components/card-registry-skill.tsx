import { useState } from 'react'
import { Github, PlusIcon } from 'lucide-react'
import { Button } from '@/common/components/ui/button'
import { useNavigate } from '@tanstack/react-router'
import type { RegistrySkill } from '@common/api/generated/types.gen'
import { DialogInstallSkill } from './dialog-install-skill'
import { CardSkillBase } from './card-skill-base'
import { getSkillInstallDefaults } from '../lib/skill-reference'
import { getDisplayRepoLabel } from '../lib/get-display-repo-label'
import { trackEvent } from '@/common/lib/analytics'

export function CardRegistrySkill({ skill }: { skill: RegistrySkill }) {
  const [installOpen, setInstallOpen] = useState(false)
  const navigate = useNavigate()

  const name = skill.name ?? 'Unknown skill'
  const namespace = skill.namespace
  const description = skill.description
  const repoLabel = getDisplayRepoLabel(skill.repository?.url)
  const installDefaults = getSkillInstallDefaults(skill)

  const canNavigate = !!(namespace && skill.name)

  function handleCardClick() {
    if (!canNavigate) return
    trackEvent('Skills: registry card opened', {
      source: 'registry_card',
      name,
      namespace: namespace ?? '',
    })
    void navigate({
      to: '/skills/$namespace/$skillName',
      params: { namespace: namespace!, skillName: skill.name! },
    })
  }

  return (
    <>
      <CardSkillBase
        title={name}
        subtitle={repoLabel ?? undefined}
        description={description}
        onClick={canNavigate ? handleCardClick : undefined}
        footer={
          <>
            {skill.repository?.url ? (
              <Button
                variant="ghost"
                asChild
                onClick={(e) => {
                  e.stopPropagation()
                  trackEvent('Skills: registry card github clicked', {
                    source: 'registry_card',
                    name,
                    namespace: namespace ?? '',
                  })
                }}
                className="relative z-10"
              >
                <a
                  href={skill.repository.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Open repository on GitHub"
                >
                  <Github className="text-muted-foreground size-4" />
                </a>
              </Button>
            ) : null}
            <Button
              variant="secondary"
              className="relative z-10 rounded-full"
              onClick={(e) => {
                e.stopPropagation()
                trackEvent('Skills: install dialog opened', {
                  source: 'registry_card',
                  name,
                  namespace: namespace ?? '',
                })
                setInstallOpen(true)
              }}
            >
              <PlusIcon className="size-4" />
              Install
            </Button>
          </>
        }
      />

      {installOpen ? (
        <DialogInstallSkill
          open={installOpen}
          onOpenChange={setInstallOpen}
          defaultReference={installDefaults.reference}
          defaultVersion={installDefaults.version}
        />
      ) : null}
    </>
  )
}
