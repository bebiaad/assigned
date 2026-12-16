import { useCallback, useState } from 'react'
import { Link, NavLink, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import mark from './assets/assigned-mark-light.svg'
import { authRequest, requestMessage } from './auth.js'
import { nameFrom, useWorkspaceData, workspaceRequest } from './workspaceApi.js'
import { ActionDialog, NameField, PageTitle, RequestState } from './WorkspaceUi.jsx'
import { Library, ResourceDetails, ResourceEditRoute } from './Resources.jsx'
import { Classifications } from './Classifications.jsx'
import './workspaces.css'

const listPath = '/workspaces'
const workspaceUrl = (id) => listPath + '/' + encodeURIComponent(id)

function Initials({ name }) {
  const words = name.trim().split(/\s+/u)
  const initials = words.length === 1
    ? [...words[0]].slice(0, 2).join('')
    : [...words[0]][0] + [...words[1]][0]
  return <span className="initials" aria-hidden="true">{initials.toUpperCase()}</span>
}

function Role({ role }) {
  return <span className={'role-badge ' + role}>{role}</span>
}

function WorkspaceList({ request }) {
  const result = useWorkspaceData(listPath, request)
  const [creating, setCreating] = useState(false)
  const navigate = useNavigate()
  return (
    <main className="workspace-list stack">
      <div className="page-intro">
        <div><PageTitle>Workspaces</PageTitle><p>Open a workspace or create one for your research.</p></div>
        <button className="primary" onClick={() => setCreating(true)}>New workspace</button>
      </div>
      <RequestState result={result} label="workspaces" />
      {result.data?.items.length === 0 && <p className="surface">No workspaces yet.</p>}
      {!!result.data?.items.length && (
        <ul className="workspace-grid">
          {result.data.items.map((item) => (
            <li key={item.id}>
              <Link className="surface workspace-card" to={workspaceUrl(item.id)}>
                <Initials name={item.name} />
                <strong>{item.name}</strong>
                <Role role={item.role} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {creating && (
        <ActionDialog title="Create workspace" action="Create workspace" onClose={() => setCreating(false)}
          onSubmit={async (fields) => {
            const { workspace } = await request(listPath, { method: 'POST', body: { name: nameFrom(fields) } })
            navigate(workspaceUrl(workspace.id))
          }}>
          <NameField label="Workspace name" />
        </ActionDialog>
      )}
    </main>
  )
}

function RoleField({ value = 'viewer' }) {
  return (
    <label className="field">Role
      <select name="role" defaultValue={value}>
        <option value="viewer">Viewer</option>
        <option value="editor">Editor</option>
      </select>
    </label>
  )
}

function Members({ path, request }) {
  const membersPath = path + '/members'
  const result = useWorkspaceData(membersPath, request)
  const [dialog, setDialog] = useState(null)
  const [notice, setNotice] = useState('')
  const target = dialog?.member
  const adding = dialog?.kind === 'add'
  const removing = dialog?.kind === 'remove'

  async function save(fields) {
    const memberPath = target && membersPath + '/' + encodeURIComponent(target.userId)
    if (adding) {
      await request(membersPath, { method: 'POST', body: { email: fields.get('email').trim().toLowerCase(), role: fields.get('role') } })
    } else if (removing) {
      await request(memberPath, { method: 'DELETE' })
    } else {
      await request(memberPath, { method: 'PATCH', body: { role: fields.get('role') } })
    }
    setNotice(adding ? 'Member added.' : removing ? 'Member removed.' : 'Role updated.')
    result.reload()
  }

  return (
    <>
      <div className="page-intro">
        <div><PageTitle>Workspace members</PageTitle><p>Manage access for people with an Assigned account.</p></div>
        {result.data && <button className="primary" onClick={() => setDialog({ kind: 'add' })}>Add member</button>}
      </div>
      <p role="status">{notice}</p>
      <RequestState result={result} label="members" />
      {result.data && (
        <ul className="surface member-list">
          {result.data.items.map((member) => (
            <li key={member.userId} className="member-row">
              <Initials name={member.displayName || member.email} />
              <div><strong>{member.displayName}</strong><p>{member.email}</p></div>
              <Role role={member.role} />
              {member.role !== 'owner' && (
                <div className="actions">
                  <button className="secondary" aria-label={'Change role for ' + member.email} onClick={() => setDialog({ kind: 'role', member })}>Change role</button>
                  <button className="secondary" aria-label={'Remove ' + member.email} onClick={() => setDialog({ kind: 'remove', member })}>Remove</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {dialog && (
        <ActionDialog title={adding ? 'Add member' : removing ? 'Remove member' : 'Change role'}
          action={adding ? 'Add member' : removing ? 'Remove member' : 'Save role'}
          onClose={() => setDialog(null)} onSubmit={save} destructive={removing}>
          {adding && <label className="field">Email<input name="email" type="email" required maxLength={254} /></label>}
          {target && <p>{target.email}</p>}
          {removing ? <p>This person will lose access to the workspace.</p> : <RoleField value={target?.role} />}
        </ActionDialog>
      )}
    </>
  )
}

function Settings({ workspace, path, request, reload }) {
  const [action, setAction] = useState(null)
  const [notice, setNotice] = useState('')
  const navigate = useNavigate()
  const deleting = action === 'delete'
  return (
    <>
      <PageTitle>Workspace settings</PageTitle>
      <section className="surface stack">
        <h2>Workspace name</h2>
        <p>{workspace.name}</p>
        <button className="secondary" onClick={() => setAction('rename')}>Rename workspace</button>
        <p role="status">{notice}</p>
      </section>
      <section className="surface stack">
        <h2>Delete workspace</h2>
        <button className="primary danger" onClick={() => setAction('delete')}>Delete workspace</button>
      </section>
      {action && (
        <ActionDialog title={deleting ? 'Delete workspace' : 'Rename workspace'}
          action={deleting ? 'Delete workspace' : 'Save name'} destructive={deleting}
          onClose={() => setAction(null)} onSubmit={async (fields) => {
            if (deleting) {
              await request(path, { method: 'DELETE', body: { confirm: true } })
              navigate(listPath, { replace: true })
            } else {
              await request(path, { method: 'PATCH', body: { name: nameFrom(fields) } })
              setNotice('Workspace renamed.')
              reload()
            }
          }}>
          {deleting ? <p>Delete {workspace.name} and all its contents? This cannot be undone.</p>
            : <NameField label="Workspace name" value={workspace.name} />}
        </ActionDialog>
      )}
    </>
  )
}

function Denied() {
  return <><PageTitle>Access denied</PageTitle><p role="alert">Only the owner can access this page.</p></>
}

function Workspace({ request, userId }) {
  const { wid } = useParams()
  const path = workspaceUrl(wid)
  const result = useWorkspaceData(path, request)
  const workspace = result.data?.workspace ?? result.data
  if (!workspace) {
    return <main className="workspace-list stack"><Link to={listPath}>Back to workspaces</Link><PageTitle>Workspace</PageTitle><RequestState label="workspace" result={result} /></main>
  }
  const owner = workspace.role === 'owner'
  const resourceProps = { path, request, canEdit: owner || workspace.role === 'editor' }
  return (
    <div className="workspace-layout">
      <aside className="workspace-sidebar">
        <Link to={listPath}>All workspaces</Link>
        <div className="workspace-chip"><Initials name={workspace.name} /><div><strong>{workspace.name}</strong><Role role={workspace.role} /></div></div>
        <nav aria-label="Workspace">
          <NavLink to={path} end>Library</NavLink>
          <NavLink to={path + '/classifications'}>Collections &amp; tags</NavLink>
          {owner && <><NavLink to={path + '/members'}>Members</NavLink><NavLink to={path + '/settings'}>Settings</NavLink></>}
        </nav>
      </aside>
      <main className="workspace-main stack">
        <Routes>
          <Route index element={<Library {...resourceProps} />} />
          <Route path="classifications" element={<Classifications {...resourceProps} />} />
          <Route path="resources/new" element={<ResourceEditRoute key="create" {...resourceProps} />} />
          <Route path="resources/:rid" element={<ResourceDetails {...resourceProps} role={workspace.role} userId={userId} />} />
          <Route path="resources/:rid/edit" element={<ResourceEditRoute key="edit" {...resourceProps} />} />
          <Route path="members" element={owner ? <Members path={path} request={request} /> : <Denied />} />
          <Route path="settings" element={owner ? <Settings workspace={workspace} path={path} request={request} reload={result.reload} /> : <Denied />} />
          <Route path="*" element={<><PageTitle>Page unavailable</PageTitle><Link to={path}>Back to workspace</Link></>} />
        </Routes>
      </main>
    </div>
  )
}

export default function Workspaces({ session, onSignedOut }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const request = useCallback(async (path, options) => {
    try {
      return await workspaceRequest(path, { ...options, csrfToken: session.csrfToken })
    } catch (failure) {
      if (failure.status === 401) onSignedOut()
      throw failure
    }
  }, [session.csrfToken, onSignedOut])

  async function signOut() {
    if (pending) return
    setPending(true)
    setError('')
    try {
      await authRequest('logout', { csrfToken: session.csrfToken })
      onSignedOut()
    } catch (failure) {
      if (failure.status === 401 || failure.code === 'CSRF_FAILED') onSignedOut()
      else setError(requestMessage(failure, 'Could not sign out. Try again.'))
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <header className="workspace-header">
        <Link className="brand" to={listPath}><img src={mark} width="33" height="33" alt="" />Assigned</Link>
        <div className="actions"><span>{session.user.email}</span><button className="secondary" disabled={pending} onClick={signOut}>{pending ? 'Signing out…' : 'Sign out'}</button></div>
      </header>
      {error && <p className="request-error" role="alert">{error}</p>}
      <Routes>
        <Route index element={<WorkspaceList request={request} />} />
        <Route path=":wid/*" element={<WorkspaceRoute request={request} userId={session.user.id} />} />
      </Routes>
    </>
  )
}

function WorkspaceRoute({ request, userId }) {
  const { wid } = useParams()
  return <Workspace key={wid} request={request} userId={userId} />
}
