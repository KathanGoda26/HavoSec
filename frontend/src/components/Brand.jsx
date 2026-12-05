import React from 'react'

export default function Brand({ labelClassName }) {
  return (
    <span className="havosec-brand">
      <img src="/havosec-mark.svg" width="34" height="34" alt="" />
      <span className={labelClassName}>HavoSec</span>
    </span>
  )
}
