import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ActionDialog, RequestState } from './WorkspaceUi.jsx'
import { resourceUrl, useWorkspaceData } from './workspaceApi.js'

const linkTypes = {
  supports: 'Supports',
  contradicts: 'Contradicts',
  references: 'References',
  related_to: 'Related to',
}

function AddLinkDialog({ path, url, resourceId, request, onClose, onSaved }) {
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState({ text: '', page: 1 })
  const [selected, setSelected] = useState(null)
  const searchInput = useRef(null)
  const params = new URLSearchParams({ page: query.page })
  if (query.text) params.set('q', query.text)
  const results = useWorkspaceData(path + '/resources?' + params, request)
  const { items, limit = 20, total = 0 } = results.data ?? {}
  const targets = items?.filter(({ id }) => id !== resourceId) ?? []
  const lastPage = Math.max(1, Math.ceil(total / limit))
  const options = selected && !targets.some(({ id }) => id === selected.id)
    ? [selected, ...targets]
    : targets

  function searchResources() {
    const text = search.trim()
    if (query.text !== text || query.page !== 1) setQuery({ text, page: 1 })
    else if (results.error) results.reload()
  }

  function goToPage(page) {
    searchInput.current.focus()
    setQuery({ ...query, page })
  }

  async function submit(fields) {
    if (!selected) throw new Error('Choose a target resource.')
    if (selected.id === resourceId) throw new Error('Choose a different resource.')
    try {
      await request(url, { method: 'POST', body: { type: fields.get('type'), targetId: selected.id } })
    } catch (error) {
      const message = error.details?.find(({ field }) => field === 'type' || field === 'targetId')?.message
      if (error.code === 'VALIDATION_ERROR' && message) throw new Error(message, { cause: error })
      throw error
    }
    onSaved()
  }

  return (
    <ActionDialog title="Add evidence link" action="Add link" onClose={onClose} onSubmit={submit}>
      <label className="field">
        Link type
        <select name="type">
          {Object.entries(linkTypes).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
        </select>
      </label>
      <label className="field">
        Search resources
        <input type="search" value={search} maxLength={200} ref={searchInput}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault()
              searchResources()
            }
          }} />
      </label>
      <button type="button" className="secondary" onClick={searchResources}>Search</button>
      <RequestState result={results} label="target resources" />
      {!results.error && items && targets.length === 0 && (
        <p role="status">{query.text ? 'No matching target resources on this page.' : 'No target resources on this page.'}</p>
      )}
      <label className="field">
        Target resource
        <select value={selected?.id ?? ''} onChange={(event) => {
          setSelected(options.find(({ id }) => id === event.target.value) ?? null)
        }}>
          <option value="">Choose a resource</option>
          {options.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
        </select>
      </label>
      {items && !results.error && (query.page > 1 || lastPage > 1) && (
        <nav className="actions" aria-label="Target resource pages">
          <button type="button" className="secondary" disabled={query.page <= 1}
            onClick={() => goToPage(Math.min(lastPage, query.page - 1))}>Previous</button>
          <p>Page {query.page} of {lastPage}</p>
          <button type="button" className="secondary" disabled={query.page >= lastPage}
            onClick={() => goToPage(query.page + 1)}>Next</button>
        </nav>
      )}
    </ActionDialog>
  )
}

function LinkList({ heading, links, path, canEdit, onRemove }) {
  const outgoing = heading === 'Outgoing'
  return (
    <div className="stack">
      <h3>{heading}</h3>
      {links.length === 0 ? <p>No {heading.toLowerCase()} links yet.</p> : (
        <ul className="surface member-list">
          {links.map((link) => {
            const id = outgoing ? link.targetId : link.sourceId
            const title = (outgoing ? link.targetTitle : link.sourceTitle) ?? 'Unavailable resource'
            const type = linkTypes[link.type]
            return (
              <li className="member-row resource-row" key={link.id}>
                <div>
                  <span className="role-badge">{type}</span>
                  {' '}
                  <Link to={resourceUrl(path, id)}>{title}</Link>
                </div>
                {canEdit && <button className="secondary"
                  aria-label={`Remove ${heading.toLowerCase()} ${type.toLowerCase()} link ${outgoing ? 'to' : 'from'} ${title}`}
                  onClick={() => onRemove({ id: link.id, title })}>Remove</button>}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export default function EvidenceLinks({ path, resourceId, request, canEdit }) {
  const url = resourceUrl(path, resourceId) + '/links'
  const result = useWorkspaceData(url, request)
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState(null)
  const heading = useRef(null)

  async function remove() {
    await request(url + '/' + encodeURIComponent(removing.id), { method: 'DELETE' })
    result.reload()
    requestAnimationFrame(() => heading.current?.focus())
  }

  return (
    <section className="surface stack" aria-labelledby="evidence-links-heading">
      <div className="page-intro">
        <h2 id="evidence-links-heading" ref={heading} tabIndex={-1}>Evidence links</h2>
        {canEdit && <button className="secondary" onClick={() => setAdding(true)}>Add link</button>}
      </div>
      <RequestState result={result} label="evidence link list" />
      {result.data && !result.error && (
        <>
          <LinkList heading="Outgoing" links={result.data.outgoing} path={path} canEdit={canEdit} onRemove={setRemoving} />
          <LinkList heading="Incoming" links={result.data.incoming} path={path} canEdit={canEdit} onRemove={setRemoving} />
        </>
      )}
      {adding && <AddLinkDialog path={path} url={url} resourceId={resourceId} request={request}
        onClose={() => setAdding(false)} onSaved={result.reload} />}
      {removing && <ActionDialog title="Remove evidence link" action="Remove link" destructive
        onClose={() => setRemoving(null)} onSubmit={remove}>
        <p>Remove the evidence link with {removing.title}?</p>
      </ActionDialog>}
    </section>
  )
}
