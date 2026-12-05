import React from 'react'
import { Link } from 'react-router-dom'
import Brand from '@/components/Brand'
import './account.css'

export default function AccountPanel({ title, description, children }) {
  return (
    <section className="account-screen">
      <article className="account-panel">
        <Link className="account-brand" to="/" aria-label="HavoSec home">
          <Brand />
        </Link>
        <header><h1>{title}</h1>{description && <p>{description}</p>}</header>
        {children}
      </article>
    </section>
  )
}
