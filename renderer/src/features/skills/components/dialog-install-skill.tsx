import { useState } from 'react'
import { useForm, useFormState, useWatch } from 'react-hook-form'
import z from 'zod/v4'
import { zodV4Resolver } from '@/common/lib/zod-v4-resolver'
import { useQuery } from '@tanstack/react-query'
import { getApiV1BetaDiscoveryClientsOptions } from '@common/api/generated/@tanstack/react-query.gen'
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from '@/common/components/ui/alert'
import { Button } from '@/common/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/common/components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/common/components/ui/dialog'
import { Input } from '@/common/components/ui/input'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/common/components/ui/form'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/common/components/ui/select'
import { TooltipInfoIcon } from '@/common/components/ui/tooltip-info-icon'
import { ChevronDown, FolderOpenIcon, TriangleAlertIcon } from 'lucide-react'
import {
  InstallSkillError,
  useMutationInstallSkill,
} from '../hooks/use-mutation-install-skill'
import { parseSkillReference } from '../lib/skill-reference'
import { trackEvent } from '@/common/lib/analytics'
import { THV_DISPLAY_NAME } from '@common/app-info'

const formSchema = z
  .object({
    name: z.string().min(1, 'Name or reference is required'),
    scope: z.enum(['user', 'project']),
    project_root: z.string().optional(),
    clients: z.array(z.string()).optional(),
    version: z.string().optional(),
  })
  .check((ctx) => {
    if (ctx.value.scope === 'project' && !ctx.value.project_root?.trim()) {
      ctx.issues.push({
        code: 'custom',
        path: ['project_root'],
        message: 'Project root is required for project scope',
        input: ctx.value,
      })
    }
  })

type FormSchema = z.infer<typeof formSchema>

type ForceOverwriteConflict =
  { kind: 'unmanaged' } | { kind: 'source-conflict'; existingSource?: string }

type ForceOverwriteTarget = {
  name: string
  scope: FormSchema['scope']
  project_root: string
  version: string
  clients: string[]
  conflict: ForceOverwriteConflict
}

const UNMANAGED_SKILL_CONFLICT_MESSAGE = `A skill with this name already exists on your computer and is not managed by ${THV_DISPLAY_NAME}. Installing will replace the existing files. This cannot be undone.`

function getSourceConflictMessage(existingSource?: string): string {
  if (existingSource) {
    return `This skill is already installed from "${existingSource}". Installing will replace the existing files and switch its source. This cannot be undone.`
  }
  return 'This skill is already installed from a different source. Installing will replace the existing files and switch its source. This cannot be undone.'
}

function isDependencyInstallError(message: string): boolean {
  return (
    /\binstalling dependency\b/i.test(message) ||
    /\bdependency\s+"[^"]+"\s+of\b/i.test(message)
  )
}

function getForceOverwriteConflict(
  err: unknown,
  message: string
): ForceOverwriteConflict | null {
  if (!(err instanceof InstallSkillError) || err.status !== 409) {
    return null
  }
  if (isDependencyInstallError(message)) {
    return null
  }
  if (/exists but is not managed[\s\S]*use force/i.test(message)) {
    return { kind: 'unmanaged' }
  }
  if (
    /is already installed from [\s\S]+;\s*use force to replace/i.test(message)
  ) {
    const quotedMatch = message.match(
      /is already installed from "([^"\\]+)";\s*use force to replace/i
    )
    return {
      kind: 'source-conflict',
      existingSource: quotedMatch?.[1]?.trim(),
    }
  }
  return null
}

function normalizeClients(clients: string[] | undefined): string[] {
  return [...(clients ?? [])].sort()
}

function matchesForceOverwriteTarget(
  target: ForceOverwriteTarget | null,
  values: Pick<
    FormSchema,
    'name' | 'scope' | 'project_root' | 'version' | 'clients'
  >
): boolean {
  if (!target) return false
  const normalizedClients = normalizeClients(values.clients)
  return (
    target.name === values.name &&
    target.scope === values.scope &&
    target.project_root === (values.project_root ?? '') &&
    target.version === (values.version ?? '') &&
    target.clients.length === normalizedClients.length &&
    target.clients.every((client, idx) => client === normalizedClients[idx])
  )
}

function getInstallErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message
  }
  if (typeof err === 'object' && err !== null && 'error' in err) {
    return String((err as { error: unknown }).error)
  }
  if (typeof err === 'string') {
    return err
  }
  return 'Failed to install skill'
}

interface DialogInstallSkillProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultReference?: string
  defaultVersion?: string
}

export function DialogInstallSkill({
  open,
  onOpenChange,
  defaultReference,
  defaultVersion,
}: DialogInstallSkillProps) {
  const { mutateAsync: installSkill, isPending } = useMutationInstallSkill()
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [forceOverwriteTarget, setForceOverwriteTarget] =
    useState<ForceOverwriteTarget | null>(null)

  const { data: clientsData, isLoading: isLoadingClients } = useQuery({
    ...getApiV1BetaDiscoveryClientsOptions(),
    enabled: open,
  })
  const installedClients = (
    clientsData?.clients?.filter(
      (c) => c.installed && c.client_type && c.supports_skills
    ) ?? []
  ).sort((a, b) => a.client_type!.localeCompare(b.client_type!))

  const form = useForm<FormSchema>({
    resolver: zodV4Resolver(formSchema),
    // Use `values` so the form re-syncs when defaultReference/defaultVersion
    // change (e.g. a deep link arrives while the dialog is already mounted).
    // `keepDirtyValues` preserves any user edits across re-syncs — fields the
    // user has not touched (including `name` and `version` when prefilled
    // from a deep link) get the new values, while user-edited `scope`,
    // `project_root`, `clients`, etc. stay put.
    values: {
      name: defaultReference ?? '',
      scope: 'user',
      project_root: '',
      clients: [],
      version: defaultVersion ?? '',
    },
    resetOptions: { keepDirtyValues: true },
  })

  const name = useWatch({ control: form.control, name: 'name' })
  const scope = useWatch({ control: form.control, name: 'scope' })
  const projectRoot = useWatch({ control: form.control, name: 'project_root' })
  const version = useWatch({ control: form.control, name: 'version' })
  const clients = useWatch({ control: form.control, name: 'clients' })
  const needsForceOverwrite = matchesForceOverwriteTarget(
    forceOverwriteTarget,
    {
      name,
      scope,
      project_root: projectRoot,
      version,
      clients,
    }
  )
  // Subscribe to dirtyFields so the blur splitter below can reliably
  // tell prefilled defaults apart from values the user actually typed.
  // Reading `form.formState.dirtyFields.version` from inside a callback
  // is not enough because RHF tracks subscriptions at render-time.
  const { dirtyFields } = useFormState({ control: form.control })

  function handleClose() {
    trackEvent('Skills: install dialog cancelled')
    form.reset()
    setSubmitError(null)
    setForceOverwriteTarget(null)
    onOpenChange(false)
  }

  async function handleBrowseProjectRoot() {
    const selected = await window.electronAPI.selectFolder()
    if (selected) {
      trackEvent('Skills: install project root selected')
      form.setValue('project_root', selected, { shouldValidate: true })
    }
  }

  async function onSubmit(values: FormSchema) {
    const force = matchesForceOverwriteTarget(forceOverwriteTarget, values)
    setSubmitError(null)
    trackEvent('Skills: install dialog submitted', {
      scope: values.scope,
      has_version: values.version ? 'true' : 'false',
      clients_count: values.clients?.length ?? 0,
      force: force ? 'true' : 'false',
    })
    try {
      await installSkill({
        body: {
          name: values.name,
          scope: values.scope,
          project_root:
            values.scope === 'project' ? values.project_root : undefined,
          clients: values.clients?.length ? values.clients : undefined,
          version: values.version || undefined,
          ...(force ? { force: true } : {}),
        },
      })
      form.reset()
      setSubmitError(null)
      setForceOverwriteTarget(null)
      onOpenChange(false)
    } catch (err) {
      const message = getInstallErrorMessage(err)
      const conflict = getForceOverwriteConflict(err, message)
      if (conflict) {
        setForceOverwriteTarget({
          name: values.name,
          scope: values.scope,
          project_root: values.project_root ?? '',
          version: values.version ?? '',
          clients: normalizeClients(values.clients),
          conflict,
        })
        return
      }
      setForceOverwriteTarget(null)
      setSubmitError(message)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Install skill</DialogTitle>
          <DialogDescription>
            Install a skill by providing its name or OCI reference.
          </DialogDescription>
        </DialogHeader>
        {needsForceOverwrite && forceOverwriteTarget ? (
          <Alert variant="destructive">
            <TriangleAlertIcon className="size-4" />
            <AlertTitle>
              {forceOverwriteTarget.conflict.kind === 'source-conflict'
                ? 'Skill installed from a different source'
                : 'Skill already exists'}
            </AlertTitle>
            <AlertDescription>
              {forceOverwriteTarget.conflict.kind === 'source-conflict'
                ? getSourceConflictMessage(
                    forceOverwriteTarget.conflict.existingSource
                  )
                : UNMANAGED_SKILL_CONFLICT_MESSAGE}
            </AlertDescription>
          </Alert>
        ) : (
          submitError && (
            <Alert variant="destructive">
              <TriangleAlertIcon className="size-4" />
              <AlertDescription>{submitError}</AlertDescription>
            </Alert>
          )
        )}
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="space-y-4 py-2"
          >
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name or reference</FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      placeholder="e.g. your-org/your-skill"
                      autoFocus
                      onBlur={(e) => {
                        field.onBlur()
                        const value = e.target.value.trim()
                        if (!value) return
                        const parsed = parseSkillReference(value)
                        if (!parsed.version) return
                        form.setValue('name', parsed.reference, {
                          shouldValidate: true,
                          shouldDirty: true,
                        })
                        // Only preserve the version if the user has
                        // actively edited it; a value that came from
                        // `defaultVersion` is still considered pristine
                        // and should be replaced when the pasted ref
                        // disagrees with the prefill.
                        if (!dirtyFields.version) {
                          form.setValue('version', parsed.version, {
                            shouldDirty: true,
                          })
                        }
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="scope"
              render={({ field }) => (
                <FormItem>
                  <div className="flex items-center gap-1">
                    <FormLabel>Scope</FormLabel>
                    <TooltipInfoIcon className="max-w-72">
                      <span className="block">
                        <strong>User</strong>: installed globally in your home
                        directory and available across all projects.
                      </span>
                      <span className="mt-1 block">
                        <strong>Project</strong>: installed in the root of a
                        specific project folder and scoped to that project only.
                      </span>
                    </TooltipInfoIcon>
                  </div>
                  <Select
                    value={field.value}
                    onValueChange={(v) => {
                      trackEvent('Skills: install scope changed', { scope: v })
                      field.onChange(v)
                      if (v === 'user') {
                        form.setValue('project_root', '')
                      }
                    }}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="user">User</SelectItem>
                      <SelectItem value="project">Project</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            {scope === 'project' && (
              <FormField
                control={form.control}
                name="project_root"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Project root</FormLabel>
                    <div className="flex gap-2">
                      <FormControl>
                        <Input
                          {...field}
                          placeholder="Select project folder..."
                          readOnly
                          className="cursor-default"
                        />
                      </FormControl>
                      <Button
                        type="button"
                        variant="secondary"
                        size="icon"
                        onClick={handleBrowseProjectRoot}
                        aria-label="Browse for project folder"
                      >
                        <FolderOpenIcon className="size-4" />
                      </Button>
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            <FormField
              control={form.control}
              name="clients"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Clients{' '}
                    <span className="text-muted-foreground font-normal">
                      (optional)
                    </span>
                  </FormLabel>
                  {installedClients.length > 0 ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          className="w-full justify-between font-normal"
                          aria-label="Select clients"
                        >
                          <span className="truncate">
                            {field.value?.length
                              ? field.value.join(', ')
                              : 'All detected clients'}
                          </span>
                          <ChevronDown className="size-4 shrink-0 opacity-50" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        className="w-(--radix-dropdown-menu-trigger-width)"
                        align="start"
                      >
                        {installedClients.map((c) => {
                          const clientType = c.client_type!
                          return (
                            <DropdownMenuCheckboxItem
                              key={clientType}
                              checked={
                                field.value?.includes(clientType) ?? false
                              }
                              onCheckedChange={(isChecked) => {
                                const current = field.value ?? []
                                const next = isChecked
                                  ? [...current, clientType]
                                  : current.filter((v) => v !== clientType)
                                trackEvent('Skills: install clients changed', {
                                  clients_count: next.length,
                                })
                                field.onChange(next)
                              }}
                              onSelect={(e) => e.preventDefault()}
                            >
                              {clientType}
                            </DropdownMenuCheckboxItem>
                          )
                        })}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : !isLoadingClients ? (
                    <p className="text-muted-foreground text-sm">
                      No skill-supporting clients detected — will install for
                      all available clients
                    </p>
                  ) : null}
                  <FormDescription>
                    Leave empty to install for all detected clients
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="version"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Version{' '}
                    <span className="text-muted-foreground font-normal">
                      (optional, defaults to latest)
                    </span>
                  </FormLabel>
                  <FormControl>
                    <Input {...field} placeholder="e.g. v1.0.0" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                className="rounded-full"
                onClick={handleClose}
                disabled={isPending}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant={needsForceOverwrite ? 'destructive' : 'action'}
                className={needsForceOverwrite ? 'rounded-full' : undefined}
                disabled={isPending}
              >
                {isPending
                  ? 'Installing...'
                  : needsForceOverwrite
                    ? 'Overwrite and install'
                    : 'Install'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
