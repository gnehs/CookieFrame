import { useSyncExternalStore } from 'react'

export type Scheme = 'system' | 'light' | 'dark'

/** Also read by the inline script in index.html, which sets the class before the first paint. */
const KEY = 'theme'
const listeners = new Set<() => void>()
const systemDark = matchMedia('(prefers-color-scheme: dark)')

const getScheme = (): Scheme => {
  const v = localStorage.getItem(KEY)
  return v === 'light' || v === 'dark' ? v : 'system'
}
const isDark = () => getScheme() === 'dark' || (getScheme() === 'system' && systemDark.matches)

function apply() {
  document.documentElement.classList.toggle('dark', isDark())
  for (const l of listeners) l()
}
systemDark.addEventListener('change', apply)
window.addEventListener('storage', (e) => {
  if (e.key === KEY) apply()
})

export function setScheme(s: Scheme) {
  if (s === 'system') localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, s)
  apply()
}

const subscribe = (cb: () => void) => (listeners.add(cb), () => void listeners.delete(cb))
export const useScheme = () => useSyncExternalStore(subscribe, getScheme)
export const useIsDark = () => useSyncExternalStore(subscribe, isDark)
