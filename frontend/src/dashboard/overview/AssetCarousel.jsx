import React, { useEffect, useLayoutEffect, useRef } from 'react'
import { ShieldCheckIcon } from '@heroicons/react/24/outline'

function nearestSlide(track) {
  return Math.min(track.children.length - 1, Math.max(0, Math.round(track.scrollLeft / track.clientWidth)))
}

function scrollToSlide(track, index) {
  const slide = track.children[index]
  if (!slide) return
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  track.scrollTo({ left: slide.offsetLeft, behavior: reducedMotion ? 'auto' : 'smooth' })
}

export default function AssetCarousel({ slides, activeIndex, onSelect }) {
  const track = useRef(null)
  const drag = useRef(null)
  const scrollTimer = useRef(null)
  const canSwipe = slides.length > 1

  useLayoutEffect(() => {
    const slider = track.current
    const slide = slider.children[activeIndex]
    if (Math.abs(slider.scrollLeft - slide.offsetLeft) > 2) slider.scrollLeft = slide.offsetLeft
  }, [activeIndex, slides.length])

  useEffect(() => () => clearTimeout(scrollTimer.current), [slides, onSelect])

  function settleScroll(slider) {
    clearTimeout(scrollTimer.current)
    scrollTimer.current = setTimeout(() => onSelect(nearestSlide(slider)), 120)
  }

  function startDrag(event) {
    if (!canSwipe || event.pointerType !== 'mouse' || event.button !== 0) return
    const slider = event.currentTarget
    clearTimeout(scrollTimer.current)
    drag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      left: slider.scrollLeft,
      index: nearestSlide(slider),
    }
    slider.dataset.dragging = 'true'
    slider.setPointerCapture(event.pointerId)
  }

  function moveDrag(event) {
    const start = drag.current
    if (start?.pointerId !== event.pointerId) return
    event.currentTarget.scrollLeft = start.left + start.x - event.clientX
  }

  function finishDrag(event) {
    const start = drag.current
    if (start?.pointerId !== event.pointerId) return
    const slider = event.currentTarget
    const distance = start.x - event.clientX
    const threshold = Math.min(72, slider.clientWidth / 4)
    const nextIndex = event.type === 'pointerup' && Math.abs(distance) >= threshold
      ? Math.max(0, Math.min(slides.length - 1, start.index + Math.sign(distance)))
      : start.index

    drag.current = null
    delete slider.dataset.dragging
    scrollToSlide(slider, nextIndex)
    settleScroll(slider)
  }

  function handleKeyDown(event) {
    const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!direction) return
    event.preventDefault()
    scrollToSlide(event.currentTarget, activeIndex + direction)
  }

  return (
    <div>
      <div
        className="hs-asset-carousel"
        ref={track}
        role="region"
        aria-label="Asset overview slides"
        aria-describedby={canSwipe ? 'asset-slide-navigation' : undefined}
        tabIndex={canSwipe ? 0 : undefined}
        onKeyDown={canSwipe ? handleKeyDown : undefined}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onLostPointerCapture={finishDrag}
        onScroll={event => {
          if (canSwipe && !drag.current) settleScroll(event.currentTarget)
        }}
      >
        {slides.map(slide => (
          <div className="hs-asset-slide" key={slide.key}>
            <ShieldCheckIcon aria-hidden="true" />
            <div>
              <strong>{slide.name}</strong>
              <p>{slide.description}</p>
            </div>
          </div>
        ))}
      </div>
      {canSwipe && <>
        <p className="hs-slide-position" role="status">{slides[activeIndex].name} · {activeIndex + 1} of {slides.length}</p>
        <p id="asset-slide-navigation" className="hs-slide-position">Drag the card, swipe, or focus it and use the arrow keys.</p>
      </>}
    </div>
  )
}
