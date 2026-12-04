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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { StaticDataTable } from '@/components/data-table'
import { ErrorState } from '@/components/error-state'
import { Button } from '@/components/ui/button'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { WorkspacePanel } from '@/features/dashboard/components/overview/workspace-panel'
import { formatDateTimeStr } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'

import { cny, creditSchema, moneyInput } from '../lib/schema'
import {
  applyReconciliation,
  getReconciliationTask,
  previewReconciliation,
  type ReconciliationCommand,
  type ReconciliationPreview,
} from '../reconciliation-api'
import { LedgerField } from './ledger-field'

const schema = z.object({
  task_id: z.string().startsWith('kpt_').max(64),
  operation: z.enum(['hold', 'bind', 'settle', 'adjust']),
  upstream_id: z.string().regex(/^[A-Za-z0-9_-]{0,200}$/),
  reference: creditSchema.shape.reference,
  evidence: z.string().trim().min(16).max(1000),
  outcome: z.enum(['failed', 'succeeded']),
  charge_cny: moneyInput,
  cost_cny: moneyInput,
  total_tokens: z
    .string()
    .regex(/^\d{1,7}$/)
    .refine((value) => Number(value) <= 1000000),
})
const operationLabels: Record<string, string> = {
  hold: 'Pause for reconciliation',
  bind: 'Bind provider task and resume queries',
  settle: 'Settle verified bill',
  adjust: 'Correct settled bill',
}

export function ReconciliationPanel() {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [lookup, setLookup] = useState('')
  const [pending, setPending] = useState<{
    cmd: ReconciliationCommand
    result: ReconciliationPreview
  } | null>(null)
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      task_id: '',
      operation: 'settle',
      upstream_id: '',
      reference: crypto.randomUUID(),
      evidence: '',
      outcome: 'failed',
      charge_cny: '0',
      cost_cny: '0',
      total_tokens: '0',
    },
  })
  const operation = useWatch({ control: form.control, name: 'operation' })
  const taskId = useWatch({ control: form.control, name: 'task_id' })
  const financial = operation === 'settle' || operation === 'adjust'
  const task = useQuery({
    queryKey: ['prepaid', 'reconciliation', lookup],
    queryFn: () => getReconciliationTask(lookup),
    enabled: Boolean(lookup),
    retry: false,
  })
  const review = useMutation({
    mutationFn: async (cmd: ReconciliationCommand) => ({
      cmd,
      result: await previewReconciliation(cmd),
    }),
    onSuccess: (value) => {
      confirm.reset()
      setPending({
        cmd: { ...value.cmd, expected_state: value.result.expected_state },
        result: value.result,
      })
    },
    onError: (error) => handleServerError(error),
  })
  const confirm = useMutation({
    mutationFn: applyReconciliation,
    onSuccess: () => {
      setPending(null)
      form.setValue('reference', crypto.randomUUID())
      void client.invalidateQueries({ queryKey: ['prepaid'] })
    },
    onError: (error) => handleServerError(error),
  })
  const loaded = lookup === taskId ? task.data : undefined
  return (
    <WorkspacePanel title={t('Task reconciliation and corrections')}>
      <p className='text-muted-foreground mb-4 text-sm'>
        {t(
          'Check the provider task and bill first. Enter the final total, not the difference. Internal trials stay at cost; every confirmation records the operator and evidence.'
        )}
      </p>
      <Form {...form}>
        <form
          className='grid gap-4'
          onSubmit={form.handleSubmit((values) => {
            const cmd: ReconciliationCommand = {
              task_id: values.task_id,
              operation: values.operation,
              upstream_id: values.upstream_id,
              reference: values.reference,
              evidence: values.evidence,
            }
            if (financial) {
              Object.assign(cmd, {
                outcome: values.outcome,
                charge_cny: values.charge_cny,
                cost_cny: values.cost_cny,
                total_tokens: Number(values.total_tokens),
              })
            }
            review.mutate(cmd)
          })}
        >
          <div className='flex flex-wrap items-end gap-3'>
            <div className='min-w-0 flex-1'>
              <LedgerField
                control={form.control}
                name='task_id'
                label='Reconciliation task ID'
              />
            </div>
            <Button
              type='button'
              variant='outline'
              disabled={!taskId.startsWith('kpt_') || task.isFetching}
              onClick={() => {
                if (lookup === taskId) void task.refetch()
                else setLookup(taskId)
              }}
            >
              {t('Load task record')}
            </Button>
          </div>
          {task.isError && lookup === taskId && (
            <ErrorState
              title={t('Unable to load task record')}
              onRetry={() => void task.refetch()}
            />
          )}
          {loaded && (
            <div className='bg-muted rounded-lg p-3 text-sm break-all'>
              <p>
                {loaded.customer.display_name || loaded.customer.username} · #
                {loaded.customer.id} · {loaded.task.model}
              </p>
              <p>
                {t('Current charge')} {cny(loaded.task.charge)} · {t('Cost')}{' '}
                {cny(loaded.task.cost)}
              </p>
              <p>
                {t('Provider task ID')} {loaded.upstream_id || '—'}
              </p>
            </div>
          )}
          <FormField
            control={form.control}
            name='operation'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Reconciliation action')}</FormLabel>
                <FormControl>
                  <NativeSelect {...field}>
                    {Object.entries(operationLabels).map(([value, label]) => (
                      <NativeSelectOption key={value} value={value}>
                        {t(label)}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <LedgerField
            control={form.control}
            name='upstream_id'
            label='Provider task ID (existing link is retained if blank)'
          />
          {financial && (
            <>
              <div className='grid gap-3 sm:grid-cols-2'>
                <LedgerField
                  control={form.control}
                  name='charge_cny'
                  label='Final customer charge (CNY)'
                />
                <LedgerField
                  control={form.control}
                  name='cost_cny'
                  label='Final provider cost (CNY)'
                />
              </div>
              <div className='grid gap-3 sm:grid-cols-2'>
                <LedgerField
                  control={form.control}
                  name='total_tokens'
                  label='Verified total Tokens'
                />
                <FormField
                  control={form.control}
                  name='outcome'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Verified outcome')}</FormLabel>
                      <FormControl>
                        <NativeSelect {...field}>
                          <NativeSelectOption value='failed'>
                            {t('Failed')}
                          </NativeSelectOption>
                          <NativeSelectOption value='succeeded'>
                            {t('Success')}
                          </NativeSelectOption>
                        </NativeSelect>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </>
          )}
          <LedgerField
            control={form.control}
            name='reference'
            label='Reconciliation reference'
          />
          <LedgerField
            control={form.control}
            name='evidence'
            label='Verified bill source and reason'
          />
          <Button type='submit' className='w-fit' disabled={review.isPending}>
            {t('Preview reconciliation')}
          </Button>
        </form>
      </Form>
      {loaded && (
        <div className='mt-6'>
          <h3 className='mb-3 text-sm font-medium'>
            {t('Reconciliation history (latest 100)')}
          </h3>
          <StaticDataTable
            data={loaded.history ?? []}
            getRowKey={(row) => row.id}
            emptyContent={t('No reconciliation records')}
            columns={[
              {
                id: 'time',
                header: t('Time'),
                cell: (row) =>
                  formatDateTimeStr(new Date(row.created_at * 1000)),
              },
              {
                id: 'action',
                header: t('Reconciliation action'),
                cell: (row) =>
                  t(operationLabels[row.operation] ?? row.operation),
              },
              {
                id: 'money',
                header: t('Customer charge'),
                cell: (row) =>
                  `${cny(row.before_charge)} → ${cny(row.after_charge)}`,
              },
              {
                id: 'cost',
                header: t('Cost'),
                cell: (row) =>
                  `${cny(row.before_cost)} → ${cny(row.after_cost)}`,
              },
              {
                id: 'actor',
                header: t('Operator ID'),
                cell: (row) => `#${row.actor_id}`,
              },
              {
                id: 'proof',
                header: t('Evidence and reference'),
                cell: (row) => (
                  <div className='max-w-sm break-all whitespace-normal'>
                    {row.reference}
                    <br />
                    {row.evidence}
                  </div>
                ),
              },
            ]}
          />
        </div>
      )}
      <ConfirmDialog
        open={Boolean(pending)}
        onOpenChange={(open) => {
          if (!open && !confirm.isPending) setPending(null)
        }}
        title={t('Confirm reconciliation')}
        confirmText={t('Confirm ledger change')}
        isLoading={confirm.isPending}
        handleConfirm={() => {
          if (pending) confirm.mutate(pending.cmd)
        }}
        desc={
          pending ? (
            <div className='space-y-2 text-sm break-all'>
              <p>
                {t(operationLabels[pending.cmd.operation])} ·{' '}
                {pending.result.username} #{pending.result.user_id}
              </p>
              <p>
                {pending.result.model} · {pending.cmd.task_id}
              </p>
              <p>
                {t('Provider task ID')}: {pending.result.upstream_id || '—'}
              </p>
              <p>
                {t('Customer charge')}: {cny(pending.result.before_charge)} →{' '}
                {cny(pending.result.after_charge)}
              </p>
              <p>
                {t('Cost')}: {cny(pending.result.before_cost)} →{' '}
                {cny(pending.result.after_cost)}
              </p>
              <p>
                {t('Account balance')}: {cny(pending.result.balance_before)} →{' '}
                {cny(pending.result.balance_after)}
              </p>
              <p>
                {t('Balance change')}: {cny(pending.result.balance_delta)}
              </p>
              <p>
                {t('Reserved funds')}: {cny(pending.result.held_before)} →{' '}
                {cny(pending.result.held_after)}
              </p>
              {pending.result.frozen && (
                <p>{t('The account remains frozen.')}</p>
              )}
              <p>{pending.cmd.reference}</p>
              <p>{pending.cmd.evidence}</p>
              {confirm.isError && (
                <p role='alert' className='text-destructive'>
                  {t(
                    'Confirmation failed. Retry with this reference, or cancel and preview the current state again.'
                  )}
                </p>
              )}
            </div>
          ) : (
            ''
          )
        }
      />
    </WorkspacePanel>
  )
}
