import React from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import {
  ShieldCheckIcon,
  ListBulletIcon,
  EyeIcon,
  CalendarIcon,
  BeakerIcon,
  ClipboardDocumentCheckIcon,
} from '@heroicons/react/24/outline'
import WorkspaceRail from '../src/dashboard/workspace/WorkspaceRail'

const groups = [
  [
    'Defense',
    [
      ['Findings', ShieldCheckIcon],
      ['Logs', ListBulletIcon],
      ['Watch', EyeIcon],
    ],
  ],
  [
    'Offensive',
    [
      ['Plans', CalendarIcon],
      ['Exercises', BeakerIcon],
      ['Results', ClipboardDocumentCheckIcon],
    ],
  ],
]
const railRoot = createRoot(document.querySelector('#floating-rails'))
flushSync(() =>
  railRoot.render(
    groups.map(([title, items]) => (
      <WorkspaceRail key={title} title={title}>
        {items.map(([name, Icon]) => (
          <button key={name} className="rail-item" title={name} data-tab={name}>
            <span className="rail-icon">
              <Icon aria-hidden="true" />
            </span>
            <span className="rail-word">{name}</span>
          </button>
        ))}
      </WorkspaceRail>
    )),
  ),
)
const demo = document.createElement('script')
demo.type = 'module'
demo.src = '/design-preview/floating.js'
document.body.append(demo)
