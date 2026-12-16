import { useEffect, useState } from 'react'

/**
 * Shows a loading indicator only when a request takes longer than `delayMs` (300 ms per FR-UI-08).
 */
export function useDelayedLoading(loading: boolean, delayMs = 300): boolean {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!loading) {
      setVisible(false)
      return
    }
    const timer = window.setTimeout(() => setVisible(true), delayMs)
    return () => window.clearTimeout(timer)
  }, [loading, delayMs])

  return visible
}
