import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { authRequest, requestMessage } from './auth.js'
import mark from './assets/assigned-mark.svg'
import lightMark from './assets/assigned-mark-light.svg'
import evidence from './assets/assigned-evidence-links.svg'

const fields = [
  { name: 'email', label: 'Email', type: 'email' },
  { name: 'password', label: 'Password', type: 'password' },
]

function validate({ email, password }, registering) {
  const errors = {}
  if (!email) {
    errors.email = 'Enter your email address.'
  } else if (email.length > 254 || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(email)) {
    errors.email = 'Enter a valid email address.'
  }
  if (!password) {
    errors.password = 'Enter your password.'
  } else if (registering && (password.length < 12 || password.length > 128)) {
    errors.password = 'Use 12 to 128 characters.'
  }
  return errors
}

export default function AuthForm({ registering, onSession }) {
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)
  const heading = useRef(null)
  const form = useRef(null)
  const submission = useRef(false)
  const title = registering ? 'Create your account' : 'Welcome back'
  const action = registering ? 'Create account' : 'Sign in'

  useEffect(() => {
    document.title = registering ? 'Create account | Assigned' : 'Sign in | Assigned'
    heading.current.focus()
  }, [registering])

  useEffect(() => {
    const firstInvalid = fields.find(({ name }) => errors[name])
    if (firstInvalid) form.current.elements.namedItem(firstInvalid.name).focus()
  }, [errors])

  async function submit(event) {
    event.preventDefault()
    if (submission.current) return
    const data = new FormData(event.currentTarget)
    const values = {
      email: data.get('email').trim().toLowerCase(),
      password: data.get('password'),
    }
    const validation = validate(values, registering)
    setMessage('')
    setErrors(validation)
    if (Object.keys(validation).length) return

    submission.current = true
    setPending(true)
    try {
      onSession(await authRequest(registering ? 'register' : 'login', { fields: values }))
    } catch (error) {
      if (registering && error.code === 'EMAIL_IN_USE') {
        setErrors({ email: 'An account with this email already exists.' })
      } else if (registering && error.code === 'VALIDATION_ERROR') {
        const fieldErrors = Object.fromEntries(
          error.details.filter((item) =>
            fields.some(({ name }) => name === item?.field) && typeof item.message === 'string',
          ).map(({ field, message }) => [field, message]),
        )
        setErrors(fieldErrors)
        if (!Object.keys(fieldErrors).length) setMessage('Check your email and password and try again.')
      } else if (!registering && (error.status === 401 || error.code === 'VALIDATION_ERROR')) {
        setMessage('Email or password is incorrect.')
      } else {
        setMessage(requestMessage(error, `Could not ${registering ? 'create your account' : 'sign in'}. Try again.`))
      }
    } finally {
      submission.current = false
      setPending(false)
    }
  }

  return (
    <div className="auth-layout">
      <div className="brand-panel">
        <div className="brand">
          <picture>
            <source media="(max-width: 760px)" srcSet={lightMark} />
            <img src={mark} width="33" height="33" alt="" />
          </picture>
          Assigned
        </div>
        <div className="brand-story">
          <p className="brand-heading">Research,<br />connected.</p>
          <p>A private workspace to collect sources, keep notes, and show how your evidence fits together.</p>
          <img className="evidence" src={evidence} width="502" height="302" alt="" />
        </div>
      </div>
      <main className="auth-panel">
        <div className="auth-content">
          <h1 tabIndex={-1} ref={heading}>{title}</h1>
          <p className="intro">
            {registering ? 'Start a private research workspace.' : 'Sign in to your research workspace.'}
          </p>
          <form noValidate onSubmit={submit} ref={form}>
            {message && <p className="request-error" role="alert">{message}</p>}
            {fields.map(({ name, label, type }) => {
              const hint = registering && name === 'password' && errors[name] !== 'Use 12 to 128 characters.'
              const describedBy = [hint && 'password-hint', errors[name] && `${name}-error`].filter(Boolean).join(' ')
              return (
                <div className="field" key={name}>
                  <label htmlFor={name}>{label}</label>
                  <input
                    id={name}
                    name={name}
                    type={type}
                    autoComplete={name === 'email' ? 'username' : registering ? 'new-password' : 'current-password'}
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                    readOnly={pending}
                    aria-invalid={errors[name] ? true : undefined}
                    aria-describedby={describedBy || undefined}
                  />
                  {hint && <p className="hint" id="password-hint">Use 12 to 128 characters.</p>}
                  {errors[name] && <p className="field-error" id={`${name}-error`} role="alert">{errors[name]}</p>}
                </div>
              )
            })}
            <button className="primary" type="submit" aria-disabled={pending}>
              {pending ? (registering ? 'Creating account…' : 'Signing in…') : action}
            </button>
            <span className="visually-hidden" role="status">
              {pending && (registering ? 'Creating your account…' : 'Signing in…')}
            </span>
          </form>
          <p className="auth-switch">
            {registering ? 'Already have an account?' : 'New to Assigned?'}{' '}
            <Link
              to={registering ? '/login' : '/register'}
              aria-disabled={pending}
              onClick={(event) => { if (submission.current) event.preventDefault() }}
            >
              {registering ? 'Sign in' : 'Create an account'}
            </Link>
          </p>
        </div>
      </main>
    </div>
  )
}
