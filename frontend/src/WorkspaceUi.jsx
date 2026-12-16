import { useEffect, useRef, useState } from 'react'

export function PageTitle({ children }) {
  const heading = useRef(null)
  useEffect(() => {
    document.title = children + ' | Assigned'
    heading.current.focus()
  }, [children])
  return <h1 ref={heading} tabIndex={-1}>{children}</h1>
}

export function RequestState({ result, label }) {
  if (result.loading) return <p className="surface" role="status">Loading {label}…</p>
  if (result.error?.status === 404) {
    return <p className="surface" role="alert">This {label} is unavailable or you no longer have access.</p>
  }
  if (result.error?.status === 403) {
    return <p className="surface" role="alert">You do not have permission to view {label}.</p>
  }
  if (result.error) {
    return (
      <div className="surface stack">
        <p role="alert">Could not load {label}. {result.error.message}</p>
        <button type="button" className="secondary" onClick={result.reload}>Try again</button>
      </div>
    )
  }
}

export function ActionDialog({ title, action, onClose, onSubmit, children, destructive }) {
  const ref = useRef(null)
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (opener?.isConnected) opener.focus()
    }
  }, [])

  async function submit(event) {
    event.preventDefault()
    if (busy.current) return
    const fields = new FormData(event.currentTarget)
    busy.current = true
    setPending(true)
    setError('')
    try {
      await onSubmit(fields)
      onClose()
    } catch (failure) {
      setError(failure.message || 'Could not save the change. Try again.')
      busy.current = false
      setPending(false)
    }
  }

  return (
    <dialog className="workspace-dialog" ref={ref} aria-labelledby="dialog-title" onCancel={(event) => {
      event.preventDefault()
      if (!busy.current) onClose()
    }}>
      <h2 id="dialog-title">{title}</h2>
      <form onSubmit={submit}>
        <fieldset className="stack" disabled={pending}>
          {children}
          {error && <p role="alert" className="request-error">{error}</p>}
          <div className="actions">
            <button type="button" className="secondary" onClick={onClose}>Cancel</button>
            <button className={destructive ? 'primary danger' : 'primary'}>{action}</button>
          </div>
        </fieldset>
        <span className="visually-hidden" role="status">{pending && 'Saving…'}</span>
      </form>
    </dialog>
  )
}

export function NameField({ label, value = '' }) {
  return (
    <label className="field">
      {label}
      <input name="name" required maxLength={80} defaultValue={value} />
    </label>
  )
}
