import { useEffect, useRef, useState } from 'react'
import './spaceTransition.css'

/** Full-screen film used only for the Explore to My Trips navigation. */
export function SpaceTransition({ onComplete }: { onComplete: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const completedRef = useRef(false)
  const [nearEnd, setNearEnd] = useState(false)
  const [exiting, setExiting] = useState(false)
  const [fallback, setFallback] = useState(false)

  useEffect(() => {
    const video = videoRef.current
    if (video === null) return
    let active = true

    const start = () => {
      void video.play().catch(() => {
        if (active) setFallback(true)
      })
    }
    const startTimer = window.setTimeout(() => {
      if (video.paused) setFallback(true)
    }, 2500)

    if (video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) start()
    else video.addEventListener('canplay', start, { once: true })

    const clearStartTimer = () => window.clearTimeout(startTimer)
    video.addEventListener('playing', clearStartTimer)
    return () => {
      active = false
      window.clearTimeout(startTimer)
      video.removeEventListener('canplay', start)
      video.removeEventListener('playing', clearStartTimer)
      video.pause()
    }
  }, [fallback])

  function complete() {
    if (completedRef.current) return
    completedRef.current = true
    onComplete()
  }

  return (
    <div
      aria-hidden="true"
      className={`trip-space-transition${exiting ? ' is-exiting' : ''}${fallback ? ' is-fallback' : ''}`}
      onAnimationEnd={(event) => {
        if (event.target !== event.currentTarget) return
        if (fallback || exiting) complete()
      }}
    >
      {!fallback && (
        <video
          ref={videoRef}
          className="trip-space-video"
          src="/videos/my-trips-journey.mp4"
          autoPlay
          muted
          playsInline
          preload="auto"
          onError={() => setFallback(true)}
          onEnded={() => setExiting(true)}
          onTimeUpdate={(event) => {
            const video = event.currentTarget
            if (video.duration - video.currentTime <= 1.25) setNearEnd(true)
          }}
        />
      )}
      <span className={`trip-space-shade${nearEnd || exiting ? ' is-visible' : ''}`} />
    </div>
  )
}
