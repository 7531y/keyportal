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
import type { ReactNode } from 'react'

import { Card } from '@/components/ui/card'

// Matches the existing Zhongshu workspace card composition: heading, actions, body.
export function WorkspacePanel(props: {
  title: string
  action?: ReactNode
  children: ReactNode
  bodyClassName?: string
}) {
  return (
    <Card className='workspace-panel'>
      <div className='workspace-panel-header'>
        <h3>{props.title}</h3>
        {props.action}
      </div>
      <div className={props.bodyClassName ?? 'workspace-panel-body'}>
        {props.children}
      </div>
    </Card>
  )
}
