import { useCallback, useEffect, useState } from 'react'
import { apiUrl } from './apiBase.js'
import { AuthError } from './auth.js'

export function resourceUrl(path, resourceId) {
  return path + '/resources/' + encodeURIComponent(resourceId)
}

export async function workspaceRequest(path, { method = 'GET', body, csrfToken, signal } = {}) {
  const headers = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (['POST', 'PATCH', 'DELETE'].includes(method)) headers['X-CSRF-Token'] = csrfToken
  const res = await fetch(apiUrl('/api/v1' + path), {
    method, headers, credentials: 'include', cache: 'no-store', signal,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (res.status === 204) return
  const payload = await res.json().catch(() => null)
  if (!res.ok) throw new AuthError(res.status, payload?.error)
  if (!payload) throw new Error('Unexpected API response.')
  return payload
}

export function useWorkspaceData(path, request) {
  const [result, setResult] = useState(null)
  const [revision, setRevision] = useState(0)
  const reload = useCallback(() => setRevision((current) => current + 1), [])

  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    request(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ path, revision, data })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ path, revision, error })
      })
    return () => controller.abort()
  }, [path, request, revision])

  const current = result?.path === path ? result : null
  const settled = current?.revision === revision
  return { data: current?.data, error: settled ? current?.error : undefined, loading: !settled && !current?.data, reload }
}

export function nameFrom(fields) {
  const name = fields.get('name').trim()
  if (!name) throw new Error('Enter a name.')
  return name
}

export function useClassifications(path, request) {
  const collections = useWorkspaceData(path && path + '/collections', request)
  const tags = useWorkspaceData(path && path + '/tags', request)
  return { collections, tags }
}
