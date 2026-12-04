import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import z from 'zod/v4'
import { zodV4Resolver } from '@/common/lib/zod-v4-resolver'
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
import {
  BuildSkillError,
  useMutationBuildSkill,
} from '../hooks/use-mutation-build-skill'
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

type ForceOverwriteTarget = {
  path: string
  tag: string
  message: string
}

function matchesForceOverwriteTarget(
  target: ForceOverwriteTarget | null,
  values: { path: string; tag: string }
): boolean {
  if (!target) return false
  return target.path === values.path && target.tag === values.tag
}

function formatBuildConflictMessage(rawMessage: string): string {
  const cleaned = rawMessage
    .replace(/;\s*pass\s+--force\s+to\s+overwrite\.?$/i, '')
    .trim()
  if (!cleaned) {
    return 'A local build with this tag already exists for another skill. Building will replace it.'
  }
  const capitalized = cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
  const withPeriod = capitalized.endsWith('.') ? capitalized : `${capitalized}.`
  return `${withPeriod} Building will replace it.`
}

function getBuildErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Failed to build skill'
}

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
  const [forceOverwriteTarget, setForceOverwriteTarget] =
    useState<ForceOverwriteTarget | null>(null)

  const form = useForm<FormSchema>({
    resolver: zodV4Resolver(formSchema),
    mode: 'onBlur',
    reValidateMode: 'onBlur',
    defaultValues: {
      path: '',
      tag: '',
    },
  })

  const pathValue = useWatch({ control: form.control, name: 'path' })
  const tagValue = useWatch({ control: form.control, name: 'tag' })
  const trimmedTagValue = tagValue?.trim() ?? ''
  const needsForceOverwrite = matchesForceOverwriteTarget(
    forceOverwriteTarget,
    { path: pathValue, tag: trimmedTagValue }
  )

  function handleClose() {
    trackEvent('Skills: build dialog cancelled')
    form.reset()
    setSubmitError(null)
    setForceOverwriteTarget(null)
    onOpenChange(false)
  }

  async function handleBrowse() {
    const selected = await window.electronAPI.selectFolder()
    if (selected) {
      trackEvent('Skills: build path selected')
      setForceOverwriteTarget(null)
      form.setValue('path', selected, { shouldValidate: true })
    }
  }

  async function onSubmit(values: FormSchema) {
    const trimmedTag = values.tag?.trim() || undefined
    const force = matchesForceOverwriteTarget(forceOverwriteTarget, {
      path: values.path,
      tag: trimmedTag ?? '',
    })
    setSubmitError(null)
    trackEvent('Skills: build dialog submitted', {
      has_tag: trimmedTag ? 'true' : 'false',
      ...(force ? { force: 'true' } : {}),
    })
    try {
      const result = await buildSkill({
        body: {
          path: values.path,
          ...(trimmedTag ? { tag: trimmedTag } : {}),
          ...(force ? { force: true } : {}),
        },
      })

      const reference = result?.reference
      form.reset()
      setSubmitError(null)
      setForceOverwriteTarget(null)
      onOpenChange(false)

      if (reference) {
        const parsed = parseSkillReference(reference)
        // Extract a fallback version from the user-supplied tag only when
        // the returned reference has no version suffix of its own.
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
      if (err instanceof BuildSkillError && err.status === 409) {
        setForceOverwriteTarget({
          path: values.path,
          tag: trimmedTag ?? '',
          message: formatBuildConflictMessage(err.message),
        })
        return
      }
      setForceOverwriteTarget(null)
      setSubmitError(getBuildErrorMessage(err))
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
          {needsForceOverwrite && forceOverwriteTarget ? (
            <Alert variant="destructive">
              <TriangleAlertIcon className="size-4" />
              <AlertTitle>Tag already in use</AlertTitle>
              <AlertDescription>
                {forceOverwriteTarget.message}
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
                name="path"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Path</FormLabel>
                    <div className="flex gap-2">
                      <FormControl>
                        <Input
                          {...field}
                          onChange={(e) => {
                            setForceOverwriteTarget(null)
                            field.onChange(e)
                          }}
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
                        onChange={(e) => {
                          setForceOverwriteTarget(null)
                          field.onChange(e)
                        }}
                        placeholder="e.g. v1.0.0 or my-skill:v1.0.0"
                        autoComplete="off"
                        spellCheck={false}
                      />
                    </FormControl>
                    <FormDescription>
                      Leave blank for{' '}
                      <span className="font-mono">
                        &lt;skill-name&gt;:latest
                      </span>
                      . Bare tags like <span className="font-mono">v1.0.0</span>{' '}
                      are scoped to{' '}
                      <span className="font-mono">
                        &lt;skill-name&gt;:v1.0.0
                      </span>
                      . Also accepts{' '}
                      <span className="font-mono">my-skill:v1.0.0</span>,{' '}
                      <span className="font-mono">org/my-skill:v1.0.0</span>, or
                      a registry reference like{' '}
                      <span className="font-mono">
                        ghcr.io/my-org/skills/my-skill:v1.0.0
                      </span>{' '}
                      for pushing.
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
                  variant={needsForceOverwrite ? 'destructive' : 'action'}
                  className={needsForceOverwrite ? 'rounded-full' : undefined}
                  disabled={isPending}
                >
                  {isPending
                    ? 'Building...'
                    : needsForceOverwrite
                      ? 'Overwrite and build'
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
