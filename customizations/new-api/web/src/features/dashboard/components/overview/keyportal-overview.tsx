/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  Activity,
  Boxes,
  Info,
  RefreshCw,
  Wallet,
  ReceiptText,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { ErrorState } from '@/components/error-state'
import { SectionPageLayout } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { PrepaidPage } from '@/features/prepaid'
import { usePrepaidAccount } from '@/features/prepaid/api'
import { getUserTaskLogs } from '@/features/usage-logs/api'
import type { TaskLog } from '@/features/usage-logs/types'
import { useStatus } from '@/hooks/use-status'
import { toIntlLocale } from '@/i18n/languages'
import { getSelf, getUserModels } from '@/lib/api'
import { formatNumber, formatQuota } from '@/lib/format'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore, type AuthUser } from '@/stores/auth-store'

import { WorkspaceConnection } from './workspace-connection'
import { WorkspacePanel } from './workspace-panel'
import { WorkspaceTasks } from './workspace-tasks'

export function KeyPortalOverview() {
  const prepaid = usePrepaidAccount()
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const signedInUser = useAuthStore((state) => state.auth.user)
  const queryClient = useQueryClient()
  const { status } = useStatus()
  const queryScope = ['keyportal', signedInUser?.id]
  const account = useQuery({
    queryKey: [...queryScope, 'account'],
    queryFn: async () => requireServerSuccess(await getSelf()).data as AuthUser,
  })
  const models = useQuery({
    queryKey: [...queryScope, 'models'],
    queryFn: async () => requireServerSuccess(await getUserModels()).data ?? [],
  })
  const tasks = useQuery({
    queryKey: [...queryScope, 'recent-tasks'],
    queryFn: async () =>
      requireServerSuccess(await getUserTaskLogs({ p: 1, page_size: 5 })).data,
    refetchInterval: 30000,
  })
  const user = account.data
  const isPreview = status?.version?.includes('keyportal-local') === true
  const isLivePilot = user?.group === 'kp-live-pilot'
  const busy = account.isFetching || models.isFetching || tasks.isFetching
  const metrics = [
    {
      label: t('Available quota'),
      value: user ? formatQuota(user.quota ?? 0) : '—',
      hint: t('Available for new requests'),
      icon: Wallet,
    },
    {
      label: t('Consumed quota'),
      value: user ? formatQuota(user.used_quota ?? 0) : '—',
      hint: t('Cumulative account usage'),
      icon: ReceiptText,
    },
    {
      label: t('Total requests'),
      value: user ? formatNumber(user.request_count ?? 0, locale) : '—',
      hint: t('Requests recorded by this account'),
      icon: Activity,
    },
    {
      label: t('Available models'),
      value: models.data ? formatNumber(models.data.length, locale) : '—',
      hint: t('Models authorized for this account'),
      icon: Boxes,
    },
  ]
  let taskContent = (
    <WorkspaceTasks tasks={(tasks.data?.items ?? []) as TaskLog[]} />
  )
  if (tasks.isPending) taskContent = <Skeleton className='my-4 h-56 w-full' />
  if (tasks.isError) {
    taskContent = (
      <ErrorState
        title={t('Unable to load tasks')}
        onRetry={() => void tasks.refetch()}
        className='min-h-48'
      />
    )
  }
  let modelContent = (
    <ul className='workspace-model-list'>
      {models.data?.map((model) => (
        <li key={model}>
          <div>
            <div className='workspace-model-name'>{model}</div>
            <div className='workspace-model-kind'>
              {model.startsWith('cdance')
                ? t('Video task API')
                : t('Model API')}
            </div>
          </div>
          <CopyButton
            value={model}
            aria-label={`${t('Copy model ID')}: ${model}`}
          />
        </li>
      ))}
    </ul>
  )
  if (models.data?.length === 0) {
    modelContent = (
      <p className='workspace-subtitle'>
        {t('No models are assigned to this account.')}
      </p>
    )
  }
  if (models.isPending) modelContent = <Skeleton className='h-56 w-full' />
  if (models.isError) {
    modelContent = (
      <ErrorState
        title={t('Unable to load models')}
        onRetry={() => void models.refetch()}
        className='min-h-32'
      />
    )
  }
  if (prepaid.isPending) return <Skeleton className='m-4 h-48' />
  if (prepaid.isError) {
    return (
      <ErrorState
        title={t('Unable to load prepaid account')}
        onRetry={() => void prepaid.refetch()}
      />
    )
  }
  if (prepaid.data?.enabled) return <PrepaidPage />
  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t('Service overview')}</SectionPageLayout.Title>
      <SectionPageLayout.Actions>
        <Button
          variant='outline'
          size='sm'
          disabled={busy}
          onClick={() =>
            void queryClient.invalidateQueries({ queryKey: queryScope })
          }
        >
          <RefreshCw className={busy ? 'animate-spin' : ''} />
          {t('Refresh')}
        </Button>
        <Button size='sm' render={<Link to='/keys' />}>
          {t('Manage API keys')}
        </Button>
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <div className='workspace-overview'>
          <p className='workspace-subtitle'>
            {t('Welcome to your model service workspace')}
            {user?.display_name || user?.username
              ? ` · ${user?.display_name || user?.username}`
              : ''}
          </p>
          {isPreview && (
            <div className='workspace-preview-notice' role='status'>
              <Info />
              <span>
                <strong>
                  {t(isLivePilot ? 'Live pilot records' : 'Local preview')}
                </strong>{' '}
                ·{' '}
                {isLivePilot
                  ? t(
                      'This account contains real provider tasks. Quota is a test unit, not a verified fee.'
                    )
                  : t(
                      'Records are simulated. The live upstream is not connected.'
                    )}
              </span>
            </div>
          )}
          {account.isError ? (
            <ErrorState
              title={t('Unable to load account usage')}
              onRetry={() => void account.refetch()}
              className='min-h-32'
            />
          ) : (
            <section
              className='workspace-metrics'
              aria-label={t('Account usage summary')}
            >
              {metrics.map((metric) => (
                <Card className='workspace-metric' key={metric.label}>
                  <div className='workspace-metric-label'>
                    <span>{metric.label}</span>
                    <metric.icon />
                  </div>
                  <div className='workspace-metric-value'>
                    {account.isPending ? (
                      <Skeleton className='h-9 w-24' />
                    ) : (
                      metric.value
                    )}
                  </div>
                  <span className='workspace-metric-hint'>{metric.hint}</span>
                </Card>
              ))}
            </section>
          )}
          <div className='workspace-overview-grid'>
            <WorkspacePanel
              title={t('Recent video tasks')}
              action={
                <Button
                  size='sm'
                  variant='ghost'
                  render={
                    <Link
                      to='/usage-logs/$section'
                      params={{ section: 'task' }}
                    />
                  }
                >
                  {t('View all')}
                </Button>
              }
              bodyClassName='workspace-task-preview'
            >
              {taskContent}
            </WorkspacePanel>
            <WorkspacePanel title={t('Available models')}>
              {modelContent}
            </WorkspacePanel>
          </div>
          <WorkspaceConnection
            origin={window.location.origin}
            model={models.data?.find((model) => model.startsWith('cdance'))}
          />
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
