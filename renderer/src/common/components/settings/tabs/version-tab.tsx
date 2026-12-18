import { Badge } from '../../ui/badge'
import {
  useCurrentUpdateState,
  type AppVersionInfo,
} from '../../../hooks/use-app-version'
import { Switch } from '../../ui/switch'
import {
  useAutoUpdateStatus,
  useSetAutoUpdate,
} from '@/common/hooks/use-auto-update'
import { Button } from '../../ui/button'
import { Alert, AlertDescription } from '../../ui/alert'
import { AlertCircleIcon, Download, ExternalLink } from 'lucide-react'
import { trackEvent } from '@/common/lib/analytics'
import { Separator } from '../../ui/separator'
import { SettingsSectionTitle } from './components/settings-section-title'
import { SettingsRow } from './components/settings-row'
import { WrapperField } from './components/wrapper-field'
import { usePermissions } from '@/common/contexts/permissions'
import { PERMISSION_KEYS } from '@/common/contexts/permissions/permission-keys'
import { APP_DISPLAY_NAME, getGitHubReleaseUrl } from '@common/app-info'

interface VersionTabProps {
  appInfo: AppVersionInfo | undefined
  isLoading: boolean
  error: Error | null
}

function VersionBadge({
  version,
  isLatest,
}: {
  version: string
  isLatest: boolean
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text/text-muted-foreground">{version}</span>
      {isLatest && <Badge variant="success">Latest</Badge>}
    </div>
  )
}

export function VersionTab({ appInfo, isLoading, error }: VersionTabProps) {
  const isProduction = import.meta.env.MODE === 'production'
  const { canShow } = usePermissions()
  const {
    data: updateState,
    isLoading: isUpdateStateLoading,
    refetch: refetchUpdateState,
  } = useCurrentUpdateState()
  const isCheckingOrDownloading =
    isUpdateStateLoading ||
    updateState === 'checking' ||
    updateState === 'downloading'

  const { data: isAutoUpdateEnabled, isLoading: isAutoUpdateEnabledLoading } =
    useAutoUpdateStatus()
  const { mutateAsync: setAutoUpdate, isPending: isSetAutoUpdatePending } =
    useSetAutoUpdate()
  const isLinux = window.electronAPI?.isLinux
  const canShowAutoUpdate = canShow(PERMISSION_KEYS.AUTO_UPDATE)
  const canShowAutoUpdateControls = canShowAutoUpdate && !isLinux
  const canShowUpdateAlert =
    canShowAutoUpdate && appInfo?.isNewVersionAvailable && isProduction
  const releaseNotesUrl = getGitHubReleaseUrl(appInfo?.latestVersion)

  if (isLoading) {
    return (
      <div className="space-y-3">
        <SettingsSectionTitle>Version</SettingsSectionTitle>
        <p className="text-muted-foreground text-sm">
          Loading version information...
        </p>
      </div>
    )
  }

  if (error || !appInfo) {
    return (
      <div className="space-y-3">
        <SettingsSectionTitle>Version</SettingsSectionTitle>
        <p className="text-muted-foreground text-sm">
          Failed to load version information
        </p>
      </div>
    )
  }

  const handleManualUpdate = () => {
    if (isLinux) {
      window.open(releaseNotesUrl)

      trackEvent('redirect to github releases', {
        pageName: '/settings/version',
        'page.tab': 'version',
        'latest.version': appInfo.latestVersion,
        'current.version': appInfo.currentVersion,
        'is.new.version.available': appInfo?.isNewVersionAvailable,
      })

      return
    }

    window.electronAPI.manualUpdate()
    void refetchUpdateState?.()
    trackEvent('manual-update', {
      pageName: '/settings/version',
      'page.tab': 'version',
      'latest.version': appInfo.latestVersion,
      'current.version': appInfo.currentVersion,
      'is.new.version.available': appInfo?.isNewVersionAvailable,
    })
  }

  const getButtonText = () => {
    if (updateState === 'checking') {
      return 'Checking...'
    }
    if (updateState === 'downloading') {
      return 'Downloading...'
    }
    return 'Download'
  }

  return (
    <div className="space-y-3">
      <SettingsSectionTitle>Version</SettingsSectionTitle>
      <div className="flex flex-col gap-3 pt-1 pb-5">
        <SettingsRow label="Desktop UI version">
          <VersionBadge
            version={appInfo.currentVersion}
            isLatest={!appInfo.isNewVersionAvailable}
          />
        </SettingsRow>
        <Separator />
        {/* eslint-disable-next-line no-restricted-syntax -- thv CLI binary version label */}
        <SettingsRow label="ToolHive binary version">
          <VersionBadge
            version={appInfo.toolhiveVersion}
            isLatest={!appInfo.isNewVersionAvailable}
          />
        </SettingsRow>
        <Separator />
        <SettingsRow label="Build type">
          <span className="text-muted-foreground text-sm leading-5.5">
            {appInfo.isReleaseBuild ? 'Release' : 'Development'}
          </span>
        </SettingsRow>
        <Separator />
      </div>

      {canShowAutoUpdateControls && (
        <>
          <SettingsSectionTitle>Updates</SettingsSectionTitle>
          <div className="flex flex-col gap-3 py-1">
            <WrapperField
              label="Downloads"
              description={`Automatically download and install ${APP_DISPLAY_NAME} updates when a new release is available.`}
              htmlFor="auto-update"
            >
              <Switch
                id="auto-update"
                checked={isAutoUpdateEnabled ?? true}
                onCheckedChange={() => {
                  if (isAutoUpdateEnabledLoading || isSetAutoUpdatePending)
                    return
                  setAutoUpdate(!isAutoUpdateEnabled)
                }}
                disabled={isAutoUpdateEnabledLoading || isSetAutoUpdatePending}
              />
            </WrapperField>
            <Separator />
          </div>
        </>
      )}

      {canShowUpdateAlert && (
        <Alert className="flex h-full items-center">
          <AlertDescription className="flex w-full items-center gap-2">
            <AlertCircleIcon className="flex size-4 items-center" />
            <div
              className="flex w-full flex-wrap items-center justify-between
                gap-3"
            >
              <div className="font-medium">
                A new version {appInfo.latestVersion} is available
              </div>
              <div className="flex flex-wrap items-center justify-end gap-3">
                <Button asChild variant="link">
                  <a href={releaseNotesUrl} target="_blank" rel="noreferrer">
                    View release notes <ExternalLink className="size-4" />
                  </a>
                </Button>
                <Button
                  variant="outline"
                  disabled={isCheckingOrDownloading}
                  onClick={() => {
                    handleManualUpdate()
                  }}
                >
                  <Download className="size-4" /> {getButtonText()}
                </Button>
              </div>
            </div>
          </AlertDescription>
        </Alert>
      )}
    </div>
  )
}
