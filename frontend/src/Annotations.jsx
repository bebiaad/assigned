import { useRef, useState } from 'react'
import { ActionDialog, RequestState } from './WorkspaceUi.jsx'
import { useWorkspaceData } from './workspaceApi.js'

function annotationBody(fields) {
  const body = fields.get('body').trim()
  if (!body.length || body.length > 5000) {
    throw new Error('Enter an annotation of 1 to 5,000 characters.')
  }
  return body
}

function AnnotationDialog({ dialog, path, request, onClose, onSaved }) {
  const { action, note } = dialog
  const deleting = action === 'Delete'
  const title = action + ' annotation'

  async function submit(fields) {
    const url = note ? path + '/' + encodeURIComponent(note.id) : path
    if (deleting) {
      await request(url, { method: 'DELETE' })
    } else {
      const body = annotationBody(fields)
      try {
        await request(url, { method: note ? 'PATCH' : 'POST', body: { body } })
      } catch (error) {
        const message = error.details?.find((detail) => detail.field === 'body')?.message
        if (error.code === 'VALIDATION_ERROR' && message) throw new Error(message, { cause: error })
        throw error
      }
    }
    onSaved(deleting)
  }

  return (
    <ActionDialog title={title} action={deleting ? title : 'Save annotation'}
      destructive={deleting} onClose={onClose} onSubmit={submit}>
      {deleting ? (
        <p>Delete this annotation?</p>
      ) : (
        <label className="field">
          Annotation
          <textarea name="body" rows={5} defaultValue={note?.body} />
        </label>
      )}
    </ActionDialog>
  )
}

export default function Annotations({ path, request, role, userId }) {
  const [page, setPage] = useState(1)
  const [dialog, setDialog] = useState(null)
  const heading = useRef(null)
  const result = useWorkspaceData(path + '?page=' + page, request)
  const { items, total = 0, limit = 20 } = result.data ?? {}
  const lastPage = Math.max(1, Math.ceil(total / limit))
  const canAdd = role === 'owner' || role === 'editor'

  function goToPage(nextPage) {
    heading.current.focus()
    setPage(nextPage)
  }

  function saved(deleting) {
    if (deleting) {
      if (page > 1 && items.length === 1) setPage(page - 1)
      // The Delete button will leave the list. Restore focus to the section after the dialog closes.
      requestAnimationFrame(() => heading.current?.focus())
    }
    result.reload()
  }

  return (
    <section className="surface stack" aria-labelledby="annotations-heading">
      <div className="page-intro">
        <h2 id="annotations-heading" ref={heading} tabIndex={-1}>Annotations</h2>
        {canAdd && <button className="secondary" onClick={() => setDialog({ action: 'Add' })}>Add annotation</button>}
      </div>
      <RequestState result={result} label="annotations" />
      {!result.error && items && (
        <>
          {items.length === 0 ? (
            <p>{page === 1 ? 'No annotations yet.' : 'No annotations on this page.'}</p>
          ) : (
            <ul className="annotation-list stack">
              {items.map((note) => {
                const author = note.authorName ?? 'Unknown author'
                const canManage = role === 'owner' || (role === 'editor' && userId === note.authorId)
                return (
                  <li className="surface stack" key={note.id}>
                    <p><strong>{author}</strong></p>
                    <p className="resource-text">{note.body}</p>
                    {canManage && (
                      <div className="actions">
                        <button className="secondary" aria-label={'Edit annotation by ' + author}
                          onClick={() => setDialog({ action: 'Edit', note })}>Edit</button>
                        <button className="secondary" aria-label={'Delete annotation by ' + author}
                          onClick={() => setDialog({ action: 'Delete', note })}>Delete</button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          {(page > 1 || lastPage > 1) && (
            <nav className="actions" aria-label="Annotation pages">
              <button className="secondary" disabled={page <= 1}
                onClick={() => goToPage(Math.min(lastPage, page - 1))}>Previous</button>
              <p>Page {page} of {lastPage}</p>
              <button className="secondary" disabled={page >= lastPage}
                onClick={() => goToPage(page + 1)}>Next</button>
            </nav>
          )}
        </>
      )}
      {dialog && <AnnotationDialog dialog={dialog} path={path} request={request}
        onClose={() => setDialog(null)} onSaved={saved} />}
    </section>
  )
}
