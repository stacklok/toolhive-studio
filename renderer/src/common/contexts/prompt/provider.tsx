import { useRef, useState, type ReactNode } from 'react'
import { PromptContext, type ReactHookFormPromptConfig } from '.'
import { FormDialog } from './form-prompt-dialog'

export function PromptProvider({ children }: { children: ReactNode }) {
  const promptIdRef = useRef(0)
  const [activePrompt, setActivePrompt] = useState<{
    id: number
    config: ReactHookFormPromptConfig<Record<string, unknown>>
    resolve: (value: unknown) => void
  } | null>(null)

  const [isOpen, setIsOpen] = useState(false)

  const promptForm = <TValues extends Record<string, unknown>>(
    config: ReactHookFormPromptConfig<TValues>
  ) => {
    return new Promise<TValues | null>((resolve) => {
      promptIdRef.current += 1
      setActivePrompt({
        id: promptIdRef.current,
        config: config as ReactHookFormPromptConfig<Record<string, unknown>>,
        resolve: (value: unknown) => {
          resolve(value as TValues)
        },
      })
      setIsOpen(true)
    })
  }

  const handleSubmit = (data: unknown) => {
    if (!activePrompt) return
    activePrompt.resolve(data)
    closeDialog()
  }

  const handleCancel = () => {
    if (activePrompt) {
      activePrompt.resolve(null)
    }
    closeDialog()
  }

  const closeDialog = () => {
    setIsOpen(false)
    setActivePrompt(null)
  }

  const handleOpenChange = (open: boolean) => {
    if (!open) {
      handleCancel()
    }
  }

  return (
    <PromptContext.Provider value={{ promptForm }}>
      {children}

      {activePrompt && (
        <FormDialog
          key={activePrompt.id}
          isOpen={isOpen}
          config={activePrompt.config}
          onSubmit={handleSubmit as (v: Record<string, unknown>) => void}
          onCancel={handleCancel}
          onOpenChange={handleOpenChange}
        />
      )}
    </PromptContext.Provider>
  )
}
