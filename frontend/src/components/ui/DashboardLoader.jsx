import React from 'react'
import './DashboardLoader.css'

const grains = [-10, 8, -5, 5, 0]

function HavoSecMark() {
  return <div className="dashboard-loader-mark">
    <span className="dashboard-loader-left" />
    <span className="dashboard-loader-bridge" />
    <span className="dashboard-loader-right" />
  </div>
}

function PixelHourglass() {
  return <div className="dashboard-loader-hourglass">
    <div className="dashboard-loader-glass" />
    <div className="dashboard-loader-sand" />
    {grains.map((drift, index) => (
      <span key={drift} className="dashboard-loader-grain"
        style={{ '--grain-delay': `${index * 130}ms`, '--grain-drift': `${drift}px` }} />
    ))}
    <div className="dashboard-loader-collection"><HavoSecMark /></div>
  </div>
}

export default function DashboardLoader({ label, variant = 'standard', fullPage = false }) {
  return (
    <div
      className={`dashboard-loader dashboard-loader--${variant}${fullPage ? ' dashboard-loader--page' : ''}`}
      role="status"
    >
      <div className="dashboard-loader-art" aria-hidden="true">
        {variant === 'report' ? <PixelHourglass /> : <HavoSecMark />}
      </div>
      <span>{label}</span>
    </div>
  )
}
