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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { CopyButton } from '@/components/copy-button'
import { StaticDataTable } from '@/components/data-table'
import { ErrorState } from '@/components/error-state'
import { SectionPageLayout } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { WorkspacePanel } from '@/features/dashboard/components/overview/workspace-panel'
import { toIntlLocale } from '@/i18n/languages'
import { formatDateTimeStr, formatNumber } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { useAuthStore } from '@/stores/auth-store'

import { getAccount, getCustomers, performAction, type Action } from './api'
import { AdminControls } from './components/admin-controls'
import { CustomerKeys } from './components/customer-keys'
import { ReconciliationPanel } from './components/reconciliation-panel'
import { cny } from './lib/schema'

const statusLabels: Record<string, string> = {
  submitting: 'Submitting',
  queued: 'Queued',
  running: 'Running',
  succeeded: 'Success',
  failed: 'Failed',
  needs_reconciliation: 'Needs reconciliation',
}
const entryLabels: Record<string, string> = {
  test_credit: 'Test credit',
  reserve: 'Reservation',
  settle: 'Settlement',
  reconcile: 'Bill correction',
  reconcile_status: 'Reconciliation status change',
  release: 'Reservation released',
  freeze: 'Account freeze change',
}

export function PrepaidPage() {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const user = useAuthStore((s) => s.auth.user)
  const admin = (user?.role ?? 0) >= 10
  const [customerId, setCustomerId] = useState('')
  const [month, setMonth] = useState('')
  const [monthInput, setMonthInput] = useState('')
  const [pending, setPending] = useState<Action | null>(null)
  const [newKey, setNewKey] = useState('')
  const client = useQueryClient()
  const customers = useQuery({
    queryKey: ['prepaid', user?.id, 'customers'],
    queryFn: getCustomers,
    enabled: admin,
  })
  const target =
    admin && /^[1-9]\d*$/.test(customerId) ? Number(customerId) : undefined
  const account = useQuery({
    queryKey: ['prepaid', user?.id, 'account', target, month],
    queryFn: () => getAccount(target, month),
    refetchInterval: 15000,
  })
  const action = useMutation({
    mutationFn: performAction,
    onSuccess: (result) => {
      setPending(null)
      if (result.key) setNewKey(result.key)
      void client.invalidateQueries({ queryKey: ['prepaid'] })
    },
    onError: (error) => handleServerError(error),
  })
  const data = account.data
  const metrics = [
    [t('Available balance'), data?.available],
    [t('Account balance'), data?.wallet?.balance],
    [t('Reserved funds'), data?.wallet?.held],
    [t('Settled spending'), data?.wallet?.spent],
  ]
  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>
        {t('Prepaid funds and records')}
      </SectionPageLayout.Title>
      <SectionPageLayout.Actions>
        <Button
          variant='outline'
          size='sm'
          onClick={() =>
            void client.invalidateQueries({ queryKey: ['prepaid'] })
          }
          disabled={account.isFetching}
        >
          <RefreshCw />
          {t('Refresh')}
        </Button>
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <div className='keyportal-workspace space-y-4'>
          <Card className='p-5'>
            <h3 className='text-lg font-semibold'>
              {t('Clear balances, traceable spending')}
            </h3>
            <p className='text-muted-foreground mt-2 text-sm'>
              {t(
                'Internal prepaid trial. All credits are test funds; generation still incurs real provider fees.'
              )}
            </p>
          </Card>
          {admin && (
            <WorkspacePanel title={t('Prepaid customers')}>
              <div className='mb-3 flex flex-wrap gap-2'>
                {customers.data?.map((customer) => (
                  <Button
                    key={customer.user_id}
                    variant={
                      customerId === String(customer.user_id)
                        ? 'default'
                        : 'outline'
                    }
                    size='sm'
                    onClick={() => setCustomerId(String(customer.user_id))}
                  >
                    {customer.display_name || customer.username} · #
                    {customer.user_id}
                  </Button>
                ))}
              </div>
              <Label htmlFor='kp-customer'>{t('Customer ID')}</Label>
              <Input
                id='kp-customer'
                className='mt-2 max-w-xs'
                value={customerId}
                onChange={(event) => setCustomerId(event.target.value)}
                inputMode='numeric'
              />
            </WorkspacePanel>
          )}
          {account.isPending && <Skeleton className='h-28 w-full' />}
          {account.isError && (
            <ErrorState
              title={t('Unable to load prepaid account')}
              onRetry={() => void account.refetch()}
            />
          )}
          {data && !data.enabled && (
            <Card className='p-5 text-sm'>
              {t(
                'This customer has not activated prepaid. Ask the administrator to activate a new empty account.'
              )}
            </Card>
          )}
          {data?.enabled && (
            <>
              <div className='grid gap-3 sm:grid-cols-2 xl:grid-cols-4'>
                {metrics.map(([label, value]) => (
                  <Card key={label} className='p-4'>
                    <p className='text-muted-foreground text-sm'>{label}</p>
                    <p className='mt-2 text-2xl font-semibold break-all tabular-nums'>
                      {cny(value)}
                    </p>
                  </Card>
                ))}
              </div>
              {data.wallet?.frozen && (
                <p
                  role='status'
                  className='rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900'
                >
                  {t(
                    'Account frozen. New tasks are blocked; existing records remain available.'
                  )}
                </p>
              )}
              {!admin && (
                <CustomerKeys
                  limits={data.key_limits ?? []}
                  request={setPending}
                />
              )}
              {newKey && (
                <Card className='flex flex-wrap items-center gap-3 p-4'>
                  <span>
                    {t('New Key created. Copy it and keep it private.')}
                  </span>
                  <CopyButton value={newKey} aria-label={t('Copy new Key')} />
                  <Button
                    variant='ghost'
                    size='sm'
                    onClick={() => setNewKey('')}
                  >
                    {t('Close')}
                  </Button>
                </Card>
              )}
              <WorkspacePanel title={t('Model prices')}>
                <p className='text-muted-foreground mb-3 text-sm'>
                  {t(
                    '5 seconds · 720p · 16:9 · text only · no audio. Charges use actual returned Tokens. Unused reservation is released on settlement.'
                  )}
                </p>
                <StaticDataTable
                  data={data.prices ?? []}
                  getRowKey={(row) => row.id}
                  columns={[
                    {
                      id: 'model',
                      header: t('Model'),
                      cell: (row) => row.model,
                    },
                    {
                      id: 'sale',
                      header: t('CNY per million Tokens'),
                      cell: (row) => cny(row.sale_per_million),
                    },
                    {
                      id: 'version',
                      header: t('Price version'),
                      cell: (row) => `#${row.id}`,
                    },
                  ]}
                />
              </WorkspacePanel>
              <WorkspacePanel title={t('Prepaid video tasks')}>
                <StaticDataTable
                  data={data.tasks ?? []}
                  getRowKey={(row) => row.id}
                  emptyContent={t('No video tasks yet')}
                  columns={[
                    {
                      id: 'model',
                      header: t('Model / task'),
                      cell: (row) => (
                        <div>
                          <div>{row.model}</div>
                          <div className='text-muted-foreground flex items-center gap-1 text-xs'>
                            <span>{row.id.slice(0, 16)}…</span>
                            <CopyButton
                              value={row.id}
                              aria-label={t('Copy task ID')}
                            />
                          </div>
                        </div>
                      ),
                    },
                    {
                      id: 'status',
                      header: t('Status'),
                      cell: (row) => t(statusLabels[row.status] ?? row.status),
                    },
                    {
                      id: 'tokens',
                      header: t('Tokens'),
                      cell: (row) => formatNumber(row.total_tokens, locale),
                    },
                    {
                      id: 'charge',
                      header: t('Charge (CNY)'),
                      cell: (row) => cny(row.charge),
                    },
                    {
                      id: 'price',
                      header: t('Price version'),
                      cell: (row) => `#${row.price_id}`,
                    },
                    {
                      id: 'video',
                      header: t('Result'),
                      cell: (row) =>
                        row.video_url ? (
                          <a
                            className='text-primary underline'
                            href={row.video_url}
                            target='_blank'
                            rel='noopener noreferrer'
                          >
                            {t('Open video')}
                          </a>
                        ) : (
                          '—'
                        ),
                    },
                  ]}
                />
              </WorkspacePanel>
              <WorkspacePanel
                title={t('Ledger and monthly detail')}
                action={
                  <div className='flex items-center gap-2'>
                    <Label htmlFor='kp-month' className='sr-only'>
                      {t('Month in Beijing time')}
                    </Label>
                    <Input
                      id='kp-month'
                      className='w-32'
                      placeholder='YYYY-MM'
                      value={monthInput}
                      onChange={(event) => setMonthInput(event.target.value)}
                      aria-label={t('Month in Beijing time')}
                    />
                    <Button
                      size='sm'
                      variant='outline'
                      disabled={
                        monthInput !== '' &&
                        !/^\d{4}-(0[1-9]|1[0-2])$/.test(monthInput)
                      }
                      onClick={() => setMonth(monthInput)}
                    >
                      {t('Filter')}
                    </Button>
                  </div>
                }
              >
                <p className='text-muted-foreground mb-3 text-sm'>
                  {t('Period test credits')}: {cny(data.period_credit)} ·{' '}
                  {t('Period settled spending')}: {cny(data.period_spent)} ·{' '}
                  {t(
                    'Showing the latest 200 entries; totals include all entries in the selected period.'
                  )}
                </p>
                <StaticDataTable
                  data={data.entries ?? []}
                  getRowKey={(row) => row.id}
                  emptyContent={t('No ledger entries')}
                  columns={[
                    {
                      id: 'time',
                      header: t('Time'),
                      cell: (row) =>
                        formatDateTimeStr(new Date(row.created_at * 1000)),
                    },
                    {
                      id: 'kind',
                      header: t('Entry'),
                      cell: (row) => t(entryLabels[row.kind] ?? row.kind),
                    },
                    {
                      id: 'amount',
                      header: t('Balance change'),
                      cell: (row) => cny(row.amount),
                    },
                    {
                      id: 'held',
                      header: t('Reservation change'),
                      cell: (row) => cny(row.held_delta),
                    },
                    {
                      id: 'after',
                      header: t('Balance after'),
                      cell: (row) => cny(row.balance_after),
                    },
                    {
                      id: 'ref',
                      header: t('Receipt / task reference'),
                      cell: (row) => (
                        <span className='text-xs break-all'>
                          {row.task_id || row.reference || '—'}
                        </span>
                      ),
                    },
                  ]}
                />
              </WorkspacePanel>
              {!admin && (
                <WorkspacePanel title={t('Video API connection')}>
                  <p className='mb-3 text-sm'>
                    {t(
                      'Every submission requires a unique Idempotency-Key. Retry the same request with the same value; never resubmit an uncertain task with a new value.'
                    )}
                  </p>
                  <pre className='overflow-x-auto rounded-md bg-slate-950 p-4 text-xs text-slate-100'>{`POST /v1/contents/generations/tasks\nAuthorization: Bearer YOUR_KEY\nIdempotency-Key: customer-request-0001\nContent-Type: application/json\n\n{"model":"cdance2.0-mini-0807","content":[{"type":"text","text":"A red ceramic cup stands on a wooden table in daylight."}],"duration":5,"resolution":"720p","ratio":"16:9","generate_audio":false,"seed":12345,"watermark":false}\n\nGET /v1/contents/generations/tasks/{id}`}</pre>
                </WorkspacePanel>
              )}
            </>
          )}
          {admin && <ReconciliationPanel />}
          {admin && (
            <AdminControls
              customerId={customerId}
              customers={customers.data ?? []}
              request={setPending}
            />
          )}
        </div>
        <ConfirmDialog
          open={pending !== null}
          onOpenChange={(open) => {
            if (!open && !action.isPending) setPending(null)
          }}
          title={pending?.title ?? ''}
          desc={pending?.detail ?? ''}
          confirmText={t('Confirm')}
          isLoading={action.isPending}
          handleConfirm={() => {
            if (pending) action.mutate(pending)
          }}
        />
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
