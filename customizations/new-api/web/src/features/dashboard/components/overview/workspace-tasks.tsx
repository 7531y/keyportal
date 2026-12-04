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
import { useTranslation } from 'react-i18next'

import {
  StaticDataTable,
  type StaticDataTableColumn,
} from '@/components/data-table'
import { StatusBadge } from '@/components/status-badge'
import { taskStatusMapper } from '@/features/usage-logs/lib/mappers'
import type { TaskLog } from '@/features/usage-logs/types'
import { formatDateTimeStr } from '@/lib/format'

export function WorkspaceTasks(props: { tasks: TaskLog[] }) {
  const { t } = useTranslation()
  const columns: StaticDataTableColumn<TaskLog>[] = [
    {
      id: 'model',
      header: t('Model / task'),
      cell: (task) => (
        <div>
          <div className='workspace-task-model'>
            {task.properties?.origin_model_name || t('Unknown model')}
          </div>
          <div className='workspace-task-id' title={task.task_id}>
            {task.task_id.length > 28
              ? `${task.task_id.slice(0, 25)}…`
              : task.task_id}
          </div>
        </div>
      ),
    },
    {
      id: 'time',
      header: t('Submit Time'),
      cell: (task) => (
        <span className='text-xs whitespace-nowrap'>
          {task.submit_time
            ? formatDateTimeStr(new Date(task.submit_time * 1000))
            : '—'}
        </span>
      ),
    },
    {
      id: 'status',
      header: t('Status'),
      cell: (task) => (
        <StatusBadge
          copyable={false}
          label={t(taskStatusMapper.getLabel(task.status))}
          variant={taskStatusMapper.getVariant(task.status)}
        />
      ),
    },
  ]
  return (
    <StaticDataTable
      columns={columns}
      data={props.tasks}
      getRowKey={(task) => task.task_id}
      emptyContent={t(
        'No video tasks yet. Submitted API tasks will appear here.'
      )}
      tableProps={{ 'aria-label': t('Recent video tasks') }}
    />
  )
}
