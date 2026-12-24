import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { usePrompt } from '@/common/hooks/use-prompt'
import type { UseFormReturn } from 'react-hook-form'
import { Label } from '@/common/components/ui/label'
import { Button } from '@/common/components/ui/button'
import { Switch } from '@/common/components/ui/switch'
import { Code } from 'lucide-react'
import { z } from 'zod/v4'
import { zodV4Resolver } from '@/common/lib/zod-v4-resolver'
import { useManageClients } from '../hooks/use-manage-clients'
import { useToastMutation } from '@/common/hooks/use-toast-mutation'
import { trackEvent } from '@/common/lib/analytics'
import { cn } from '@/common/lib/utils'

interface ManageClientsButtonProps {
  groupName: string
  variant?:
    'default' | 'outline' | 'secondary' | 'ghost' | 'link' | 'destructive'
  className?: string
}

export function ManageClientsButton({
  groupName,
  variant = 'outline',
  className,
}: ManageClientsButtonProps) {
  const promptForm = usePrompt()
  const [loadingRequest, setLoadingRequest] = useState<{
    groupName: string
    requestId: number
  } | null>(null)
  const [prevGroupName, setPrevGroupName] = useState(groupName)

  if (prevGroupName !== groupName) {
    setPrevGroupName(groupName)
    if (loadingRequest !== null) {
      setLoadingRequest(null)
    }
  }

  const isLoadingSnapshot =
    loadingRequest !== null && loadingRequest.groupName === groupName
  const requestIdRef = useRef(0)
  const activeGroupRef = useRef<string | null>(groupName)

  useEffect(() => {
    activeGroupRef.current = groupName
    requestIdRef.current += 1
    return () => {
      activeGroupRef.current = null
      requestIdRef.current += 1
    }
  }, [groupName])

  const { loadClientsSnapshot, reconcileGroupClients, getClientFieldName } =
    useManageClients(groupName, { enabled: false })

  const { mutateAsync: saveClients } = useToastMutation({
    mutationFn: ({
      desiredValues,
      snapshot,
    }: {
      desiredValues: Record<string, boolean>
      snapshot: Awaited<ReturnType<typeof loadClientsSnapshot>>
    }) => reconcileGroupClients(desiredValues, snapshot),
    loadingMsg: 'Saving client settings...',
    successMsg: 'Client settings saved',
    errorMsg: 'Failed to save client settings',
  })

  const handleManageClients = async () => {
    const requestId = ++requestIdRef.current
    setLoadingRequest({ groupName, requestId })

    let snapshot: Awaited<ReturnType<typeof loadClientsSnapshot>>
    try {
      snapshot = await loadClientsSnapshot()
    } catch {
      if (requestIdRef.current === requestId) {
        toast.error('Failed to load clients')
      }
      return
    } finally {
      setLoadingRequest((current) =>
        current?.requestId === requestId ? null : current
      )
    }

    if (
      requestIdRef.current !== requestId ||
      activeGroupRef.current !== snapshot.groupName
    ) {
      return
    }

    const { installedClients, defaultValues } = snapshot

    const registeredClientsCount =
      Object.values(defaultValues).filter(Boolean).length

    trackEvent('Manage clients opened', {
      is_default_group: String(snapshot.groupName === 'default'),
      installed_clients_count: installedClients.length,
      registered_clients_count: registeredClientsCount,
    })

    const formSchema = z.object(
      installedClients.reduce(
        (acc, client) => {
          const fieldName = getClientFieldName(client.client_type!)
          acc[fieldName] = z.boolean()
          return acc
        },
        {} as Record<string, z.ZodBoolean>
      )
    )

    const result = await promptForm({
      title: 'Manage Clients',
      defaultValues,
      resolver: zodV4Resolver(formSchema),
      fields: (form: UseFormReturn<Record<string, boolean>>) => (
        <div className="rounded-xl border">
          {installedClients.map((client) => {
            const fieldName = getClientFieldName(client.client_type!)
            const displayName = client.client_type!

            return (
              <div
                key={client.client_type}
                className="flex items-start gap-2 border-b p-4 align-middle last:border-b-0"
              >
                <Switch
                  id={fieldName}
                  checked={form.watch(fieldName) as boolean}
                  onCheckedChange={(checked) => {
                    form.setValue(fieldName, checked)
                    form.trigger(fieldName)
                  }}
                />

                <Label htmlFor={fieldName} className="text-sm font-medium">
                  {displayName}
                </Label>
              </div>
            )
          })}
        </div>
      ),
      buttons: {
        confirm: 'Save',
        cancel: 'Cancel',
      },
    })

    if (result) {
      await saveClients({ desiredValues: result, snapshot })
    }
  }

  return (
    <Button
      variant={variant}
      onClick={handleManageClients}
      disabled={isLoadingSnapshot}
      className={cn('rounded-full', className)}
    >
      <Code className="mr-2 size-4" />
      Manage Clients
    </Button>
  )
}
