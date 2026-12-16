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
  const page = await api.request(`${path}?page=2&limit=2&collectionId=ignored&tagId=ignored`, { account: owner });
  assert.equal(page.status, 200);
  const body = await page.json();
  assert.deepEqual([body.page, body.limit, body.total], [2, 2, 4]);
  assert.deepEqual(body.items.map(resource => resource.id), [journal.id, website.id]);
  assert.equal((await (await api.request(path, { account: owner })).json()).limit, 20);
  assert.equal((await (await api.request(`${path}?limit=101`, { account: owner })).json()).limit, 100);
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

test('enforces role and workspace boundaries and deletes only the resource', async t => {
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
  assert.equal((await api.request(item, { method: 'DELETE', account: editor })).status, 204);
  await expectError(await api.request(item, { account: owner }), 404, 'NOT_FOUND');
  assert.equal(await api.database.connection.collection('annotations').countDocuments(), 1);
});
