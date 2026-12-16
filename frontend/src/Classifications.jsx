import { useState } from 'react'
import { ActionDialog, NameField, PageTitle, RequestState } from './WorkspaceUi.jsx'
import { nameFrom, useClassifications } from './workspaceApi.js'

export function ClassificationStatus({ collections, tags }) {
  return <><RequestState result={collections} label="collections" /><RequestState result={tags} label="tags" /></>
}

function ClassificationList({ path, request, canEdit, type, result }) {
  const plural = type === 'collection' ? 'collections' : 'tags'
  const label = type === 'collection' ? 'Collections' : 'Tags'
  const [dialog, setDialog] = useState(null)
  const [notice, setNotice] = useState('')
  const items = result.data?.items
  const selected = dialog?.item
  const deleting = dialog?.kind === 'delete'
  const action = deleting ? 'Delete ' + type : selected ? 'Rename ' + type : 'Add ' + type
  const endpoint = path + '/' + plural

  async function save(fields) {
    const target = selected ? endpoint + '/' + encodeURIComponent(selected.id) : endpoint
    const method = deleting ? 'DELETE' : selected ? 'PATCH' : 'POST'
    await request(target, { method, body: deleting ? undefined : { name: nameFrom(fields) } })
    setNotice(label + ' updated.')
    result.reload()
  }

  return (
    <section className="surface stack">
      <div className="page-intro">
        <h2>{label}</h2>
        {canEdit && items && <button className="primary" onClick={() => setDialog({})}>Add {type}</button>}
      </div>
      <p className="visually-hidden" role="status">{notice}</p>
      <RequestState result={result} label={plural} />
      {items?.length === 0 && <p>No {plural} yet.</p>}
      {!!items?.length && (
        <ul className="member-list">
          {items.map((item) => (
            <li key={item.id} className="member-row">
              <strong>{item.name}</strong>
              {canEdit && <div className="actions">
                <button className="secondary" aria-label={'Rename ' + item.name} onClick={() => setDialog({ item })}>Rename</button>
                <button className="secondary" aria-label={'Delete ' + item.name} onClick={() => setDialog({ kind: 'delete', item })}>Delete</button>
              </div>}
            </li>
          ))}
        </ul>
      )}
      {dialog && (
        <ActionDialog title={action} action={action} destructive={deleting} onClose={() => setDialog(null)} onSubmit={save}>
          {deleting
            ? <p>Delete {selected.name}? Resources using it will stay in the library.</p>
            : <NameField label={type === 'tag' ? 'Tag name' : 'Collection name'} value={selected?.name} />}
        </ActionDialog>
      )}
    </section>
  )
}

export function Classifications({ path, request, canEdit }) {
  const { collections, tags } = useClassifications(path, request)
  return (
    <>
      <div className="page-intro"><div>
        <PageTitle>Collections &amp; tags</PageTitle>
        <p>Use collections to group resources and tags to describe them.</p>
      </div></div>
      {!canEdit && <p className="surface">You have view-only access.</p>}
      <div className="classification-grid">
        <ClassificationList type="collection" path={path} request={request} canEdit={canEdit} result={collections} />
        <ClassificationList type="tag" path={path} request={request} canEdit={canEdit} result={tags} />
      </div>
    </>
  )
}

export function ResourceClassifications({ resource, collections, tags }) {
  const collection = collections.data?.items.find(({ id }) => id === resource.collectionId)
  const selected = tags.data?.items.filter(({ id }) => resource.tagIds?.includes(id))
  return (
    <>
      <ClassificationStatus collections={collections} tags={tags} />
      {collections.data && <p><strong>Collection</strong> {collection?.name ?? 'None'}</p>}
      {tags.data && <p><strong>Tags</strong> {selected.length ? selected.map(({ name }) => name).join(', ') : 'None'}</p>}
    </>
  )
}

export function ClassificationFields({ resource, collections, tags }) {
  const [chosen, setChosen] = useState(() => (resource?.tagIds ?? []).filter(
    (id) => tags.some((tag) => tag.id === id),
  ))
  const collection = collections.some(({ id }) => id === resource?.collectionId) ? resource.collectionId : ''
  return (
    <>
      <label className="field">Collection
        <select name="collectionId" defaultValue={collection}>
          <option value="">No collection</option>
          {collections.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <fieldset className="tag-fieldset" aria-describedby="tag-count">
        <legend>Tags</legend>
        <p className="hint" id="tag-count" role="status">{chosen.length} of 20 selected</p>
        {!tags.length && <p>No tags yet.</p>}
        <div className="tag-options">
          {tags.map(({ id, name }) => {
            const checked = chosen.includes(id)
            return (
              <label key={id}>
                <input type="checkbox" name="tagIds" value={id} checked={checked}
                  disabled={!checked && chosen.length >= 20} onChange={(event) => {
                    setChosen(event.target.checked ? [...chosen, id] : chosen.filter((tag) => tag !== id))
                  }} />
                {name}
              </label>
            )
          })}
        </div>
      </fieldset>
    </>
  )
}
