import { useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ActionDialog, PageTitle, RequestState } from './WorkspaceUi.jsx'
import { ClassificationFields, ClassificationStatus, ResourceClassifications } from './Classifications.jsx'
import Annotations from './Annotations.jsx'
import EvidenceLinks from './EvidenceLinks.jsx'
import LibrarySearch from './LibrarySearch.jsx'
import { resourceUrl, useClassifications, useWorkspaceData } from './workspaceApi.js'

const typeLabels = { website: 'Website', journal: 'Journal', dataset: 'Dataset', note: 'Note' }
const metadataFields = {
  website: [['author', 'Author'], ['publisher', 'Publisher']],
  journal: [['authors', 'Authors'], ['year', 'Publication year'], ['journalName', 'Journal name'], ['doi', 'DOI']],
  dataset: [['provider', 'Provider'], ['format', 'Format']],
  note: [],
}

function ViewOnly() {
  return <p className="surface">You have view-only access.</p>
}

function libraryQuery(params) {
  const query = new URLSearchParams()
  const text = params.get('q')?.trim().slice(0, 200)
  const type = params.get('type')
  const sort = params.get('sort')
  const order = params.get('order')
  const page = Number(params.get('page'))
  const limit = Number(params.get('limit'))
  if (text) query.set('q', text)
  if (Object.hasOwn(typeLabels, type)) query.set('type', type)
  for (const key of ['collectionId', 'tagId']) {
    const id = params.get(key)
    if (id) query.set(key, id)
  }
  if (['createdAt', 'title'].includes(sort)) query.set('sort', sort)
  if (order === 'asc') query.set('order', order)
  if (Number.isSafeInteger(page) && page > 1) query.set('page', page)
  if (Number.isInteger(limit) && limit >= 1 && limit <= 100 && limit !== 20) query.set('limit', limit)
  return query
}

export function Library({ request, path, canEdit }) {
  const [params, setParams] = useSearchParams()
  const results = useRef(null)
  const query = libraryQuery(params)
  const suffix = query.size ? '?' + query : ''
  const result = useWorkspaceData(path + '/resources' + suffix, request)
  const { collections, tags } = useClassifications(path, request)
  const { items, total, page = 1, limit = 20 } = result.data ?? {}
  const maxPage = Math.max(1, Math.ceil((total ?? 0) / limit))
  const filtered = ['q', 'type', 'collectionId', 'tagId'].some((key) => query.has(key))

  function updateQuery(changes, resetPage = true) {
    const next = new URLSearchParams(query)
    if (resetPage) next.delete('page')
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    const normalized = libraryQuery(next)
    if (String(normalized) !== String(query)) setParams(normalized)
    else if (result.error) result.reload()
  }

  function goToPage(page) {
    results.current.focus()
    updateQuery({ page }, false)
  }

  return (
    <>
      <div className="page-intro">
        <PageTitle>Research library</PageTitle>
        {canEdit && <Link className="primary action-link" to={path + '/resources/new'}>Add resource</Link>}
      </div>
      {!canEdit && <ViewOnly />}
      <LibrarySearch params={query} types={typeLabels} collections={collections} tags={tags} onChange={updateQuery}
        onClear={() => {
          if (params.size) setParams({})
          else if (result.error) result.reload()
        }} />
      <section className="stack" aria-label="Search results" tabIndex={-1} ref={results}>
        <RequestState result={result} label="resources" />
        {items && <p role="status">{total} {total === 1 ? 'resource' : 'resources'}</p>}
        {items?.length === 0 && (
          <div className="surface stack">
            <h2>{page > 1 ? 'No resources on this page' : filtered ? 'No matching resources' : 'No resources yet'}</h2>
            {page === 1 && filtered && <p>Try a different search or clear the filters.</p>}
          </div>
        )}
        {!!items?.length && (
          <ul className="surface member-list">
            {items.map((resource) => (
              <li className="member-row resource-row" key={resource.id}>
                <div>
                  <Link to={resourceUrl(path, resource.id)}>{resource.title}</Link>
                  {resource.description && <p>{resource.description}</p>}
                </div>
                <span className="role-badge">{typeLabels[resource.type]}</span>
              </li>
            ))}
          </ul>
        )}
        {items && (page > 1 || maxPage > 1) && (
          <nav className="actions" aria-label="Library pages">
            <button className="secondary" disabled={page <= 1}
              onClick={() => goToPage(Math.min(maxPage, page - 1))}>Previous</button>
            <p>Page {page} of {maxPage}</p>
            <button className="secondary" disabled={page >= maxPage}
              onClick={() => goToPage(page + 1)}>Next</button>
          </nav>
        )}
      </section>
    </>
  )
}

export function ResourceDetails({ path, request, canEdit, role, userId }) {
  const { rid } = useParams()
  const url = resourceUrl(path, rid)
  const result = useWorkspaceData(url, request)
  const [deleting, setDeleting] = useState(false)
  const navigate = useNavigate()
  const resource = result.data?.resource
  const classifications = useClassifications(path, request)
  const link = resource?.url
  return (
    <>
      <Link to={path}>Back to library</Link>
      <PageTitle>{resource?.title ?? 'Resource'}</PageTitle>
      <RequestState result={result} label="resource" />
      {resource && (
        <>
          {!canEdit && <ViewOnly />}
          <section className="surface stack" aria-label="Resource information">
            <p><strong>{typeLabels[resource.type]}</strong></p>
            {resource.description && <p className="resource-text">{resource.description}</p>}
            {link && /^https?:\/\//i.test(link) && <a href={link}>{link}</a>}
            {resource.noteBody && <p className="resource-text">{resource.noteBody}</p>}
            {metadataFields[resource.type]?.filter(([key]) => resource.metadata?.[key]).map(([key, label]) => (
              <p key={key}><strong>{label}</strong> {Array.isArray(resource.metadata[key]) ? resource.metadata[key].join(', ') : resource.metadata[key]}</p>
            ))}
            <ResourceClassifications resource={resource} {...classifications} />
          </section>
          {canEdit && <div className="actions">
            <Link className="primary action-link" to={url + '/edit'}>Edit resource</Link>
            <button className="secondary" onClick={() => setDeleting(true)}>Delete resource</button>
          </div>}
          <Annotations key={url} path={url + '/annotations'} request={request} role={role} userId={userId} />
          <EvidenceLinks key={resource.id} path={path} resourceId={resource.id} request={request} canEdit={canEdit} />
        </>
      )}
      {deleting && (
        <ActionDialog title="Delete resource" action="Delete resource" destructive
          onClose={() => setDeleting(false)} onSubmit={async () => {
            await request(url, { method: 'DELETE' })
            navigate(path, { replace: true })
          }}>
          <p>Delete {resource.title}?</p>
        </ActionDialog>
      )}
    </>
  )
}

function metadataValue(key, value) {
  if (key === 'authors') return value.split(',').map((author) => author.trim()).filter(Boolean)
  if (key === 'year') return Number(value)
  return value
}

function ResourceForm({ resource, path, request, collections, tags }) {
  const [type, setType] = useState(resource?.type ?? 'website')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const detailUrl = resource && resourceUrl(path, resource.id)
  const urlRequired = type === 'website' || type === 'dataset'

  async function submit(event) {
    event.preventDefault()
    if (pending) return
    setError('')
    const form = new FormData(event.currentTarget)
    const title = form.get('title').trim()
    const url = form.get('url')?.trim()
    const noteBody = form.get('noteBody')
    if (!title || (type === 'note' && !noteBody.trim()) || (url && !/^https?:\/\//i.test(url))) {
      setError(!title ? 'Enter a title.' : type === 'note' ? 'Enter a note.' : 'Enter an HTTP or HTTPS URL.')
      return
    }

    const metadata = {}
    for (const [key] of metadataFields[type]) {
      const value = form.get(key).trim()
      if (value) metadata[key] = metadataValue(key, value)
    }
    const description = form.get('description').trim()
    const body = {
      type, title, metadata,
      collectionId: form.get('collectionId') || null,
      tagIds: form.getAll('tagIds'),
    }
    if (description || resource) body.description = description || null
    if (type === 'note') body.noteBody = noteBody
    else if (url) body.url = url
    else if (resource?.url && type === resource.type) body.url = null

    setPending(true)
    try {
      const { resource: saved } = await request(detailUrl ?? path + '/resources', {
        method: resource ? 'PATCH' : 'POST', body,
      })
      navigate(resourceUrl(path, saved.id), { replace: true })
    } catch (failure) {
      setError(failure.details?.length
        ? [...new Set(failure.details.map((detail) => detail.message))].join(' ')
        : failure.message || 'Could not save the resource. Try again.')
      setPending(false)
    }
  }

  return (
    <>
      <Link to={detailUrl ?? path}>Back to {resource ? 'resource' : 'library'}</Link>
      <PageTitle>{resource ? 'Edit resource' : 'Add resource'}</PageTitle>
      <form className="surface resource-form" onSubmit={submit}>
        <fieldset className="stack" disabled={pending}>
          <label className="field">Resource type
            <select value={type} onChange={(event) => setType(event.target.value)}>
              {Object.entries(typeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="field">Title<input name="title" defaultValue={resource?.title} maxLength={200} required /></label>
          <label className="field">Description<textarea name="description" defaultValue={resource?.description} maxLength={2000} rows={3} /></label>
          {type === 'note'
            ? <label className="field">Note body<textarea name="noteBody" defaultValue={resource?.noteBody} maxLength={10000} rows={6} required /></label>
            : <label className="field">URL<input name="url" type="url" defaultValue={resource?.url} required={urlRequired} /></label>}
          {metadataFields[type].map(([key, label]) => {
            const initial = resource?.metadata?.[key]
            return (
              <label className="field" key={key}>{label}
                {key === 'authors' && <span className="hint">Separate names with commas.</span>}
                <input type={key === 'year' ? 'number' : 'text'} name={key}
                  defaultValue={Array.isArray(initial) ? initial.join(', ') : initial} />
              </label>
            )
          })}
          <ClassificationFields resource={resource} collections={collections} tags={tags} />
          {error && <p className="request-error" role="alert">{error}</p>}
          <div className="actions">
            <button className="primary">{pending ? 'Saving…' : 'Save resource'}</button>
            <Link to={detailUrl ?? path}>Cancel</Link>
          </div>
        </fieldset>
      </form>
    </>
  )
}

export function ResourceEditRoute({ path, request, canEdit }) {
  const { rid } = useParams()
  const result = useWorkspaceData(canEdit && rid ? resourceUrl(path, rid) : null, request)
  const { collections, tags } = useClassifications(canEdit ? path : null, request)
  if (!canEdit) return <><PageTitle>Access denied</PageTitle><ViewOnly /><Link to={path}>Back to library</Link></>
  if (rid && !result.data) return <><PageTitle>Edit resource</PageTitle><RequestState result={result} label="resource" /></>
  if (!collections.data || !tags.data) {
    return <><PageTitle>{rid ? 'Edit resource' : 'Add resource'}</PageTitle>
      <ClassificationStatus collections={collections} tags={tags} />
      <Link to={path}>Back to library</Link></>
  }
  return <ResourceForm key={rid ?? 'new'} resource={result.data?.resource} path={path} request={request}
    collections={collections.data.items} tags={tags.data.items} />
}
