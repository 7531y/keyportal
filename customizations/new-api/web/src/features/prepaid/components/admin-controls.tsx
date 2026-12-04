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
import { Link } from '@tanstack/react-router'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import type { z } from 'zod'

import { Button } from '@/components/ui/button'
import { Form } from '@/components/ui/form'
import { WorkspacePanel } from '@/features/dashboard/components/overview/workspace-panel'

import type { Action, Customer } from '../api'
import { creditSchema, priceSchema, cny } from '../lib/schema'
import { LedgerField } from './ledger-field'

export function AdminControls(props: {
  customerId: string
  customers: Customer[]
  request: (action: Action) => void
}) {
  const { t } = useTranslation()
  const credit = useForm<z.infer<typeof creditSchema>>({
    resolver: zodResolver(creditSchema),
    defaultValues: { user_id: '', amount: '100', reference: '' },
  })
  const price = useForm<z.infer<typeof priceSchema>>({
    resolver: zodResolver(priceSchema),
    defaultValues: {
      model: 'cdance2.0-mini-0807',
      cost_per_million: '23',
      sale_per_million: '23',
      evidence: '',
    },
  })
  const customer = props.customers.find(
    (item) => String(item.user_id) === props.customerId
  )
  return (
    <div className='grid gap-4 xl:grid-cols-2'>
      <WorkspacePanel title={t('Customer activation and test credits')}>
        <p className='text-muted-foreground mb-4 text-sm'>
          {t(
            'Create an empty customer in Users, then activate prepaid. Existing balances are never converted.'
          )}
        </p>
        <div className='mb-5 flex flex-wrap gap-2'>
          <Button variant='outline' render={<Link to='/users' />}>
            {t('Open Users')}
          </Button>
          <Button
            variant='outline'
            disabled={!/^[1-9]\d*$/.test(props.customerId)}
            onClick={() =>
              props.request({
                path: '/admin/enable',
                body: { user_id: Number(props.customerId) },
                title: t('Activate prepaid trial'),
                detail: `${t('Customer ID')} #${props.customerId}`,
              })
            }
          >
            {t('Activate prepaid trial')}
          </Button>
          {customer && (
            <Button
              variant='outline'
              onClick={() =>
                props.request({
                  path: '/admin/freeze',
                  body: { user_id: customer.user_id, frozen: !customer.frozen },
                  title: customer.frozen
                    ? t('Unfreeze account')
                    : t('Freeze account'),
                  detail: `${customer.username} · #${customer.user_id}`,
                })
              }
            >
              {customer.frozen ? t('Unfreeze account') : t('Freeze account')}
            </Button>
          )}
        </div>
        <Form {...credit}>
          <form
            className='grid gap-3'
            onSubmit={credit.handleSubmit((values) =>
              props.request({
                path: '/admin/credit',
                body: { ...values, user_id: Number(values.user_id) },
                title: t('Confirm test credit'),
                detail: `${props.customers.find((item) => String(item.user_id) === values.user_id)?.username ?? t('Customer ID')} #${values.user_id} · ${cny(values.amount)} · ${values.reference}`,
              })
            )}
          >
            <LedgerField
              control={credit.control}
              name='user_id'
              label='Credit customer ID'
            />
            <LedgerField
              control={credit.control}
              name='amount'
              label='Test credit amount (CNY)'
            />
            <LedgerField
              control={credit.control}
              name='reference'
              label='Unique receipt reference'
            />
            <Button type='submit'>{t('Review test credit')}</Button>
          </form>
        </Form>
      </WorkspacePanel>
      <WorkspacePanel title={t('Publish a new price version')}>
        <p className='text-muted-foreground mb-4 text-sm'>
          {t(
            'CNY per million Tokens. Applies to 5-second 720p text-to-video without audio. Existing tasks keep their original price.'
          )}
        </p>
        <Form {...price}>
          <form
            className='grid gap-3'
            onSubmit={price.handleSubmit((values) =>
              props.request({
                path: '/admin/prices',
                body: { ...values, reserve_tokens: 150000 },
                title: t('Publish a new price version'),
                detail: `${values.model} · ${t('Cost')} ${cny(values.cost_per_million)} · ${t('Sale price')} ${cny(values.sale_per_million)}`,
              })
            )}
          >
            <LedgerField
              control={price.control}
              name='model'
              label='Model ID'
            />
            <div className='grid grid-cols-2 gap-3'>
              <LedgerField
                control={price.control}
                name='cost_per_million'
                label='Cost per million Tokens'
              />
              <LedgerField
                control={price.control}
                name='sale_per_million'
                label='Sale price per million Tokens'
              />
            </div>
            <LedgerField
              control={price.control}
              name='evidence'
              label='Price source and conditions'
            />
            <Button type='submit' variant='outline'>
              {t('Review new price')}
            </Button>
          </form>
        </Form>
      </WorkspacePanel>
    </div>
  )
}
