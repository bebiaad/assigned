import { useEffect, useRef } from 'react'
import { RequestState } from './WorkspaceUi.jsx'

const sortChoices = [
  ['updatedAt:desc', 'Updated recently'],
  ['updatedAt:asc', 'Updated oldest first'],
  ['createdAt:desc', 'Newest first'],
  ['createdAt:asc', 'Oldest first'],
  ['title:asc', 'Title A–Z'],
  ['title:desc', 'Title Z–A'],
]

function Filter({ label, emptyLabel, field, options, value, onChange, result }) {
  return (
    <label className="field">
      {label}
      <select name={field} value={value} disabled={result && !result.data}
        onChange={(event) => onChange({ [field]: event.target.value })}>
        <option value="">{emptyLabel}</option>
        {value && !options.some(([id]) => id === value) && <option value={value}>Unavailable</option>}
        {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  )
}

export default function LibrarySearch({ params, onChange, onClear, types, collections, tags }) {
  const input = useRef(null)
  const query = params.get('q') ?? ''
  const sort = params.get('sort') ?? 'updatedAt'
  const order = params.get('order') ?? 'desc'

  useEffect(() => {
    input.current.value = query
  }, [query])

  return (
    <div className="surface stack">
      <form className="library-search" role="search" aria-label="Library search and filters"
        onSubmit={(event) => {
          event.preventDefault()
          onChange({ q: input.current.value.trim() })
        }}>
        <div className="library-search-entry">
          <label className="field">Search resources
            <input ref={input} name="q" type="search" maxLength={200} defaultValue={query}
              placeholder="Title, description, or tag name" />
          </label>
          <button className="primary" type="submit">Search</button>
        </div>
        <div className="library-filters">
          <Filter label="Type" emptyLabel="All types" field="type" options={Object.entries(types)}
            value={params.get('type') ?? ''} onChange={onChange} />
          <Filter label="Collection" emptyLabel="All collections" field="collectionId" result={collections}
            options={collections.data?.items.map(({ id, name }) => [id, name]) ?? []}
            value={params.get('collectionId') ?? ''} onChange={onChange} />
          <Filter label="Tag" emptyLabel="All tags" field="tagId" result={tags}
            options={tags.data?.items.map(({ id, name }) => [id, name]) ?? []}
            value={params.get('tagId') ?? ''} onChange={onChange} />
          <label className="field">Sort by
            <select value={sort + ':' + order} onChange={(event) => {
              const [sort, order] = event.target.value.split(':')
              onChange({ sort, order })
            }}>
              {sortChoices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <button className="secondary" type="button" onClick={() => {
            input.current.value = ''
            onClear()
          }}>Clear search and filters</button>
        </div>
      </form>
      <RequestState result={collections} label="collections" />
      <RequestState result={tags} label="tags" />
    </div>
  )
}
