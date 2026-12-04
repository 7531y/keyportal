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
import { useQuery } from '@tanstack/react-query'

import {
  createApiKey,
  getApiKeys,
  fetchTokenKey,
  updateApiKeyStatus,
} from '@/features/keys/api'
import { api } from '@/lib/api'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

export type LedgerEntry = {
  id: number
  kind: string
  amount: string
  held_delta: string
  balance_after: string
  held_after: string
  task_id: string
  reference: string
  created_at: number
}
export type PrepaidTask = {
  id: string
  model: string
  status: string
  hold: string
  charge: string
  total_tokens: number
  price_id: number
  video_url?: string
  created_at: number
}
export type ModelPrice = {
  id: number
  model: string
  sale_per_million: string
  reserve_tokens: number
}
export type KeyLimit = {
  token_id: number
  limit: string
  spent: string
  held: string
}
export type PrepaidAccount = {
  enabled: boolean
  wallet?: {
    user_id: number
    balance: string
    held: string
    spent: string
    frozen: boolean
    test_only: boolean
  }
  available?: string
  prices?: ModelPrice[]
  entries?: LedgerEntry[]
  tasks?: PrepaidTask[]
  key_limits?: KeyLimit[]
  period_credit?: string
  period_spent?: string
  entry_count?: number
}
export type Customer = {
  user_id: number
  username: string
  display_name: string
  balance: string
  held: string
  frozen: boolean
}
export type Action = {
  path: string
  method?: 'post' | 'put'
  body: Record<string, unknown>
  title: string
  detail: string
}

export async function getAccount(
  userId?: number,
  month = ''
): Promise<PrepaidAccount> {
  const path = userId ? `/admin/accounts/${userId}` : '/self'
  return requireServerSuccess(
    (
      await api.get(
        `/api/keyportal${path}${month ? `?month=${encodeURIComponent(month)}` : ''}`
      )
    ).data
  ).data as PrepaidAccount
}
export function usePrepaidAccount() {
  const user = useAuthStore((s) => s.auth.user)
  return useQuery({
    queryKey: ['prepaid', user?.id, 'self'],
    queryFn: () => getAccount(),
    enabled: Boolean(user),
    retry: false,
  })
}
export async function getCustomers(): Promise<Customer[]> {
  return requireServerSuccess(
    (await api.get('/api/keyportal/admin/accounts')).data
  ).data as Customer[]
}
export async function performAction(action: Action): Promise<{ key?: string }> {
  if (action.path === 'create-key') {
    const name = String(action.body.name)
    let row = requireServerSuccess(
      await getApiKeys({ size: 100 })
    ).data?.items.find((item) => item.name === name)
    if (!row) {
      requireServerSuccess(
        await createApiKey({
          name,
          expired_time: -1,
          remain_quota: 0,
          unlimited_quota: true,
          model_limits_enabled: true,
          model_limits: [
            'cdance2.5-0807',
            'cdance2.0-0807',
            'cdance2.0-fast-0807',
            'cdance2.0-mini-0807',
          ].join(','),
          group: '',
          allow_ips: '',
          cross_group_retry: false,
          allow_user_quota_query: true,
          auto_groups: [],
        })
      )
      row = requireServerSuccess(
        await getApiKeys({ size: 100 })
      ).data?.items.find((item) => item.name === name)
    }
    if (!row) throw new Error('Unable to find the created Key')
    requireServerSuccess(
      (
        await api.put(
          '/api/keyportal/keys/limit',
          { token_id: row.id, limit: action.body.limit },
          { headers: { 'X-KeyPortal-Request': '1' } }
        )
      ).data
    )
    return requireServerSuccess(await fetchTokenKey(row.id)).data ?? {}
  }
  if (action.path === 'key-status') {
    requireServerSuccess(
      await updateApiKeyStatus(
        Number(action.body.id),
        Number(action.body.status)
      )
    )
    return {}
  }
  const method = action.method ?? 'post'
  requireServerSuccess(
    (
      await api[method](`/api/keyportal${action.path}`, action.body, {
        headers: { 'X-KeyPortal-Request': '1' },
      })
    ).data
  )
  return {}
}
