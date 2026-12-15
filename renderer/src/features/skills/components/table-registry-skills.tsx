import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Github, PlusIcon } from 'lucide-react'
import type { RegistrySkill } from '@common/api/generated/types.gen'
import { Button } from '@/common/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/common/components/ui/table'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/common/components/ui/tooltip'
import { EmptyState } from '@/common/components/empty-state'
import { IllustrationNoSearchResults } from '@/common/components/illustrations/illustration-no-search-results'
import { DialogInstallSkill } from './dialog-install-skill'
import { getSkillInstallDefaults } from '../lib/skill-reference'
import { getDisplayRepoLabel } from '../lib/get-display-repo-label'
import { trackEvent } from '@/common/lib/analytics'

function activateOnKey(e: React.KeyboardEvent, onActivate: () => void) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    onActivate()
  }
}

function RegistrySkillRow({ skill }: { skill: RegistrySkill }) {
  const navigate = useNavigate()
  const [installOpen, setInstallOpen] = useState(false)

  const title = skill.name ?? 'Unknown skill'
  const namespace = skill.namespace
  const canNavigate = !!(namespace && skill.name)
  const installDefaults = getSkillInstallDefaults(skill)
  const repositoryUrl = skill.repository?.url
  const displayRepoLabel = repositoryUrl
    ? (getDisplayRepoLabel(repositoryUrl) ?? repositoryUrl)
    : null

  function goToDetail() {
    if (!canNavigate) return
    trackEvent('Skills: registry card opened', {
      name: title,
      namespace: namespace ?? '',
      source: 'registry_table',
    })
    void navigate({
      to: '/skills/$namespace/$skillName',
      params: { namespace: namespace!, skillName: skill.name! },
    })
  }

  return (
    <>
      <TableRow
        role={canNavigate ? 'button' : undefined}
        tabIndex={canNavigate ? 0 : undefined}
        aria-label={canNavigate ? title : undefined}
        onClick={canNavigate ? goToDetail : undefined}
        onKeyDown={
          canNavigate ? (e) => activateOnKey(e, goToDetail) : undefined
        }
        className={canNavigate ? 'cursor-pointer' : undefined}
      >
        <TableCell className="py-3 font-medium">
          <Tooltip onlyWhenTruncated>
            <TooltipTrigger asChild>
              <span className="block max-w-[280px] truncate">{title}</span>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs">{title}</TooltipContent>
          </Tooltip>
        </TableCell>

        <TableCell
          className="text-muted-foreground hidden w-full max-w-0 py-3
            md:table-cell"
        >
          {skill.description ? (
            <Tooltip onlyWhenTruncated>
              <TooltipTrigger asChild>
                <span className="block truncate text-sm">
                  {skill.description}
                </span>
              </TooltipTrigger>
              <TooltipContent className="max-w-sm">
                {skill.description}
              </TooltipContent>
            </Tooltip>
          ) : (
            <span className="text-muted-foreground/60 text-sm">—</span>
          )}
        </TableCell>

        <TableCell className="text-muted-foreground py-3">
          {repositoryUrl && displayRepoLabel ? (
            <a
              href={repositoryUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.stopPropagation()
                trackEvent('Skills: registry card github clicked', {
                  name: title,
                  namespace: namespace ?? '',
                  source: 'registry_table',
                })
              }}
              className="text-muted-foreground hover:bg-accent inline-flex
                items-center gap-2 rounded-md px-2 py-1 text-sm"
            >
              <Github aria-hidden className="size-4 shrink-0" />
              <Tooltip onlyWhenTruncated>
                <TooltipTrigger asChild>
                  <span className="block max-w-[200px] truncate">
                    {displayRepoLabel}
                  </span>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                  {displayRepoLabel}
                </TooltipContent>
              </Tooltip>
            </a>
          ) : (
            <span className="text-muted-foreground/60 text-sm">—</span>
          )}
        </TableCell>

        <TableCell className="py-3 pr-3 text-right">
          <Button
            variant="secondary"
            size="sm"
            className="rounded-full"
            onClick={(e) => {
              e.stopPropagation()
              trackEvent('Skills: install dialog opened', {
                source: 'registry_table',
                name: title,
                namespace: namespace ?? '',
              })
              setInstallOpen(true)
            }}
            aria-label={`Install ${title}`}
          >
            <PlusIcon className="size-4" />
            Install
          </Button>
        </TableCell>
      </TableRow>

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

export function TableRegistrySkills({ skills }: { skills: RegistrySkill[] }) {
  if (skills.length === 0) {
    return (
      <EmptyState
        illustration={IllustrationNoSearchResults}
        title="No skills found"
        body="Try adjusting your search to find what you're looking for."
      />
    )
  }

  return (
    <Table containerClassName="rounded-lg border">
      <TableHeader>
        <TableRow className="bg-muted/40 hover:bg-muted/40">
          <TableHead className="text-muted-foreground font-medium">
            Skill
          </TableHead>
          <TableHead
            className="text-muted-foreground hidden w-full max-w-0 font-medium
              md:table-cell"
          >
            About
          </TableHead>
          <TableHead className="text-muted-foreground w-[240px] font-medium">
            Original Repo
          </TableHead>
          <TableHead className="w-[120px] pr-3" aria-label="Actions" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {skills.map((skill, index) => (
          <RegistrySkillRow
            key={
              skill.namespace && skill.name
                ? `${skill.namespace}/${skill.name}`
                : `skill-${index}`
            }
            skill={skill}
          />
        ))}
      </TableBody>
    </Table>
  )
}
