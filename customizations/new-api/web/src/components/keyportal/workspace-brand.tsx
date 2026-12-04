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

import { ZhongshuWordmark } from './zhongshu-wordmark'

export function WorkspaceBrand() {
  const { t } = useTranslation()
  return (
    <Link
      to='/dashboard/$section'
      params={{ section: 'overview' }}
      className='workspace-brand'
      aria-label={t('Model service workspace')}
    >
      <ZhongshuWordmark />
      <span className='workspace-brand-label'>
        {t('Model service platform')}
      </span>
      <span className='workspace-brand-compact' aria-hidden='true'>
        K
      </span>
    </Link>
  )
}

export function WorkspaceAttribution() {
  return (
    <footer className='workspace-attribution'>
      <span>KeyPortal</span>
      <span>
        Powered by{' '}
        <a
          href='https://github.com/QuantumNous/new-api'
          target='_blank'
          rel='noopener noreferrer'
        >
          New API
        </a>{' '}
        · QuantumNous
      </span>
      <span>Frontend design and development by New API contributors.</span>
    </footer>
  )
}
