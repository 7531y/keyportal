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
import { api } from '@/lib/api'
import { requireServerSuccess } from '@/lib/server-error-message'

import type { PrepaidTask } from './api'

export type ReconciliationCommand = {
  task_id: string
  operation: 'hold' | 'bind' | 'settle' | 'adjust'
  upstream_id: string
  reference: string
  evidence: string
  outcome?: 'failed' | 'succeeded'
  charge_cny?: string
  cost_cny?: string
  total_tokens?: number
  expected_state?: string
}
export type ReconciliationPreview = {
  task_id: string
  user_id: number
  username: string
  model: string
  token_id: number
  expected_state: string
  before_status: string
  after_status: string
  before_charge: string
  after_charge: string
  before_cost: string
  after_cost: string
  balance_before: string
  balance_after: string
  held_before: string
  held_after: string
  balance_delta: string
  held_delta: string
  upstream_id: string
  frozen: boolean
  test_only: boolean
}
export type ReconciliationAudit = {
  id: number
  reference: string
  actor_id: number
  operation: string
  evidence: string
  before_charge: string
  after_charge: string
  before_cost: string
  after_cost: string
  balance_delta: string
  created_at: number
}
export type ReconciliationTask = {
  task: PrepaidTask & { cost: string; settled: boolean }
  upstream_id: string
  customer: { id: number; username: string; display_name: string }
  history: ReconciliationAudit[]
}
export async function getReconciliationTask(
  id: string
): Promise<ReconciliationTask> {
  return requireServerSuccess(
    (
      await api.get(
        `/api/keyportal/admin/reconciliation/tasks/${encodeURIComponent(id)}`
      )
    ).data
  ).data as ReconciliationTask
}
export async function previewReconciliation(
  cmd: ReconciliationCommand
): Promise<ReconciliationPreview> {
  return requireServerSuccess(
    (
      await api.post('/api/keyportal/admin/reconciliation/preview', cmd, {
        headers: { 'X-KeyPortal-Request': '1' },
      })
    ).data
  ).data as ReconciliationPreview
}
export async function applyReconciliation(
  cmd: ReconciliationCommand
): Promise<ReconciliationAudit> {
  return requireServerSuccess(
    (
      await api.post('/api/keyportal/admin/reconciliation/apply', cmd, {
        headers: { 'X-KeyPortal-Request': '1' },
      })
    ).data
  ).data as ReconciliationAudit
}
