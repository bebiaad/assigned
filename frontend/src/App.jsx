import { useEffect, useRef, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import AuthForm from './AuthForm.jsx'
import { authRequest, requestMessage } from './auth.js'

function SignedIn({ session, onSignedOut }) {
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const heading = useRef(null)

  useEffect(() => {
    document.title = 'Signed in | Assigned'
    heading.current.focus()
  }, [])

  async function signOut() {
    if (pending) return
    setPending(true)
    setMessage('')
    try {
      await authRequest('logout', { csrfToken: session.csrfToken })
      onSignedOut()
    } catch (error) {
      if (error.status === 401 || (error.status === 403 && error.code === 'CSRF_FAILED')) {
        onSignedOut()
      } else {
        setMessage(requestMessage(error, 'Could not sign out. Try again.'))
      }
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="session-panel">
      <h1 className="session-email" tabIndex={-1} ref={heading}>{session.user.email}</h1>
      {message && <p className="request-error" role="alert">{message}</p>}
      <button className="primary" type="button" aria-disabled={pending} onClick={signOut}>
        {pending ? 'Signing out…' : 'Sign out'}
      </button>
      <span className="visually-hidden" role="status">{pending && 'Signing out…'}</span>
    </main>
  )
}

export default function App() {
  const [session, setSession] = useState(null)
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
        <Route path="/workspaces" element={session
          ? <SignedIn session={session} onSignedOut={() => setSession(null)} />
          : <Navigate to="/login" replace />}
        />
        <Route path="*" element={<Navigate to={session ? '/workspaces' : '/login'} replace />} />
      </Routes>
    </BrowserRouter>
  )
}
