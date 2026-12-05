import React, { useLayoutEffect, useRef } from 'react'
import { attachRail } from './railMotion'
import { ShieldCheckIcon, BoltIcon } from '@heroicons/react/24/outline'
import './rails.css'

export default function WorkspaceRail({ title, children }) {
  const ref = useRef(null)
  useLayoutEffect(() => attachRail(ref.current), [])
  const defense = title === 'Defense'
  const Icon = defense ? ShieldCheckIcon : BoltIcon
  return (
    <nav
      ref={ref}
      className={'workspace-rail ' + (defense ? 'rail-defense' : 'rail-offensive')}
      aria-label={title}
    >
      <button type="button" data-rail-toggle aria-label={title + ' navigation'} aria-expanded="false">
        <span className="rail-emblem">
          <Icon aria-hidden="true" />
          <small aria-hidden="true">{title}</small>
        </span>
        <span className="rail-word">{title}</span>
      </button>
      <div className="rail-items">{children}</div>
    </nav>
  )
}
