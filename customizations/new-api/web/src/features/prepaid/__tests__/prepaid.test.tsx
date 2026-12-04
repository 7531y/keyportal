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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

import { PrepaidPage } from '..'
import { cny } from '../lib/schema'

let clients: QueryClient[] = []
let role = 1
const customer = {
  user_id: 42,
  username: 'customer42',
  display_name: 'Trial customer',
  balance: '100.000000000001',
  held: '3.450000000000',
  frozen: false,
}
const account = {
  enabled: true,
  wallet: { ...customer, spent: '2.504700000000', test_only: true },
  available: '96.550000000001',
  prices: [
    {
      id: 1,
      model: 'cdance2.0-mini-0807',
      sale_per_million: '23.000000000000',
      reserve_tokens: 150000,
    },
  ],
  entries: [
    {
      id: 1,
      kind: 'test_credit',
      amount: '100.000000000001',
      held_delta: '0.000000000000',
      balance_after: '100.000000000001',
      reference: 'receipt-001',
      created_at: 1794466800,
    },
  ],
  tasks: [],
  key_limits: [],
  period_credit: '100.000000000001',
  period_spent: '2.504700000000',
}

beforeEach(() => {
  localStorage.clear()
  role = 1
  useAuthStore.getState().auth.setUser({ id: 42, username: 'customer42', role })
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    let data: unknown = account
    if (url === '/api/keyportal/self?month=2026-10') {
      data = {
        ...account,
        entries: [],
        period_credit: '0.000000000000',
        period_spent: '0.000000000000',
      }
    } else if (url === '/api/keyportal/admin/accounts') data = [customer]
    else if (url.startsWith('/api/token/')) data = { items: [], total: 0 }
    else if (!url.startsWith('/api/keyportal/')) {
      throw new Error('Unexpected test request')
    }
    return { data: { success: true, data } }
  })
  vi.spyOn(api, 'post').mockResolvedValue({ data: { success: true } })
})
afterEach(() => {
  clients.forEach((client) => client.clear())
  clients = []
  useAuthStore.getState().auth.reset()
  vi.restoreAllMocks()
})
async function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  clients.push(client)
  const route = createRootRoute({ component: PrepaidPage })
  const router = createRouter({
    routeTree: route,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  await act(async () => {
    await router.load()
  })
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}
it('keeps exact CNY values and separates available funds from reservations', async () => {
  await renderPage()
  expect(await screen.findByText('¥96.550000000001')).toBeVisible()
  expect(screen.getByText('¥3.45')).toBeVisible()
  expect(
    screen.getByText(
      'Internal prepaid trial. All credits are test funds; generation still incurs real provider fees.'
    )
  ).toBeVisible()
  expect(screen.queryByText('Review test credit')).not.toBeInTheDocument()
  expect(screen.queryByText('Preview reconciliation')).not.toBeInTheDocument()
  expect(cny('0.000000000001')).toBe('¥0.000000000001')
  expect(cny('-2.504700000000')).toBe('¥-2.5047')
})

it('previews exact bill corrections before confirming and preserves the receipt on retry', async () => {
  useAuthStore.getState().auth.setUser({ id: 1, username: 'admin', role: 10 })
  const preview = {
    task_id: 'kpt_fixture',
    user_id: 42,
    username: 'customer42',
    model: 'cdance2.0-mini-0807',
    expected_state: 'a'.repeat(64),
    before_charge: '2.504700000000',
    after_charge: '2.000000000001',
    before_cost: '2.504700000000',
    after_cost: '2.000000000001',
    balance_before: '97.495300000000',
    balance_after: '97.999999999999',
    balance_delta: '0.504699999999',
    held_before: '0',
    held_after: '0',
    upstream_id: 'provider-fixture',
    frozen: true,
    test_only: true,
  }
  let attempts = 0
  vi.mocked(api.post).mockImplementation(async (url) => {
    if (url.endsWith('/preview')) {
      return { data: { success: true, data: preview } }
    }
    attempts++
    if (attempts === 1) throw new Error('Network response lost')
    return { data: { success: true, data: { id: 1 } } }
  })
  await renderPage()
  const user = userEvent.setup()
  await user.type(
    await screen.findByLabelText('Reconciliation task ID'),
    'kpt_fixture'
  )
  await user.selectOptions(
    screen.getByLabelText('Reconciliation action'),
    'adjust'
  )
  for (const label of [
    'Final customer charge (CNY)',
    'Final provider cost (CNY)',
  ]) {
    await user.clear(screen.getByLabelText(label))
    await user.type(screen.getByLabelText(label), '2.000000000001')
  }
  await user.type(
    screen.getByLabelText('Verified bill source and reason'),
    'Verified provider billing record for this task'
  )
  const reference = (
    screen.getByLabelText('Reconciliation reference') as HTMLInputElement
  ).value
  await user.click(
    screen.getByRole('button', { name: 'Preview reconciliation' })
  )
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog).toHaveTextContent('¥0.504699999999')
  expect(dialog).toHaveTextContent('customer42 #42')
  expect(dialog).toHaveTextContent('The account remains frozen.')
  expect(api.post).toHaveBeenCalledTimes(1)
  await user.click(
    screen.getByRole('button', { name: 'Confirm ledger change' })
  )
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Confirmation failed'
  )
  expect(screen.getByLabelText('Reconciliation reference')).toHaveValue(
    reference
  )
  await user.click(
    screen.getByRole('button', { name: 'Confirm ledger change' })
  )
  await waitFor(() =>
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  )
  const calls = vi
    .mocked(api.post)
    .mock.calls.filter(([url]) => url.endsWith('/apply'))
  expect(calls).toHaveLength(2)
  expect(calls[0][1]).toEqual(calls[1][1])
  expect(calls[1][1]).toMatchObject({
    charge_cny: '2.000000000001',
    cost_cny: '2.000000000001',
    reference,
    expected_state: 'a'.repeat(64),
  })
  expect(calls[1][2]).toEqual({ headers: { 'X-KeyPortal-Request': '1' } })
})
it('applies the selected month and retains it after the response replaces the ledger', async () => {
  await renderPage()
  const user = userEvent.setup()
  await user.type(
    await screen.findByLabelText('Month in Beijing time'),
    '2026-10'
  )
  await user.click(screen.getByRole('button', { name: /^Filter$/ }))
  await waitFor(() =>
    expect(api.get).toHaveBeenCalledWith('/api/keyportal/self?month=2026-10')
  )
  expect(await screen.findByText('No ledger entries')).toBeVisible()
  expect(screen.getByLabelText('Month in Beijing time')).toHaveValue('2026-10')
  expect(screen.getByText(/Period test credits/)).toHaveTextContent('¥0.00')
  await user.clear(screen.getByLabelText('Month in Beijing time'))
  await user.type(screen.getByLabelText('Month in Beijing time'), '2026-13')
  expect(screen.getByRole('button', { name: /^Filter$/ })).toBeDisabled()
})
it('requires a concrete confirmation before credit and sends the exact decimal and stable receipt', async () => {
  useAuthStore.getState().auth.setUser({ id: 1, username: 'admin', role: 10 })
  await renderPage()
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Credit customer ID'), '42')
  const amount = screen.getByLabelText('Test credit amount (CNY)')
  await user.clear(amount)
  await user.type(amount, '10.000000000001')
  await user.type(
    screen.getByLabelText('Unique receipt reference'),
    'receipt-unique-001'
  )
  await user.click(screen.getByRole('button', { name: 'Review test credit' }))
  expect(await screen.findByRole('alertdialog')).toHaveTextContent(
    'customer42 #42 · ¥10.000000000001 · receipt-unique-001'
  )
  expect(api.post).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Confirm' }))
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      '/api/keyportal/admin/credit',
      {
        user_id: 42,
        amount: '10.000000000001',
        reference: 'receipt-unique-001',
      },
      { headers: { 'X-KeyPortal-Request': '1' } }
    )
  )
  await waitFor(() =>
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  )
})
it('blocks malformed credit amounts before creating a confirmation', async () => {
  useAuthStore.getState().auth.setUser({ id: 1, username: 'admin', role: 10 })
  await renderPage()
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Credit customer ID'), '42')
  const amount = screen.getByLabelText('Test credit amount (CNY)')
  await user.clear(amount)
  await user.type(amount, '-5')
  await user.type(
    screen.getByLabelText('Unique receipt reference'),
    'receipt-unique-002'
  )
  await user.click(screen.getByRole('button', { name: 'Review test credit' }))
  expect(
    await screen.findByText(
      'Enter a nonnegative amount with at most 12 decimal places'
    )
  ).toBeVisible()
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  expect(api.post).not.toHaveBeenCalled()
})
it('keeps the same receipt available for retry when the server rejects a credit', async () => {
  useAuthStore.getState().auth.setUser({ id: 1, username: 'admin', role: 10 })
  vi.mocked(api.post).mockResolvedValue({
    data: { success: false, message: 'Receipt conflict' },
  })
  await renderPage()
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Credit customer ID'), '42')
  await user.type(
    screen.getByLabelText('Unique receipt reference'),
    'receipt-conflict-001'
  )
  await user.click(screen.getByRole('button', { name: 'Review test credit' }))
  await user.click(await screen.findByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
  expect(screen.getByRole('alertdialog')).toBeVisible()
  expect(screen.getByLabelText('Unique receipt reference')).toHaveValue(
    'receipt-conflict-001'
  )
})
