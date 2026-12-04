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
import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import type { z } from 'zod'

import { StaticDataTable } from '@/components/data-table'
import { Button } from '@/components/ui/button'
import { Form } from '@/components/ui/form'
import { WorkspacePanel } from '@/features/dashboard/components/overview/workspace-panel'
import { getApiKeys } from '@/features/keys/api'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import type { Action, KeyLimit } from '../api'
import { cny, keySchema, limitSchema } from '../lib/schema'
import { LedgerField } from './ledger-field'

export function CustomerKeys(props: {
  limits: KeyLimit[]
  request: (action: Action) => void
}) {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.auth.user)
  const keys = useQuery({
    queryKey: ['prepaid', user?.id, 'keys'],
    queryFn: async () =>
      requireServerSuccess(await getApiKeys({ size: 100 })).data?.items ?? [],
  })
  const create = useForm<z.infer<typeof keySchema>>({
    resolver: zodResolver(keySchema),
    defaultValues: { name: '', limit: '20' },
  })
  const change = useForm<z.infer<typeof limitSchema>>({
    resolver: zodResolver(limitSchema),
    defaultValues: { token_id: '', limit: '20' },
  })
  return (
    <WorkspacePanel title={t('Prepaid API Keys')}>
      <p className='text-muted-foreground mb-4 text-sm'>
        {t(
          'Keys share one account balance. Each CNY limit is an additional lifetime cap.'
        )}
      </p>
      <div className='grid gap-6 lg:grid-cols-2'>
        <Form {...create}>
          <form
            className='grid gap-3'
            onSubmit={create.handleSubmit((values) =>
              props.request({
                path: 'create-key',
                body: {
                  ...values,
                  name: `${values.name}-${crypto.randomUUID().slice(0, 8)}`,
                },
                title: t('Create prepaid Key'),
                detail: `${values.name} · ${cny(values.limit)}`,
              })
            )}
          >
            <LedgerField
              control={create.control}
              name='name'
              label='Key name'
            />
            <LedgerField
              control={create.control}
              name='limit'
              label='Lifetime Key limit (CNY)'
            />
            <Button type='submit'>{t('Create prepaid Key')}</Button>
          </form>
        </Form>
        <Form {...change}>
          <form
            className='grid gap-3'
            onSubmit={change.handleSubmit((values) =>
              props.request({
                path: '/keys/limit',
                method: 'put',
                body: {
                  token_id: Number(values.token_id),
                  limit: values.limit,
                },
                title: t('Update CNY limit'),
                detail: `Key #${values.token_id} · ${cny(values.limit)}`,
              })
            )}
          >
            <LedgerField
              control={change.control}
              name='token_id'
              label='Key ID'
            />
            <LedgerField
              control={change.control}
              name='limit'
              label='New lifetime limit (CNY)'
            />
            <Button type='submit' variant='outline'>
              {t('Update CNY limit')}
            </Button>
          </form>
        </Form>
      </div>
      <div className='mt-5'>
        <StaticDataTable
          data={keys.data ?? []}
          getRowKey={(row) => row.id}
          emptyContent={t('No Keys yet')}
          columns={[
            {
              id: 'name',
              header: t('Key name'),
              cell: (row) => `${row.name} · #${row.id}`,
            },
            {
              id: 'limit',
              header: t('CNY limit'),
              cell: (row) =>
                cny(
                  props.limits.find((limit) => limit.token_id === row.id)?.limit
                ),
            },
            {
              id: 'spent',
              header: t('Settled'),
              cell: (row) =>
                cny(
                  props.limits.find((limit) => limit.token_id === row.id)?.spent
                ),
            },
            {
              id: 'held',
              header: t('Reserved'),
              cell: (row) =>
                cny(
                  props.limits.find((limit) => limit.token_id === row.id)?.held
                ),
            },
            {
              id: 'status',
              header: t('Status'),
              cell: (row) => (row.status === 2 ? t('Disabled') : t('Enabled')),
            },
            {
              id: 'action',
              header: t('Actions'),
              cell: (row) => (
                <Button
                  size='sm'
                  variant='outline'
                  onClick={() =>
                    props.request({
                      path: 'key-status',
                      body: { id: row.id, status: row.status === 2 ? 1 : 2 },
                      title:
                        row.status === 2 ? t('Enable Key') : t('Disable Key'),
                      detail: `${row.name} · #${row.id}`,
                    })
                  }
                >
                  {row.status === 2 ? t('Enable Key') : t('Disable Key')}
                </Button>
              ),
            },
          ]}
        />
      </div>
    </WorkspacePanel>
  )
}
