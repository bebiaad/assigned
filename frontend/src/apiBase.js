export function apiUrl(path) {
  const configured = import.meta.env.VITE_API_BASE_URL
  const base = typeof configured === 'string' ? configured.trim().replace(/\/$/, '') : ''
  return base + path
}
