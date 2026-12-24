import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useState, useEffect } from 'react'
import { RefreshCw } from 'lucide-react'
import { Card, CardContent } from '@/common/components/ui/card'
import { trackEvent } from '@/common/lib/analytics'
import { CLI_VALIDATION_RESULT_KEY } from '@/routes/root/guards/validate-cli-alignment'
import { ExternalCliContent } from './external-cli-content'
import { SymlinkIssueContent } from './symlink-issue-content'
import type { ValidationResult } from '@common/types/cli'

export function CliIssuePage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [isLoading, setIsLoading] = useState(false)
  const [validationResult, setValidationResult] =
    useState<ValidationResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Load initial validation result
  useEffect(() => {
    window.electronAPI.cliAlignment
      .getValidationResult()
      .then((result) => {
        if (result?.status === 'valid') {
          queryClient.setQueryData(CLI_VALIDATION_RESULT_KEY, result)
          navigate({ to: '/' })
        } else {
          trackEvent('CLI Issue: page loaded', {
            'cli.status': result?.status ?? 'unknown',
          })
          setValidationResult(result)
        }
      })
      .catch((err) => {
        const errorMessage =
          err instanceof Error
            ? err.message
            : 'Failed to load validation result'
        trackEvent('CLI Issue: page load error', {
          'cli.error': errorMessage,
        })
        setError(errorMessage)
      })
  }, [navigate, queryClient])

  const handleCheckAgain = async () => {
    trackEvent('CLI Issue: check again clicked', {
      'cli.current_status': validationResult?.status,
    })
    setIsLoading(true)
    setError(null)
    try {
      const result = await window.electronAPI.cliAlignment.validate()
      trackEvent('CLI Issue: check again result', {
        'cli.new_status': result.status,
        'cli.success': result.status === 'valid',
      })
      if (result.status === 'valid') {
        queryClient.setQueryData(CLI_VALIDATION_RESULT_KEY, result)
        navigate({ to: '/' })
      } else {
        queryClient.removeQueries({
          queryKey: CLI_VALIDATION_RESULT_KEY,
          exact: true,
        })
        setValidationResult(result)
      }
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : 'Validation failed'
      trackEvent('CLI Issue: check again result', {
        'cli.success': false,
        'cli.error': errorMessage,
      })
      setError(errorMessage)
    } finally {
      setIsLoading(false)
    }
  }

  const handleRepair = async () => {
    const issueType =
      validationResult?.status === 'symlink-broken' ? 'broken' : 'tampered'
    trackEvent('CLI Issue: repair clicked', {
      'cli.issue_type': issueType,
    })
    setIsLoading(true)
    setError(null)
    try {
      const { repairResult, validationResult: newValidation } =
        await window.electronAPI.cliAlignment.repair()
      if (!repairResult.success) {
        trackEvent('CLI Issue: repair result', {
          'cli.success': false,
          'cli.error': repairResult.error ?? 'Repair failed',
        })
        setError(repairResult.error ?? 'Repair failed')
        return
      }
      trackEvent('CLI Issue: repair result', {
        'cli.success': true,
        'cli.new_status': newValidation?.status,
      })
      if (newValidation?.status === 'valid') {
        queryClient.setQueryData(CLI_VALIDATION_RESULT_KEY, newValidation)
        navigate({ to: '/' })
      } else {
        queryClient.removeQueries({
          queryKey: CLI_VALIDATION_RESULT_KEY,
          exact: true,
        })
        setValidationResult(newValidation)
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Repair failed'
      trackEvent('CLI Issue: repair result', {
        'cli.success': false,
        'cli.error': errorMessage,
      })
      setError(errorMessage)
    } finally {
      setIsLoading(false)
    }
  }

  if (!validationResult) {
    return (
      <div className="flex h-[calc(100vh-5rem)] items-center justify-center p-4">
        <Card className="w-full max-w-lg">
          <CardContent className="p-8 text-center">
            <RefreshCw
              className="text-muted-foreground mx-auto size-8 animate-spin"
            />
            <p className="text-muted-foreground mt-4">Checking CLI status...</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="flex h-[calc(100vh-5rem)] items-center justify-center p-4">
      <Card className="w-full max-w-lg">
        {validationResult.status === 'external-cli-found' && (
          <ExternalCliContent
            cli={validationResult.cli}
            onCheckAgain={handleCheckAgain}
            isLoading={isLoading}
          />
        )}
        {validationResult.status === 'symlink-broken' && (
          <SymlinkIssueContent
            type="broken"
            target={validationResult.target}
            onRepair={handleRepair}
            isLoading={isLoading}
          />
        )}
        {validationResult.status === 'symlink-tampered' && (
          <SymlinkIssueContent
            type="tampered"
            target={validationResult.target}
            onRepair={handleRepair}
            isLoading={isLoading}
          />
        )}
        {error && (
          <div
            className="border-destructive bg-destructive/10 text-destructive
              mx-6 mb-6 rounded-md border p-4 text-sm"
          >
            {error}
          </div>
        )}
      </Card>
    </div>
  )
}
