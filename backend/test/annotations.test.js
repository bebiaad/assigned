const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Types } = require('mongoose');
const { fixture, expectError } = require('../test-support/api');

async function createResource(api, owner, workspaceId) {
  const response = await api.request(`/workspaces/${workspaceId}/resources`, {
    method: 'POST', account: owner, body: { type: 'note', title: 'Source', noteBody: 'Research notes' },
  });
  assert.equal(response.status, 201);
  return (await response.json()).resource;
}

function annotationsPath(workspaceId, resourceId) {
  return `/workspaces/${workspaceId}/resources/${resourceId}/annotations`;
}

async function setup(t, roles = []) {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const workspace = await api.workspace(owner);
  const resource = await createResource(api, owner, workspace.id);
  const accounts = { owner };
  for (const role of roles) {
    const account = await api.account(role);
    accounts[role] = account;
    if (role === 'outsider') continue;
    const response = await api.request(`/workspaces/${workspace.id}/members`, {
      method: 'POST', account: owner, body: { email: account.user.email, role },
    });
    assert.equal(response.status, 201);
  }
  return { api, workspace, resource, path: annotationsPath(workspace.id, resource.id), ...accounts };
}

async function createAnnotation(api, path, account, body) {
  const response = await api.request(path, { method: 'POST', account, body });
  assert.equal(response.status, 201);
  return (await response.json()).annotation;
}

async function listAnnotations(api, path, account) {
  const response = await api.request(path, { account });
  assert.equal(response.status, 200);
  return response.json();
}

function writes(path, id) {
  return [['POST', path], ['PATCH', `${path}/${id}`], ['DELETE', `${path}/${id}`]];
}

test('viewer can list annotations and all writes require the workspace role and session', async t => {
  const { api, owner, viewer, outsider, path, workspace } = await setup(t, ['viewer', 'outsider']);
  const note = await createAnnotation(api, path, owner, { body: 'Original' });
  const before = await api.database.Workspace.findById(workspace.id).lean();
  await expectError(await api.request(path), 401, 'UNAUTHENTICATED');
  await expectError(await api.request(path, { account: outsider }), 404, 'NOT_FOUND');
  for (const [method, target] of writes(path, note.id)) {
    const body = { body: 'Blocked' };
    await expectError(await api.request(target, { method, body }), 401, 'UNAUTHENTICATED');
    await expectError(await api.request(target, { method, body, account: outsider }), 404, 'NOT_FOUND');
    await expectError(await api.request(target, { method, body, account: viewer }), 403, 'FORBIDDEN');
    await expectError(await api.request(target, { method, body, account: owner, csrf: 'wrong' }), 403, 'CSRF_FAILED');
  }
  assert.deepEqual(await listAnnotations(api, path, viewer), { items: [note], page: 1, limit: 20, total: 1 });
  assert.deepEqual(await api.database.Workspace.findById(workspace.id).lean(), before);
});

test('editor creates, replaces, and deletes their own annotation', async t => {
  const { api, owner, editor, path, workspace, resource } = await setup(t, ['editor']);
  const note = await createAnnotation(api, path, editor, {
    body: '  First  line\n\tSecond line  ', authorId: owner.user.id, workspaceId: 'ignored',
  });
  assert.deepEqual(note, {
    id: note.id, workspaceId: workspace.id, resourceId: resource.id, authorId: editor.user.id,
    authorName: editor.user.displayName, body: 'First  line\n\tSecond line',
    createdAt: note.createdAt, updatedAt: note.updatedAt,
  });
  assert.ok(Types.ObjectId.isValid(note.id));
  assert.ok(Number.isFinite(Date.parse(note.createdAt)));
  assert.equal(note.updatedAt, note.createdAt);

  const target = `${path}/${note.id}`;
  const updated = await api.request(target, {
    method: 'PATCH', account: editor, body: { body: '  Replacement\n  detail  ', authorId: owner.user.id },
  });
  assert.equal(updated.status, 200);
  const { annotation } = await updated.json();
  assert.deepEqual(annotation, { ...note, body: 'Replacement\n  detail', updatedAt: annotation.updatedAt });
  assert.ok(Date.parse(annotation.updatedAt) >= Date.parse(note.updatedAt));
  assert.deepEqual((await listAnnotations(api, path, editor)).items, [annotation]);

  const deleted = await api.request(target, { method: 'DELETE', account: editor });
  assert.equal(deleted.status, 204);
  assert.equal(await deleted.text(), '');
  assert.deepEqual(await listAnnotations(api, path, editor), { items: [], page: 1, limit: 20, total: 0 });
});

test('editor cannot change another author’s annotation and owner can moderate it', async t => {
  const { api, owner, editor, path, workspace } = await setup(t, ['editor']);
  const ownerNote = await createAnnotation(api, path, owner, { body: 'Owner note' });
  const editorNote = await createAnnotation(api, path, editor, { body: 'Editor note' });
  const before = await api.database.Workspace.findById(workspace.id).lean();
  for (const method of ['PATCH', 'DELETE']) {
    const error = await expectError(await api.request(`${path}/${ownerNote.id}`, {
      method, account: editor, body: { body: 'Blocked' },
    }), 403, 'FORBIDDEN');
    assert.match(error.message, /can only change their own annotation/);
  }
  assert.deepEqual((await listAnnotations(api, path, owner)).items, [ownerNote, editorNote]);
  assert.deepEqual(await api.database.Workspace.findById(workspace.id).lean(), before);

  const target = `${path}/${editorNote.id}`;
  const response = await api.request(target, {
    method: 'PATCH', account: owner, body: { body: 'Moderated', authorId: owner.user.id },
  });
  assert.equal(response.status, 200);
  const { annotation } = await response.json();
  assert.deepEqual(annotation, { ...editorNote, body: 'Moderated', updatedAt: annotation.updatedAt });
  assert.equal((await api.request(target, { method: 'DELETE', account: owner })).status, 204);
  assert.deepEqual((await listAnnotations(api, path, owner)).items, [ownerNote]);
});

test('body limits count JavaScript characters after trimming and invalid writes roll back', async t => {
  const { api, owner, path, workspace } = await setup(t);
  const maximum = '😀'.repeat(2500);
  const note = await createAnnotation(api, path, owner, { body: ` \t${maximum}\r\n ` });
  assert.equal(note.body, maximum);
  const before = await api.database.Workspace.findById(workspace.id).lean();
  for (const body of [undefined, null, {}, { body: null }, { body: 9 }, { body: ' \n\t ' }, { body: maximum + 'a' }]) {
    for (const [method, target] of [['POST', path], ['PATCH', `${path}/${note.id}`]]) {
      const error = await expectError(await api.request(target, { method, account: owner, body }), 400, 'VALIDATION_ERROR');
      assert.equal(error.details.length, 1);
      assert.equal(error.details[0].field, 'body');
      assert.equal(typeof error.details[0].message, 'string');
    }
  }
  assert.deepEqual((await listAnnotations(api, path, owner)).items, [note]);
  assert.deepEqual(await api.database.Workspace.findById(workspace.id).lean(), before);
});

test('resource and annotation IDs are restricted to the workspace and resource in the URL', async t => {
  const { api, owner, path, workspace, resource } = await setup(t);
  const note = await createAnnotation(api, path, owner, { body: 'Original' });
  const otherWorkspace = await api.workspace(owner, 'Other workspace');
  const otherResource = await createResource(api, owner, otherWorkspace.id);
  const sibling = await createResource(api, owner, workspace.id);
  const siblingPath = annotationsPath(workspace.id, sibling.id);
  const before = await api.database.Workspace.findById(workspace.id).lean();

  for (const wrongPath of [
    annotationsPath(workspace.id, otherResource.id),
    annotationsPath(new Types.ObjectId(), resource.id),
    annotationsPath(workspace.id, new Types.ObjectId()),
    annotationsPath('bad-id', resource.id),
    annotationsPath(workspace.id, 'bad-id'),
  ]) {
    await expectError(await api.request(wrongPath, { account: owner }), 404, 'NOT_FOUND');
    for (const [method, target] of writes(wrongPath, note.id)) {
      await expectError(await api.request(target, {
        method, account: owner, body: { body: 'Blocked' },
      }), 404, 'NOT_FOUND');
    }
  }
  for (const target of [`${siblingPath}/${note.id}`, `${path}/${new Types.ObjectId()}`, `${path}/bad-id`]) {
    for (const method of ['PATCH', 'DELETE']) {
      await expectError(await api.request(target, {
        method, account: owner, body: { body: 'Blocked' },
      }), 404, 'NOT_FOUND');
    }
  }
  assert.equal((await listAnnotations(api, siblingPath, owner)).total, 0);
  assert.deepEqual((await listAnnotations(api, path, owner)).items, [note]);
  assert.deepEqual(await api.database.Workspace.findById(workspace.id).lean(), before);
});

test('list paginates oldest first with ID ties and resolves the current author display name', async t => {
  const { api, owner, editor, path } = await setup(t, ['editor']);
  const first = await createAnnotation(api, path, editor, { body: 'First ID' });
  const second = await createAnnotation(api, path, owner, { body: 'Second ID' });
  const older = await createAnnotation(api, path, owner, { body: 'Older timestamp' });
  const { Annotation, User } = api.database;
  await Annotation.collection.updateMany({}, { $set: { createdAt: new Date('2026-01-02') } });
  await Annotation.collection.updateOne({ _id: new Types.ObjectId(older.id) }, { $set: { createdAt: new Date('2026-01-01') } });
  await User.updateOne({ _id: editor.user.id }, { displayName: 'Renamed author' });

  const firstPage = await listAnnotations(api, `${path}?limit=2`, owner);
  assert.deepEqual(firstPage.items.map(item => item.id), [older.id, first.id]);
  assert.deepEqual([firstPage.page, firstPage.limit, firstPage.total], [1, 2, 3]);
  assert.equal(firstPage.items[1].authorName, 'Renamed author');
  const secondPage = await listAnnotations(api, `${path}?page=2&limit=2`, owner);
  assert.deepEqual(secondPage.items.map(item => item.id), [second.id]);
  assert.deepEqual(await listAnnotations(api, `${path}?page=3&limit=2`, owner), { items: [], page: 3, limit: 2, total: 3 });
  assert.equal((await listAnnotations(api, `${path}?page=${Number.MAX_SAFE_INTEGER}&limit=100`, owner)).total, 3);
  for (const [query, field] of [
    ['page=0', 'page'], ['page=1.5', 'page'], ['page=1&page=2', 'page'],
    ['limit=0', 'limit'], ['limit=101', 'limit'], ['limit=bad', 'limit'],
  ]) {
    const error = await expectError(await api.request(`${path}?${query}`, { account: owner }), 400, 'VALIDATION_ERROR');
    assert.equal(error.details[0].field, field);
  }

  await User.deleteOne({ _id: editor.user.id });
  const result = await listAnnotations(api, path, owner);
  assert.equal(result.total, 3);
  assert.equal(result.items[1].authorId, editor.user.id);
  assert.equal(result.items[1].authorName, null);
});
