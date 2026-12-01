import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { useQuery } from '@tanstack/react-query'
import z from 'zod/v4'
import { zodV4Resolver } from '@/common/lib/zod-v4-resolver'
import { getApiV1BetaSkillsBuildsOptions } from '@common/api/generated/@tanstack/react-query.gen'
import { Button } from '@/common/components/ui/button'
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
  Alert,
  AlertDescription,
  AlertTitle,
} from '@/common/components/ui/alert'
import { FolderOpenIcon, TriangleAlertIcon } from 'lucide-react'
import { toast } from 'sonner'
import { useMutationBuildSkill } from '../hooks/use-mutation-build-skill'
import { DialogInstallSkill } from './dialog-install-skill'
import { parseSkillReference } from '../lib/skill-reference'
import { trackEvent } from '@/common/lib/analytics'

const formSchema = z.object({
  path: z
    .string()
    .min(1, 'Path is required')
    .refine(
      async (value) => {
        if (!value) return true
        return window.electronAPI.isDirectory(value)
      },
      { message: 'Path is not a valid folder' }
    ),
  tag: z.string().optional(),
})

type FormSchema = z.infer<typeof formSchema>

interface DialogBuildSkillProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function DialogBuildSkill({
  open,
  onOpenChange,
}: DialogBuildSkillProps) {
  const { mutateAsync: buildSkill, isPending } = useMutationBuildSkill()
  const [installOpen, setInstallOpen] = useState(false)
  const [builtInstallDefaults, setBuiltInstallDefaults] = useState<{
    reference: string
    version?: string
  } | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const {
    data: buildsData,
    isPending: isLoadingBuilds,
    isError: isBuildsError,
    isFetching: isFetchingBuilds,
    refetch: refetchBuilds,
  } = useQuery({
    ...getApiV1BetaSkillsBuildsOptions(),
    enabled: open,
  })

  const form = useForm<FormSchema>({
    resolver: zodV4Resolver(formSchema),
    mode: 'onBlur',
    reValidateMode: 'onBlur',
    defaultValues: {
      path: '',
      tag: '',
    },
  })

  const tagValue = useWatch({ control: form.control, name: 'tag' })
  const trimmedTagValue = tagValue?.trim() ?? ''
  const hasTag = trimmedTagValue.length > 0
  const isCheckingTag =
    hasTag && !buildsData && (isLoadingBuilds || isFetchingBuilds)
  const isTagCheckFailed =
    hasTag && !buildsData && isBuildsError && !isFetchingBuilds
  const collidingBuild = hasTag
    ? buildsData?.builds?.find((b) => b.tag === trimmedTagValue)
    : undefined

  function handleClose() {
    trackEvent('Skills: build dialog cancelled')
    form.reset()
    setSubmitError(null)
    onOpenChange(false)
  }

  async function handleBrowse() {
    const selected = await window.electronAPI.selectFolder()
    if (selected) {
      trackEvent('Skills: build path selected')
      form.setValue('path', selected, { shouldValidate: true })
    }
  }

  async function onSubmit(values: FormSchema) {
    const trimmedTag = values.tag?.trim() || undefined
    if (trimmedTag && !buildsData && (isLoadingBuilds || isFetchingBuilds)) {
      return
    }
    setSubmitError(null)
    trackEvent('Skills: build dialog submitted', {
      has_tag: trimmedTag ? 'true' : 'false',
    })
    try {
      const result = await buildSkill({
        body: {
          path: values.path,
          tag: trimmedTag,
        },
      })

      const reference = result?.reference
      form.reset()
      setSubmitError(null)
      onOpenChange(false)

      if (reference) {
        const parsed = parseSkillReference(reference)
        // The build form's Tag field accepts arbitrary strings, so the
        // user might have typed either a clean version (`v3.4.5`) or a
        // full OCI reference (`ghcr.io/org/skill:v3.4.5`). Extract just
        // the version portion before falling back to it; only use the
        // raw value when it is a plain version-only string (no `/`) and
        // differs from the bare reference itself.
        const userTagParsed = trimmedTag
          ? parseSkillReference(trimmedTag)
          : undefined
        const userVersion =
          userTagParsed?.version ??
          (trimmedTag &&
          !trimmedTag.includes('/') &&
          trimmedTag !== parsed.reference
            ? trimmedTag
            : undefined)
        setBuiltInstallDefaults({
          reference: parsed.reference,
          version: parsed.version ?? userVersion ?? undefined,
        })
        toast.success(`Skill built: ${reference}`, {
          duration: 10_000,
          closeButton: true,
          action: {
            label: 'Install now',
            onClick: () => {
              trackEvent('Skills: build install-now clicked')
              setInstallOpen(true)
            },
          },
        })
      } else {
        toast.success('Skill built successfully')
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : typeof err === 'object' && err !== null && 'error' in err
            ? String((err as { error: unknown }).error)
            : typeof err === 'string'
              ? err
              : 'Failed to build skill'
      setSubmitError(message)
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={handleClose}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Build skill</DialogTitle>
            <DialogDescription>
              Build a skill from a local directory on your computer.
            </DialogDescription>
          </DialogHeader>
          {submitError && (
            <Alert variant="destructive">
              <TriangleAlertIcon className="size-4" />
              <AlertDescription>{submitError}</AlertDescription>
            </Alert>
          )}
          {collidingBuild && (
            <Alert variant="destructive">
              <TriangleAlertIcon className="size-4" />
              <AlertTitle>Tag already in use</AlertTitle>
              <AlertDescription>
                <p>
                  A local build with tag{' '}
                  <span className="font-mono font-medium">
                    {trimmedTagValue}
                  </span>{' '}
                  already exists
                  {collidingBuild.name ? (
                    <>
                      {' '}
                      for skill{' '}
                      <span className="font-medium">{collidingBuild.name}</span>
                    </>
                  ) : null}
                  . Building will replace it; if this is the same skill
                  you&apos;re rebuilding, that&apos;s expected.
                </p>
              </AlertDescription>
            </Alert>
          )}
          {isTagCheckFailed && (
            <Alert variant="destructive">
              <TriangleAlertIcon className="size-4" />
              <AlertTitle>Could not verify tag</AlertTitle>
              <AlertDescription className="gap-2">
                <p>
                  Could not check existing local builds for tag collisions.
                  Building with this tag may overwrite an existing build.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void refetchBuilds()}
                >
                  Retry
                </Button>
              </AlertDescription>
            </Alert>
          )}
          <Form {...form}>
            <form
              onSubmit={form.handleSubmit(onSubmit)}
              className="space-y-4 py-2"
            >
              <FormField
                control={form.control}
                name="path"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Path</FormLabel>
                    <div className="flex gap-2">
                      <FormControl>
                        <Input
                          {...field}
                          placeholder="Paste or type a folder path..."
                          autoComplete="off"
                          spellCheck={false}
                        />
                      </FormControl>
                      <Button
                        type="button"
                        variant="secondary"
                        size="icon"
                        onClick={handleBrowse}
                        aria-label="Browse for folder"
                      >
                        <FolderOpenIcon className="size-4" />
                      </Button>
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="tag"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Tag{' '}
                      <span className="text-muted-foreground font-normal">
                        (optional)
                      </span>
                    </FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        placeholder="e.g. ghcr.io/my-org/skills/my-skill:v1.0.0"
                        autoComplete="off"
                        spellCheck={false}
                      />
                    </FormControl>
                    <FormDescription>
                      Leave blank to use the skill name. To set a version,
                      include a registry host, e.g.{' '}
                      <span className="font-mono">
                        ghcr.io/my-org/skills/my-skill:v1.0.0
                      </span>{' '}
                      or{' '}
                      <span className="font-mono">
                        localhost/my-skill:v1.0.0
                      </span>
                      . <span className="font-mono">my-skill:v1.0.0</span> is
                      not supported yet.
                    </FormDescription>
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
                  variant={
                    collidingBuild || isTagCheckFailed
                      ? 'destructive'
                      : 'action'
                  }
                  className={
                    collidingBuild || isTagCheckFailed
                      ? 'rounded-full'
                      : undefined
                  }
                  disabled={isPending || isCheckingTag}
                >
                  {isPending
                    ? 'Building...'
                    : isCheckingTag
                      ? 'Checking tag...'
                      : collidingBuild
                        ? 'Overwrite and build'
                        : isTagCheckFailed
                          ? 'Build anyway'
                          : 'Build'}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <DialogInstallSkill
        key={`${builtInstallDefaults?.reference ?? ''}-${builtInstallDefaults?.version ?? ''}`}
        open={installOpen}
        onOpenChange={setInstallOpen}
        defaultReference={builtInstallDefaults?.reference}
        defaultVersion={builtInstallDefaults?.version ?? ''}
      />
    </>
  )
}
