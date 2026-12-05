import { gsap } from 'gsap'

// The icon strip remains navigable while labels are clipped.
export function attachRail(rail) {
  const trigger = rail.querySelector('[data-rail-toggle]')
  const labels = rail.querySelectorAll('.rail-word')
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let expanded = false

  function size(open, immediate = false) {
    expanded = open
    trigger.setAttribute('aria-expanded', String(open))
    rail.dataset.expanded = String(open)
    const duration = immediate || motion.matches ? 0 : 0.28
    gsap.to(rail, { width: open ? 188 : 66, duration, ease: 'power3.out', overwrite: true })
    gsap.to(labels, { opacity: open ? 1 : 0, x: open ? 0 : -5, duration, overwrite: true })
  }

  // Only mouse hover opens a rail automatically. Touch uses the explicit button.
  function enter(e) {
    if (e.pointerType === 'mouse') size(true)
  }
  function leave(e) {
    if (e.pointerType === 'mouse' && !rail.querySelector(':focus-visible')) size(false)
  }
  function focus(e) {
    if (e.target.matches(':focus-visible')) size(true)
  }
  function blur(e) {
    if (!rail.contains(e.relatedTarget)) size(false)
  }
  function toggle() {
    size(!expanded)
  }
  function dismiss(e) {
    if (expanded && !rail.contains(e.target)) size(false)
  }
  function key(e) {
    if (e.key === 'Escape') {
      trigger.focus()
      size(false)
    }
  }
  function adjustMotion() {
    size(expanded, true)
  }

  size(false, true)
  const listeners = [
    [rail, 'pointerenter', enter],
    [rail, 'pointerleave', leave],
    [rail, 'focusin', focus],
    [rail, 'focusout', blur],
    [rail, 'keydown', key],
    [trigger, 'click', toggle],
    [document, 'pointerdown', dismiss],
    [motion, 'change', adjustMotion],
  ]
  listeners.forEach(([el, event, fn]) => el.addEventListener(event, fn))
  return () => {
    listeners.forEach(([el, event, fn]) => el.removeEventListener(event, fn))
    gsap.killTweensOf([rail, ...labels])
  }
}
