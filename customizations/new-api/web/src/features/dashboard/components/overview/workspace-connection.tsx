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
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'

import { WorkspacePanel } from './workspace-panel'

export function WorkspaceConnection(props: { model?: string; origin: string }) {
  const { t } = useTranslation()
  const base = `${props.origin}/v1`
  const example = [
    `curl -X POST '${base}/contents/generations/tasks' \\`,
    '  -H "Authorization: Bearer $KEYPORTAL_API_KEY" \\',
    "  -H 'Content-Type: application/json' \\",
    "  -d '{",
    `    "model": "${props.model || 'YOUR_VIDEO_MODEL'}",`,
    '    "content": [{"type":"text","text":"A red ceramic cup sits on a wooden table in soft daylight."}],',
    '    "duration": 5, "resolution": "720p", "generate_audio": false',
    "  }'",
  ].join('\n')
  return (
    <WorkspacePanel
      title={t('API connection')}
      action={
        <Button variant='outline' size='sm' render={<Link to='/keys' />}>
          {t('Manage API keys')}
        </Button>
      }
    >
      <div className='workspace-api-grid'>
        <div>
          <p className='workspace-subtitle'>Base URL</p>
          <div className='workspace-api-address'>
            <code>{base}</code>
            <CopyButton value={base} aria-label={t('Copy Base URL')} />
          </div>
          <ol className='workspace-api-steps'>
            <li>{t('Create a platform API key in API Keys.')}</li>
            <li>{t('Submit a video task with an available model ID.')}</li>
            <li>{t('Use the returned task ID to query its status.')}</li>
          </ol>
          <p className='workspace-subtitle'>
            {t('Query endpoint')}:<br />
            <code>GET /contents/generations/tasks/&#123;id&#125;</code>
          </p>
        </div>
        <div>
          <div className='workspace-code-heading'>
            <span>{t('Video task example')} · cURL</span>
            <CopyButton
              value={example}
              aria-label={t('Copy video task example')}
            />
          </div>
          <pre className='workspace-code'>
            <code>{example}</code>
          </pre>
          <p className='workspace-subtitle mt-2'>
            {t(
              'Replace the key placeholder locally. This example does not submit a request.'
            )}
          </p>
        </div>
      </div>
    </WorkspacePanel>
  )
}
