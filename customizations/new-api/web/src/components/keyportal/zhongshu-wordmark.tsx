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
// Reused from XLX-B apps/web/src/ZhongshuWordmark.tsx.
export function ZhongshuWordmark() {
  return (
    <svg
      className='zhongshu-wordmark'
      viewBox='0 0 144 64'
      width='108'
      height='48'
      role='img'
      aria-label='中枢'
      focusable='false'
    >
      <g
        fill='none'
        stroke='currentColor'
        strokeWidth='6'
        strokeLinejoin='miter'
      >
        <path d='M7 18H49V44H7Z' />
        <path d='M60 22H90M76 5V59M74 26L59 47M80 30L91 44' />
        <path d='M138 10H98V54H138M107 21L130 44M130 21L107 44' />
      </g>
      <path
        className='zhongshu-wordmark-axis'
        d='M28 5V59'
        fill='none'
        strokeWidth='7'
      />
    </svg>
  )
}
