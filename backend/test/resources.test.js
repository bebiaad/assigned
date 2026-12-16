const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Types } = require('mongoose');
const { fixture, expectError } = require('../test-support/api');

async function createResource(api, path, account, body) {
  const response = await api.request(path, { method: 'POST', account, body });
  assert.equal(response.status, 201);
  return (await response.json()).resource;
}

test('stores all four resource types and lists a stable workspace page', async t => {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const workspace = await api.workspace(owner);
  const other = await api.workspace(owner);
  const path = `/workspaces/${workspace.id}/resources`;
  const website = await createResource(api, path, owner, {
    type: 'website', title: '  Field reference  ', url: 'https://example.test/ref', metadata: { author: 'A. Reader' },
  });
  const journal = await createResource(api, path, owner, {
    type: 'journal', title: 'Study', metadata: { authors: ['A. Reader'], year: 2026, doi: 'fixture' },
  });
  const dataset = await createResource(api, path, owner, {
    type: 'dataset', title: 'Observations', url: 'http://example.test/dataset', metadata: { provider: 'Lab', format: 'CSV' },
  });
  const note = await createResource(api, path, owner, { type: 'note', title: 'Notes', noteBody: 'Contents' });
  assert.equal(website.title, 'Field reference');
  assert.equal(website.workspaceId, workspace.id);
  assert.equal(website.createdBy, owner.user.id);
  assert.deepEqual(journal.metadata, { authors: ['A. Reader'], year: 2026, doi: 'fixture' });
  assert.equal(journal.url, null);
  assert.equal(dataset.metadata.format, 'CSV');
  assert.equal(note.noteBody, 'Contents');
  assert.equal(note.url, null);
  assert.equal(note.collectionId, null);
  assert.deepEqual(note.tagIds, []);
  await createResource(api, `/workspaces/${other.id}/resources`, owner, {
    type: 'note', title: 'Private observations', noteBody: 'Other workspace',
  });
  const timestamp = new Date('2026-01-01T00:00:00Z');
  await api.database.Resource.updateMany({ workspaceId: workspace.id }, { updatedAt: timestamp }, { timestamps: false });
  const page = await api.request(`${path}?page=2&limit=2`, { account: owner });
  assert.equal(page.status, 200);
  const body = await page.json();
  assert.deepEqual([body.page, body.limit, body.total], [2, 2, 4]);
  assert.deepEqual(body.items.map(resource => resource.id), [journal.id, website.id]);
  assert.equal((await (await api.request(path, { account: owner })).json()).limit, 20);
  await expectError(await api.request(`${path}?page=0`, { account: owner }), 400, 'VALIDATION_ERROR');
});

test('rejects invalid resources and patches without touching the original', async t => {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const workspace = await api.workspace(owner);
  const path = `/workspaces/${workspace.id}/resources`;
  for (const body of [
    { type: 'website', title: 'Needs URL' },
    { type: 'dataset', title: 'Unsafe scheme', url: 'file:///v' },
    { type: 'journal', title: 'Bad URL', url: 'http://]' },
    { type: 'journal', title: 'Wrong author shape', metadata: { authors: 'Writer' } },
    { type: 'journal', title: 'Wrong year shape', metadata: { year: '2026' } },
    { type: 'note', title: 'No note body' },
    { type: 'note', title: 'Note with URL', noteBody: 'Contents', url: 'https://example.test' },
    { type: 'note', title: 'Too much text', noteBody: 'a'.repeat(10001) },
    { type: 'note', title: 'a'.repeat(201), noteBody: 'Contents' },
    { type: 'note', title: 'Long description', description: 'a'.repeat(2001), noteBody: 'Contents' },
  ]) {
    await expectError(await api.request(path, { method: 'POST', account: owner, body }), 400, 'VALIDATION_ERROR');
  }
  assert.equal(await api.database.Resource.countDocuments(), 0);
  const original = await createResource(api, path, owner, {
    type: 'journal', title: 'Archive', url: 'https://example.test/archive', description: 'Summary',
    metadata: { authors: ['Writer'], year: 2026 },
  });
  const item = `${path}/${original.id}`;
  const patch = body => api.request(item, { method: 'PATCH', account: owner, body });
  await expectError(await patch({ title: 'Should not persist', metadata: { unknown: true } }), 400, 'VALIDATION_ERROR');
  await expectError(await patch({ type: 'dataset' }), 400, 'VALIDATION_ERROR');
  assert.deepEqual((await (await api.request(item, { account: owner })).json()).resource, original);

  const cleared = (await (await patch({ url: '', description: null, metadata: null })).json()).resource;
  assert.equal(cleared.url, null);
  assert.equal(cleared.description, null);
  assert.deepEqual(cleared.metadata, {});
  const dataset = (await (await patch({
    type: 'dataset', url: 'https://example.test/new', metadata: { format: 'CSV' },
  })).json()).resource;
  assert.equal(dataset.type, 'dataset');
  assert.equal(dataset.title, original.title);
  const note = (await (await patch({ type: 'note', noteBody: 'Converted' })).json()).resource;
  assert.equal(note.noteBody, 'Converted');
  assert.equal(note.url, null);
  assert.deepEqual(note.metadata, {});
});

test('enforces role and workspace boundaries and deletes the resource and its annotations', async t => {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const editor = await api.account('editor');
  const viewer = await api.account('viewer');
  const outsider = await api.account('outsider');
  const workspace = await api.workspace(owner);
  const other = await api.workspace(owner);
  const root = `/workspaces/${workspace.id}`;
  const path = `${root}/resources`;
  for (const [account, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    const response = await api.request(`${root}/members`, {
      method: 'POST', account: owner, body: { email: account.user.email, role },
    });
    assert.equal(response.status, 201);
  }
  const resource = await createResource(api, path, editor, { type: 'note', title: 'Editor note', noteBody: 'Content' });
  const item = `${path}/${resource.id}`;
  assert.equal((await api.request(item, { account: viewer })).status, 200);
  assert.equal((await api.request(path, { account: viewer })).status, 200);
  await expectError(await api.request(item, { account: outsider }), 404, 'NOT_FOUND');
  await expectError(await api.request(`/workspaces/${other.id}/resources/${resource.id}`, { account: owner }), 404, 'NOT_FOUND');
  await expectError(await api.request(item), 401, 'UNAUTHENTICATED');
  for (const [method, target] of [['POST', path], ['PATCH', item], ['DELETE', item]]) {
    await expectError(await api.request(target, { method, account: viewer, body: {} }), 403, 'FORBIDDEN');
  }
  await expectError(await api.request(item, { method: 'DELETE', account: editor, csrf: 'wrong' }), 403, 'CSRF_FAILED');
  const updated = await api.request(item, { method: 'PATCH', account: editor, body: { title: 'Updated' } });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).resource.title, 'Updated');
  const annotation = { workspaceId: new Types.ObjectId(workspace.id), resourceId: new Types.ObjectId(resource.id) };
  await api.database.connection.collection('annotations').insertOne(annotation);
  const deleted = await api.request(item, { method: 'DELETE', account: editor });
  assert.equal(deleted.status, 204);
  assert.equal(await deleted.text(), '');
  await expectError(await api.request(item, { account: owner }), 404, 'NOT_FOUND');
  await expectError(await api.request(item, { method: 'DELETE', account: owner }), 404, 'NOT_FOUND');
  assert.equal(await api.database.connection.collection('annotations').countDocuments(), 0);
});

async function createAnnotation(api, workspaceId, resourceId, account, body) {
  const response = await api.request(`/workspaces/${workspaceId}/resources/${resourceId}/annotations`, {
    method: 'POST', account, body: { body },
  });
  assert.equal(response.status, 201);
  return (await response.json()).annotation;
}

async function createLink(api, workspaceId, sourceId, targetId, account, type = 'supports') {
  const response = await api.request(`/workspaces/${workspaceId}/resources/${sourceId}/links`, {
    method: 'POST', account, body: { type, targetId },
  });
  assert.equal(response.status, 201);
  return (await response.json()).link;
}

test('resource delete removes its annotations and links while keeping unrelated records', async t => {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const editor = await api.account('editor');
  const viewer = await api.account('viewer');
  const outsider = await api.account('outsider');
  const workspace = await api.workspace(owner);
  const otherWorkspace = await api.workspace(owner, 'Other');
  const root = `/workspaces/${workspace.id}`;
  for (const [account, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    const response = await api.request(`${root}/members`, {
      method: 'POST', account: owner, body: { email: account.user.email, role },
    });
    assert.equal(response.status, 201);
  }

  const target = await createResource(api, `${root}/resources`, owner, {
    type: 'note', title: 'Target', noteBody: 'To delete',
  });
  const sibling = await createResource(api, `${root}/resources`, owner, {
    type: 'note', title: 'Sibling', noteBody: 'Keep me',
  });
  const third = await createResource(api, `${root}/resources`, owner, {
    type: 'note', title: 'Third', noteBody: 'Also keep',
  });
  const editorTarget = await createResource(api, `${root}/resources`, editor, {
    type: 'note', title: 'Editor target', noteBody: 'Delete as editor',
  });
  const foreignA = await createResource(api, `/workspaces/${otherWorkspace.id}/resources`, owner, {
    type: 'note', title: 'Foreign A', noteBody: 'Other workspace A',
  });
  const foreignB = await createResource(api, `/workspaces/${otherWorkspace.id}/resources`, owner, {
    type: 'note', title: 'Foreign B', noteBody: 'Other workspace B',
  });

  const targetNote = await createAnnotation(api, workspace.id, target.id, owner, 'Target note');
  const siblingNote = await createAnnotation(api, workspace.id, sibling.id, owner, 'Sibling note');
  const editorNote = await createAnnotation(api, workspace.id, editorTarget.id, editor, 'Editor target note');
  const foreignNote = await createAnnotation(api, otherWorkspace.id, foreignA.id, owner, 'Foreign note');

  await createLink(api, workspace.id, target.id, sibling.id, owner, 'supports');
  await createLink(api, workspace.id, sibling.id, target.id, owner, 'references');
  const unrelatedLink = await createLink(api, workspace.id, sibling.id, third.id, owner, 'related_to');
  await createLink(api, workspace.id, editorTarget.id, sibling.id, editor, 'supports');
  await createLink(api, workspace.id, third.id, editorTarget.id, editor, 'contradicts');
  const foreignLink = await createLink(api, otherWorkspace.id, foreignA.id, foreignB.id, owner, 'supports');

  // Scope check: records referencing the deleted resource ID in another workspace must stay untouched.
  const crossWorkspaceNote = await api.database.Annotation.create({
    workspaceId: otherWorkspace.id, resourceId: target.id, authorId: owner.user.id, body: 'Other workspace ref',
  });
  const crossWorkspaceLink = await api.database.Relationship.create({
    workspaceId: otherWorkspace.id, sourceId: target.id, targetId: foreignB.id, type: 'references',
  });

  const targetPath = `${root}/resources/${target.id}`;
  await expectError(await api.request(targetPath, { method: 'DELETE' }), 401, 'UNAUTHENTICATED');
  await expectError(await api.request(targetPath, { method: 'DELETE', account: outsider }), 404, 'NOT_FOUND');
  await expectError(await api.request(targetPath, { method: 'DELETE', account: viewer }), 403, 'FORBIDDEN');
  await expectError(await api.request(`${root}/resources/bad-id`, { method: 'DELETE', account: owner }), 404, 'NOT_FOUND');
  await expectError(await api.request(`/workspaces/bad-id/resources/${target.id}`, {
    method: 'DELETE', account: owner,
  }), 404, 'NOT_FOUND');
  await expectError(await api.request(`/workspaces/${otherWorkspace.id}/resources/${target.id}`, {
    method: 'DELETE', account: owner,
  }), 404, 'NOT_FOUND');

  assert.ok(await api.database.Resource.exists({ _id: target.id }));
  assert.ok(await api.database.Annotation.exists({ _id: targetNote.id }));
  assert.equal(await api.database.Relationship.countDocuments({
    workspaceId: workspace.id, $or: [{ sourceId: target.id }, { targetId: target.id }],
  }), 2);

  const ownerDelete = await api.request(targetPath, { method: 'DELETE', account: owner });
  assert.equal(ownerDelete.status, 204);
  assert.equal(await ownerDelete.text(), '');

  assert.equal(await api.database.Resource.exists({ _id: target.id }), null);
  assert.equal(await api.database.Annotation.countDocuments({ workspaceId: workspace.id, resourceId: target.id }), 0);
  assert.equal(await api.database.Relationship.countDocuments({
    workspaceId: workspace.id, $or: [{ sourceId: target.id }, { targetId: target.id }],
  }), 0);

  // Second delete returns 404 and removes nothing even if records match that resource ID.
  const orphan = await api.database.Annotation.create({
    workspaceId: workspace.id, resourceId: target.id, authorId: owner.user.id, body: 'Leftover check',
  });
  await expectError(await api.request(targetPath, { method: 'DELETE', account: owner }), 404, 'NOT_FOUND');
  assert.ok(await api.database.Annotation.exists({ _id: orphan.id }));
  await api.database.Annotation.deleteOne({ _id: orphan.id });

  const editorDelete = await api.request(`${root}/resources/${editorTarget.id}`, { method: 'DELETE', account: editor });
  assert.equal(editorDelete.status, 204);
  assert.equal(await editorDelete.text(), '');
  assert.equal(await api.database.Resource.exists({ _id: editorTarget.id }), null);
  assert.equal(await api.database.Annotation.exists({ _id: editorNote.id }), null);
  assert.equal(await api.database.Relationship.countDocuments({
    workspaceId: workspace.id, $or: [{ sourceId: editorTarget.id }, { targetId: editorTarget.id }],
  }), 0);

  // Unrelated resources, annotations, and links in this and other workspaces remain.
  const siblingNotes = await (await api.request(`${root}/resources/${sibling.id}/annotations`, { account: owner })).json();
  assert.deepEqual(siblingNotes.items.map(note => note.id), [siblingNote.id]);
  const siblingLinks = await (await api.request(`${root}/resources/${sibling.id}/links`, { account: owner })).json();
  assert.deepEqual(siblingLinks, { outgoing: [unrelatedLink], incoming: [] });
  assert.ok(await api.database.Resource.exists({ _id: sibling.id }));
  assert.ok(await api.database.Resource.exists({ _id: third.id }));
  assert.ok(await api.database.Annotation.exists({ _id: foreignNote.id }));
  assert.ok(await api.database.Relationship.exists({ _id: foreignLink.id }));
  assert.ok(await api.database.Annotation.exists({ _id: crossWorkspaceNote.id }));
  assert.ok(await api.database.Relationship.exists({ _id: crossWorkspaceLink.id }));
});

test('failed delete inside the transaction leaves resource, annotations, and links in place', async t => {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const workspace = await api.workspace(owner);
  const root = `/workspaces/${workspace.id}`;
  const target = await createResource(api, `${root}/resources`, owner, {
    type: 'note', title: 'Protected', noteBody: 'Must survive rollback',
  });
  const sibling = await createResource(api, `${root}/resources`, owner, {
    type: 'note', title: 'Sibling', noteBody: 'Connected',
  });
  const note = await createAnnotation(api, workspace.id, target.id, owner, 'Rollback note');
  const outgoing = await createLink(api, workspace.id, target.id, sibling.id, owner, 'supports');
  const incoming = await createLink(api, workspace.id, sibling.id, target.id, owner, 'references');

  const deleteStub = t.mock.method(api.database.Relationship, 'deleteMany', async () => {
    throw new Error('Simulated delete failure');
  });
  const failed = await api.request(`${root}/resources/${target.id}`, { method: 'DELETE', account: owner });
  deleteStub.mock.restore();
  await expectError(failed, 500, 'INTERNAL_ERROR');

  assert.equal((await api.request(`${root}/resources/${target.id}`, { account: owner })).status, 200);
  const annotations = await (await api.request(`${root}/resources/${target.id}/annotations`, { account: owner })).json();
  assert.deepEqual(annotations.items.map(item => item.id), [note.id]);
  const links = await (await api.request(`${root}/resources/${target.id}/links`, { account: owner })).json();
  assert.deepEqual(links, { outgoing: [outgoing], incoming: [incoming] });
});
