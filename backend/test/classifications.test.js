const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Types } = require('mongoose');
const { fixture, expectError } = require('../test-support/api');

async function addMember(api, workspace, owner, account, role) {
  const invited = await api.request(`/workspaces/${workspace.id}/members`, {
    method: 'POST', account: owner, body: { email: account.user.email, role },
  });
  assert.equal(invited.status, 201);
}

async function create(api, path, key, account, body) {
  const response = await api.request(path, { method: 'POST', account, body });
  assert.equal(response.status, 201);
  return (await response.json())[key];
}

test('scopes collection and tag names and restricts writes by member role', async t => {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const editor = await api.account('editor');
  const viewer = await api.account('viewer');
  const outsider = await api.account('outsider');
  const workspace = await api.workspace(owner);
  const other = await api.workspace(owner);
  await addMember(api, workspace, owner, editor, 'editor');
  await addMember(api, workspace, owner, viewer, 'viewer');
  for (const key of ['collection', 'tag']) {
    const path = `/workspaces/${workspace.id}/${key}s`;
    const otherPath = `/workspaces/${other.id}/${key}s`;
    const base = await create(api, path, key, editor, { name: '  Literature  ' });
    assert.equal(base.name, 'Literature');
    assert.equal(base.workspaceId, workspace.id);
    const duplicate = await api.request(path, { method: 'POST', account: owner, body: { name: ' LITERATURE ' } });
    await expectError(duplicate, 409, 'NAME_IN_USE');
    await create(api, otherPath, key, owner, { name: 'Literature' });
    const secondary = await create(api, path, key, editor, { name: ' Methods ' });
    const item = `${path}/${base.id}`;
    await expectError(await api.request(item, {
      method: 'PATCH', account: editor, body: { name: secondary.name.toUpperCase() },
    }), 409, 'NAME_IN_USE');
    const renamed = await api.request(item, { method: 'PATCH', account: editor, body: { name: ' Data ' } });
    assert.equal(renamed.status, 200);
    assert.equal((await renamed.json())[key].name, 'Data');
    const read = await api.request(path, { account: viewer });
    assert.equal(read.status, 200);
    assert.deepEqual((await read.json()).items.map(item => item.name), ['Data', 'Methods']);
    await expectError(await api.request(path, { account: outsider }), 404, 'NOT_FOUND');
    for (const [method, target] of [['POST', path], ['PATCH', item], ['DELETE', item]]) {
      await expectError(await api.request(target, { method, account: viewer, body: { name: 'Denied' } }), 403, 'FORBIDDEN');
    }
    await expectError(await api.request(`${otherPath}/${base.id}`, {
      method: 'DELETE', account: owner,
    }), 404, 'NOT_FOUND');
    await expectError(await api.request(path, {
      method: 'POST', account: owner, body: { name: 'a'.repeat(81) },
    }), 400, 'VALIDATION_ERROR');
  }
});

test('assigns only a local collection and up to twenty unique local tags', async t => {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const w = await api.workspace(owner);
  const foreign = await api.workspace(owner);
  const root = `/workspaces/${w.id}`;
  const elsewhere = `/workspaces/${foreign.id}`;
  const localCollection = await create(api, `${root}/collections`, 'collection', owner, { name: 'Local' });
  const foreignCollection = await create(api, `${elsewhere}/collections`, 'collection', owner, { name: 'Other' });
  const otherTag = await create(api, `${elsewhere}/tags`, 'tag', owner, { name: 'Other' });
  const tags = await api.database.Tag.insertMany(Array.from({ length: 21 }, (_, index) => ({
    workspaceId: w.id, name: `Tag ${index}`, nameNormalized: `tag ${index}`,
  })));
  const ids = tags.map(tag => String(tag._id));
  const fields = { type: 'note', title: 'Classified note', noteBody: 'Contents' };
  const created = await create(api, `${root}/resources`, 'resource', owner, {
    ...fields, collectionId: localCollection.id, tagIds: ids.slice(0, 20),
  });
  assert.equal(created.collectionId, localCollection.id);
  assert.deepEqual(created.tagIds, ids.slice(0, 20));
  const item = `${root}/resources/${created.id}`;
  const patch = body => api.request(item, { method: 'PATCH', account: owner, body });
  for (const body of [{ tagIds: ids }, { tagIds: [ids[0], ids[0].toUpperCase()] }, { collectionId: [] }]) {
    await expectError(await patch(body), 400, 'VALIDATION_ERROR');
  }
  for (const body of [{ tagIds: [ids[0], otherTag.id] }, { collectionId: foreignCollection.id }]) {
    await expectError(await patch({ ...body, title: 'Must not change' }), 404, 'NOT_FOUND');
    await expectError(await api.request(`${root}/resources`, {
      method: 'POST', account: owner, body: { ...fields, ...body },
    }), 404, 'NOT_FOUND');
  }
  assert.deepEqual((await (await api.request(item, { account: owner })).json()).resource, created);
  const kept = (await (await patch({ title: 'Rename' })).json()).resource;
  assert.deepEqual(kept.tagIds, created.tagIds);
  assert.equal(kept.collectionId, localCollection.id);
  const cleared = (await (await patch({ collectionId: null, tagIds: [] })).json()).resource;
  assert.equal(cleared.collectionId, null);
  assert.deepEqual(cleared.tagIds, []);
});

test('unassigns transactionally and keeps affected resources and other tags', async t => {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const workspace = await api.workspace(owner);
  const root = `/workspaces/${workspace.id}`;
  const collection = await create(api, `${root}/collections`, 'collection', owner, { name: 'Literature' });
  const removedTag = await create(api, `${root}/tags`, 'tag', owner, { name: 'Removed' });
  const keptTag = await create(api, `${root}/tags`, 'tag', owner, { name: 'Kept' });
  const fields = { type: 'note', title: 'Classified', noteBody: 'Contents' };
  for (const title of ['First', 'Second']) {
    await create(api, `${root}/resources`, 'resource', owner, {
      ...fields, title, collectionId: collection.id, tagIds: [removedTag.id, keptTag.id],
    });
  }
  const remove = path => api.request(root + path, { method: 'DELETE', account: owner });
  const fault = t.mock.method(api.database.Resource, 'updateMany', async () => { throw new Error('fixture'); });
  await expectError(await remove(`/collections/${collection.id}`), 500, 'INTERNAL_ERROR');
  fault.mock.restore();
  assert.equal(await api.database.Collection.countDocuments(), 1);
  assert.equal(await api.database.Resource.countDocuments({ collectionId: collection.id }), 2);

  assert.equal((await remove(`/collections/${collection.id}`)).status, 204);
  assert.equal((await remove(`/tags/${removedTag.id}`)).status, 204);
  const list = await api.request(`${root}/resources`, { account: owner });
  const { items } = await list.json();
  assert.equal(items.length, 2);
  for (const resource of items) {
    assert.equal(resource.collectionId, null);
    assert.deepEqual(resource.tagIds, [keptTag.id]);
  }
});

test('a racing assignment and tag deletion cannot leave a dangling id', async t => {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const workspace = await api.workspace(owner);
  const root = `/workspaces/${workspace.id}`;
  const tag = await create(api, `${root}/tags`, 'tag', owner, { name: 'Temporary' });
  const resource = await create(api, `${root}/resources`, 'resource', owner, {
    type: 'note', title: 'Race', noteBody: 'Contents',
  });
  const item = `${root}/resources/${resource.id}`;
  const [assignment, deletion] = await Promise.all([
    api.request(item, { method: 'PATCH', account: owner, body: { tagIds: [tag.id] } }),
    api.request(`${root}/tags/${tag.id}`, { method: 'DELETE', account: owner }),
  ]);
  assert.equal(deletion.status, 204);
  assert.ok([200, 404].includes(assignment.status));
  if (assignment.status === 404) await expectError(assignment, 404, 'NOT_FOUND');
  const current = await api.request(item, { account: owner });
  assert.equal(current.status, 200);
  assert.deepEqual((await current.json()).resource.tagIds, []);
  assert.equal(await api.database.Tag.countDocuments({ _id: new Types.ObjectId(tag.id) }), 0);
});
