import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { getLoadingSnapshot, subscribeLoading } from '@/shared/lib/loadingProgress'

/** The start screen from public/boot.js, present until the app takes over. */
interface BootScreen {
  progress(percent: number): void
  done(): void
}

declare global {
  interface Window {
    __fitpulseBoot?: BootScreen
  }
}

/** A slow server (a sleeping free instance) must not hide the whole app: the top bar takes over. */
const BOOT_MAX_MS = 10_000
/** Waits shorter than this never show the bar, so quick loads do not flicker. */
const SHOW_DELAY_MS = 150

/**
 * The share of loading tasks that has settled, in percent: on the start screen while the app first
 * loads, then in a thin bar along the top of the page.
 */
export function LoadingIndicator() {
  const { total, done } = useSyncExternalStore(subscribeLoading, getLoadingSnapshot)
  const busy = total > 0
  const ratio = busy ? done / total : 1
  const [booting, setBooting] = useState(() => Boolean(window.__fitpulseBoot))

  useEffect(() => {
    const boot = window.__fitpulseBoot
    if (!booting || !boot) return
    // The script download took the first part of the scale; the app's own tasks fill the rest
    if (busy) return boot.progress(35 + ratio * 60)
    // A short pause: the next task (the page after its data, say) often starts right away
    const id = window.setTimeout(() => {
      boot.done()
      setBooting(false)
    }, 50)
    return () => clearTimeout(id)
  }, [booting, busy, ratio])

  useEffect(() => {
    if (!booting) return
    const id = window.setTimeout(() => {
      window.__fitpulseBoot?.done()
      setBooting(false)
    }, BOOT_MAX_MS)
    return () => clearTimeout(id)
  }, [booting])

  return booting ? null : <TopProgressBar busy={busy} ratio={ratio} />
}

function TopProgressBar({ busy, ratio }: { busy: boolean; ratio: number }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const labelRef = useRef<HTMLSpanElement>(null)
  const live = useRef({ busy, ratio })
  const update = useRef(() => {})

  // Animated outside React: one frame loop writes the width and the number straight to the DOM
  useEffect(() => {
    const root = rootRef.current
    const bar = barRef.current
    const label = labelRef.current
    if (!root || !bar || !label) return
    let value = 0
    let startedAt = 0
    let frame = 0
    let running = false
    let showTimer = 0
    let hideTimer = 0

    const paint = () => {
      bar.style.transform = `scaleX(${value / 100})`
      label.textContent = `${Math.round(value)}%`
      label.style.left = `clamp(3.5rem, calc(${value}% - 0.5rem), 100%)`
    }
    const restart = () => {
      value = 0
      startedAt = performance.now()
      paint()
    }
    const tick = (now: number) => {
      const { busy, ratio } = live.current
      // Creeps forward on its own, so a single long task still shows movement, but never reaches the end
      const creep = 90 * (1 - Math.exp(-(now - startedAt) / 2000))
      const target = busy ? Math.min(95, Math.max(ratio * 100, creep)) : 100
      value += (target - value) * (busy ? 0.1 : 0.3)
      if (!busy && value > 99.5) value = 100
      paint()
      if (value < 100) {
        frame = requestAnimationFrame(tick)
        return
      }
      running = false
      hideTimer = window.setTimeout(() => (root.dataset.state = 'hidden'), 250)
    }
    const run = () => {
      if (running) return
      running = true
      frame = requestAnimationFrame(tick)
    }

    update.current = () => {
      if (live.current.busy) {
        clearTimeout(hideTimer)
        if (root.dataset.state === 'shown') {
          if (value === 100) restart()
          run()
        } else if (!showTimer) {
          showTimer = window.setTimeout(() => {
            showTimer = 0
            if (!live.current.busy) return
            restart()
            root.dataset.state = 'shown'
            run()
          }, SHOW_DELAY_MS)
        }
      } else {
        clearTimeout(showTimer)
        showTimer = 0
        if (root.dataset.state === 'shown') run()
      }
    }
    update.current()

    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(showTimer)
      clearTimeout(hideTimer)
    }
  }, [])

  useEffect(() => {
    live.current = { busy, ratio }
    update.current()
  }, [busy, ratio])

  return (
    <div
      ref={rootRef}
      data-state="hidden"
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-[100] transition-opacity duration-300 data-[state=hidden]:opacity-0"
    >
      <div ref={barRef} style={{ transform: 'scaleX(0)' }} className="h-[3px] origin-left rounded-r-full bg-accent shadow-[0_0_12px_var(--accent)]" />
      <span
        ref={labelRef}
        className="absolute top-2 -translate-x-full rounded-full border border-line bg-surface px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-accent shadow-sm"
      >
        0%
      </span>
    </div>
  )
}
