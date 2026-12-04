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
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import type { ReactNode } from 'react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { TaskLog } from '@/features/usage-logs/types'
import zh from '@/i18n/locales/zh.json'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

import { KeyPortalOverview } from '../keyportal-overview'
import { WorkspaceConnection } from '../workspace-connection'
import { WorkspaceTasks } from '../workspace-tasks'

const task: TaskLog = {
  id: 1,
  user_id: 42,
  task_id: 'task_customer_42',
  platform: 'ctyun-preview',
  action: 'text_to_video',
  channel_id: 2,
  group: 'default',
  quota: 500,
  submit_time: 1794446400,
  status: 'SUCCESS',
  properties: { origin_model_name: 'cdance2.0-fast-0807' },
}
let clients: QueryClient[] = []
let quota = 997000
let failTasks = false
let availableModels = ['cdance2.0-fast-0807']
let accountGroup = 'default'

beforeEach(() => {
  localStorage.clear()
  quota = 997000
  failTasks = false
  availableModels = ['cdance2.0-fast-0807']
  accountGroup = 'default'
  useAuthStore
    .getState()
    .auth.setUser({ id: 42, username: 'client42', role: 1 })
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    let data: unknown
    if (url === '/api/keyportal/self') {
      data = { enabled: false }
    } else if (url === '/api/status') {
      data = { version: 'v1-keyportal-local', register_enabled: false }
    } else if (url === '/api/user/self') {
      data = {
        id: 42,
        username: 'client42',
        role: 1,
        group: accountGroup,
        quota,
        used_quota: 3000,
        request_count: 6,
      }
    } else if (url === '/api/user/models') data = availableModels
    else if (url.startsWith('/api/task/self?')) {
      if (failTasks) {
        return { data: { success: false, message: 'Tasks unavailable' } }
      }
      data = { items: [task], total: 1 }
    } else throw new Error(`Unexpected request path: ${url}`)
    return { data: { success: true, data } }
  })
})

afterEach(() => {
  clients.forEach((client) => client.clear())
  clients = []
  useAuthStore.getState().auth.reset()
  localStorage.clear()
})

async function renderWorkspace(content: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  clients.push(client)
  const route = createRootRoute({ component: () => content })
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

it('shows actual account values and only requests the signed-in customer task endpoint', async () => {
  await renderWorkspace(<KeyPortalOverview />)
  expect(await screen.findByText('client42', { exact: false })).toBeVisible()
  expect(
    await screen.findByText('cdance2.0-fast-0807', {
      selector: '.workspace-task-model',
    })
  ).toBeVisible()
  expect(screen.getByText('Success')).toBeVisible()
  expect(screen.getByText('Local preview')).toBeVisible()
  expect(api.get).toHaveBeenCalledWith(
    expect.stringMatching(/^\/api\/task\/self\?/)
  )
  expect(api.get).not.toHaveBeenCalledWith(
    expect.stringMatching(/^\/api\/task\?/)
  )
  const summary = screen.getByRole('region', { name: 'Account usage summary' })
  expect(within(summary).getByText('6')).toBeVisible()
  expect(within(summary).getByText('1')).toBeVisible()
})

it('labels live pilot tasks without calling them simulated or verified currency', async () => {
  accountGroup = 'kp-live-pilot'
  await renderWorkspace(<KeyPortalOverview />)
  expect(await screen.findByText('Live pilot records')).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent(
    'This account contains real provider tasks. Quota is a test unit, not a verified fee.'
  )
  expect(
    screen.queryByText(
      'Records are simulated. The live upstream is not connected.'
    )
  ).not.toBeInTheDocument()
})

it('refreshes account values from the server when Refresh is clicked', async () => {
  const user = userEvent.setup()
  await renderWorkspace(<KeyPortalOverview />)
  const refresh = await screen.findByRole('button', { name: 'Refresh' })
  await waitFor(() => expect(refresh).toBeEnabled())
  const previous = screen
    .getByText('Available quota')
    .closest('[data-slot="card"]')?.textContent
  quota = 500000
  await user.click(refresh)
  await waitFor(() =>
    expect(
      screen.getByText('Available quota').closest('[data-slot="card"]')
        ?.textContent
    ).not.toBe(previous)
  )
})

it('shows an explicit task error and recovers through the retry action', async () => {
  failTasks = true
  const user = userEvent.setup()
  await renderWorkspace(<KeyPortalOverview />)
  expect(await screen.findByText('Unable to load tasks')).toBeVisible()
  failTasks = false
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('Success')).toBeVisible()
})

it('does not invent available models for an unassigned account', async () => {
  availableModels = []
  await renderWorkspace(<KeyPortalOverview />)
  expect(
    await screen.findByText('No models are assigned to this account.')
  ).toBeVisible()
  expect(screen.getByText('YOUR_VIDEO_MODEL', { exact: false })).toBeVisible()
})

it('renders the empty task state without fabricated successful records', () => {
  render(<WorkspaceTasks tasks={[]} />)
  expect(
    screen.getByText(
      'No video tasks yet. Submitted API tasks will appear here.'
    )
  ).toBeVisible()
  expect(screen.queryByText('Success')).not.toBeInTheDocument()
})

it('preserves unknown task status instead of presenting it as success', () => {
  render(<WorkspaceTasks tasks={[{ ...task, status: 'NOT_RECOGNIZED' }]} />)
  expect(screen.getByText('Unknown')).toBeVisible()
  expect(screen.queryByText('Success')).not.toBeInTheDocument()
})

it('copies a video task request with a placeholder key without submitting it', async () => {
  const user = userEvent.setup()
  await renderWorkspace(
    <WorkspaceConnection
      origin='http://127.0.0.1:5400'
      model='cdance2.0-fast-0807'
    />
  )
  await user.click(
    screen.getByRole('button', { name: 'Copy video task example' })
  )
  const copied = await navigator.clipboard.readText()
  expect(copied).toContain('/v1/contents/generations/tasks')
  expect(copied).toContain('$KEYPORTAL_API_KEY')
  expect(copied).toContain('cdance2.0-fast-0807')
  expect(copied).not.toContain('chat/completions')
  expect(api.get).not.toHaveBeenCalled()
})

it('loads the real Chinese resource namespace and responds to language changes', async () => {
  const i18n = createInstance()
  await i18n.init({
    lng: 'zhCN',
    fallbackLng: 'en',
    resources: { zhCN: zh, en: { translation: {} } },
  })
  await renderWorkspace(
    <I18nextProvider i18n={i18n}>
      <WorkspaceConnection
        origin='http://127.0.0.1:5400'
        model='cdance2.0-fast-0807'
      />
    </I18nextProvider>
  )
  expect(
    await screen.findByRole('button', { name: '复制接口地址' })
  ).toBeVisible()
  await act(async () => {
    await i18n.changeLanguage('en')
  })
  expect(screen.getByRole('button', { name: 'Copy Base URL' })).toBeVisible()
})
