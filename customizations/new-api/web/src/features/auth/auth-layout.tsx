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

import { WorkspaceAttribution } from '@/components/keyportal/workspace-brand'
import { ZhongshuWordmark } from '@/components/keyportal/zhongshu-wordmark'
import { Skeleton } from '@/components/ui/skeleton'
import { useSystemConfig } from '@/hooks/use-system-config'

type AuthLayoutProps = {
  children: React.ReactNode
}

export function AuthLayout({ children }: AuthLayoutProps) {
  const { t } = useTranslation()
  const { systemName, logo, loading } = useSystemConfig()

  return (
    <div className='keyportal-auth'>
      <aside className='workspace-login-brand'>
        <ZhongshuWordmark />
        <div className='workspace-login-intro'>
          <h2>{t('Model service platform')}</h2>
          <p>{t('One workspace for API access, usage and video tasks.')}</p>
        </div>
        <span className='workspace-login-footnote'>
          {t('Dedicated customer workspace')} · KeyPortal
        </span>
      </aside>
      <div className='workspace-login-main'>
        <div className='workspace-login-form'>
          <Link
            to='/'
            className='workspace-login-system transition-opacity hover:opacity-80'
          >
            <div className='relative h-8 w-8'>
              {loading ? (
                <Skeleton className='absolute inset-0 rounded-full' />
              ) : (
                <img
                  src={logo}
                  alt={t('Logo')}
                  className='h-8 w-8 rounded-full object-cover'
                />
              )}
            </div>
            {loading ? (
              <Skeleton className='h-6 w-24' />
            ) : (
              <h1 className='text-xl font-medium'>{systemName}</h1>
            )}
          </Link>
          <div className='flex w-full flex-col justify-center space-y-2'>
            {children}
          </div>
        </div>
        <WorkspaceAttribution />
      </div>
    </div>
  )
}
