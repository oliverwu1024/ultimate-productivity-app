import { useState } from 'react'

/** Read ?token= once, then scrub it from the address bar (history.replaceState)
 *  so the one-time token doesn't linger in history, screenshots or Referer. */
export function useOneTimeToken(cleanPath: string): string {
  const [token] = useState(() => {
    const tok = new URLSearchParams(window.location.search).get('token') ?? ''
    if (tok) window.history.replaceState(window.history.state, '', cleanPath)
    return tok
  })
  return token
}
