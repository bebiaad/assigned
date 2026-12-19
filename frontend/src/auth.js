import { apiUrl } from './apiBase.js'

export class AuthError extends Error {
  constructor(status, error) {
    super(error?.message)
    this.status = status
    this.code = error?.code
    this.details = Array.isArray(error?.details) ? error.details : []
  }
}

export async function authRequest(action, { fields, csrfToken, signal } = {}) {
  const headers = { Accept: 'application/json' }
  if (fields) headers['Content-Type'] = 'application/json'
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken

  const response = await fetch(apiUrl(`/api/v1/auth/${action}`), {
    method: action === 'me' ? 'GET' : 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers,
    body: fields ? JSON.stringify(fields) : undefined,
    signal,
  })
  if (action === 'logout' && response.status === 204) return

  const payload = await response.json().catch(() => null)
  if (!response.ok) throw new AuthError(response.status, payload?.error)

  if (typeof payload?.user?.email !== 'string' || !payload?.csrfToken ||
      typeof payload.csrfToken !== 'string' || action === 'logout') {
    throw new Error('Unexpected session response')
  }
  return payload
}

export function requestMessage(error, fallback) {
  if (error.status === 429) return 'Too many attempts. Try again later.'
  if (error.status === 503) return 'The service is temporarily unavailable. Try again shortly.'
  return fallback
}
