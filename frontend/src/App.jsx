import { useCallback, useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import AuthForm from './AuthForm.jsx'
import { authRequest } from './auth.js'
import Workspaces from './Workspaces.jsx'

export default function App() {
  const [session, setSession] = useState(null)
  const onSignedOut = useCallback(() => setSession(null), [])
  const [check, setCheck] = useState({ attempt: 0, phase: 'loading' })

  useEffect(() => {
    const controller = new AbortController()

    async function restoreSession() {
      try {
        const restored = await authRequest('me', { signal: controller.signal })
        if (controller.signal.aborted) return
        setSession(restored)
        setCheck((current) => ({ ...current, phase: 'ready' }))
      } catch (error) {
        if (controller.signal.aborted) return
        setCheck((current) => ({ ...current, phase: error.status === 401 ? 'ready' : 'error' }))
      }
    }

    restoreSession()
    return () => controller.abort()
  }, [check.attempt])

  if (check.phase === 'loading') {
    return <main className="session-panel"><p role="status">Checking your session…</p></main>
  }
  if (check.phase === 'error') {
    return (
      <main className="session-panel">
        <h1>Connection problem</h1>
        <p role="alert">Could not check your session.</p>
        <button
          className="primary"
          type="button"
          onClick={() => setCheck({ attempt: check.attempt + 1, phase: 'loading' })}
        >
          Try again
        </button>
      </main>
    )
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={session
          ? <Navigate to="/workspaces" replace />
          : <AuthForm key="login" onSession={setSession} />}
        />
        <Route path="/register" element={session
          ? <Navigate to="/workspaces" replace />
          : <AuthForm key="register" registering onSession={setSession} />}
        />
        <Route path="/workspaces/*" element={session
          ? <Workspaces session={session} onSignedOut={onSignedOut} />
          : <Navigate to="/login" replace />}
        />
        <Route path="*" element={<Navigate to={session ? '/workspaces' : '/login'} replace />} />
      </Routes>
    </BrowserRouter>
  )
}
