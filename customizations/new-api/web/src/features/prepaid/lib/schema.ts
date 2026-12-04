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
import { z } from 'zod'

export const moneyInput = z
  .string()
  .regex(
    /^(0|[1-9]\d{0,25})(\.\d{1,12})?$/,
    'Enter a nonnegative amount with at most 12 decimal places'
  )
export const creditSchema = z.object({
  user_id: z.string().regex(/^[1-9]\d*$/),
  amount: moneyInput,
  reference: z
    .string()
    .regex(
      /^[A-Za-z0-9][A-Za-z0-9_.:/-]{7,119}$/,
      'Enter a stable receipt reference of 8 to 120 characters'
    ),
})
export const keySchema = z.object({
  name: z.string().trim().min(1).max(30),
  limit: moneyInput,
})
export const limitSchema = z.object({
  token_id: z.string().regex(/^[1-9]\d*$/),
  limit: moneyInput,
})
export const priceSchema = z.object({
  model: z.enum([
    'cdance2.5-0807',
    'cdance2.0-0807',
    'cdance2.0-fast-0807',
    'cdance2.0-mini-0807',
  ]),
  cost_per_million: moneyInput,
  sale_per_million: moneyInput,
  evidence: z.string().trim().min(8).max(1000),
})
// Preserve every stored decimal; native quota/currency helpers take Numbers
// and cannot represent this ledger's 12-place values without precision loss.
export function cny(value: string | undefined): string {
  if (!value) return '—'
  const [whole, fraction = ''] = value.split('.')
  const decimals = fraction.replace(/0+$/, '').padEnd(2, '0')
  return `¥${whole}.${decimals}`
}
