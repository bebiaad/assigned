const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Types } = require('mongoose');
const { fixture, expectError } = require('../test-support/api');

async function create(api, path, account, key, body) {
  const response = await api.request(path, { method: 'POST', account, body });
  assert.equal(response.status, 201);
  return (await response.json())[key];
}

async function list(api, path, account, params) {
  const response = await api.request(path + '?' + new URLSearchParams(params), { account });
  assert.equal(response.status, 200);
  return response.json();
}

function expectItems(result, ...ids) {
  assert.equal(result.total, ids.length);
  assert.deepEqual(result.items.map(item => item.id).sort(), ids.sort());
}

test('searches literal, case-insensitive substrings in title, description and local tag names only', async t => {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const viewer = await api.account('viewer');
  const outsider = await api.account('outsider');
  const root = '/workspaces/' + (await api.workspace(owner)).id;
  const foreign = '/workspaces/' + (await api.workspace(outsider)).id;
  const path = root + '/resources';
  const localTag = await create(api, root + '/tags', owner, 'tag', { name: 'Fieldwater observations' });
  const regexTag = await create(api, root + '/tags', owner, 'tag', { name: 'Literal [.*]+ marks' });
  const collection = await create(api, root + '/collections', owner, 'collection', { name: 'Water archive' });
  const foreignTag = await create(api, foreign + '/tags', outsider, 'tag', { name: 'Foreign water tag' });
  const title = await create(api, path, owner, 'resource', { type: 'note', title: 'Groundwater map', noteBody: 'Map' });
  const description = await create(api, path, owner, 'resource', {
    type: 'website', title: 'Satellite images', description: 'Shallow WATERWAYS', url: 'https://example.test',
  });
  const tagged = await create(api, path, owner, 'resource', {
    type: 'journal', title: 'Annual report', tagIds: [localTag.id, regexTag.id],
  });
  const noteOnly = await create(api, path, owner, 'resource', {
    type: 'note', title: 'Notes', noteBody: 'Water is written only in the body', collectionId: collection.id,
  });
  const urlOnly = await create(api, path, owner, 'resource', {
    type: 'website', title: 'Directory', url: 'https://example.test/water',
  });
  // Simulate an old invalid reference to confirm even a matching foreign tag cannot leak into search.
  await api.database.Resource.updateOne({ _id: urlOnly.id }, { tagIds: [foreignTag.id] });
  await create(api, foreign + '/resources', outsider, 'resource', {
    type: 'note', title: 'Water in another workspace', noteBody: 'Private',
  });
  await create(api, root + '/members', owner, 'member', { email: viewer.user.email, role: 'viewer' });

  const result = await list(api, path, viewer, { q: '  WaTeR  ' });
  expectItems(result, title.id, description.id, tagged.id);
  assert.deepEqual(result.items.find(item => item.id === tagged.id), tagged);
  expectItems(await list(api, path, viewer, { q: 'GROUNDWATER' }), title.id);
  expectItems(await list(api, path, viewer, { q: 'waterways' }), description.id);
  expectItems(await list(api, path, viewer, { q: 'fieldwater' }), tagged.id);
  expectItems(await list(api, path, viewer, { q: '[.*]+' }), tagged.id);
  expectItems(await list(api, path, viewer, { q: '.*|' }));
  expectItems(await list(api, path, viewer, { q: 'Foreign water tag' }));
  expectItems(await list(api, path, viewer, { q: '\0' }));
  expectItems(await list(api, path, viewer, { q: 'distinct non-match' }));
  const defaultList = await list(api, path, viewer, {});
  expectItems(defaultList, title.id, description.id, tagged.id, noteOnly.id, urlOnly.id);
  assert.deepEqual(await list(api, path, viewer, { q: '  ' }), defaultList);
  await expectError(await api.request(path + '?q=water'), 401, 'UNAUTHENTICATED');
  await expectError(await api.request(path + '?q=water', { account: outsider }), 404, 'NOT_FOUND');
});

test('combines text, type, collection and tag filters and rejects absent or foreign ids', async t => {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const root = '/workspaces/' + (await api.workspace(owner)).id;
  const foreign = '/workspaces/' + (await api.workspace(owner)).id;
  const path = root + '/resources';
  const collection = await create(api, root + '/collections', owner, 'collection', { name: 'Archive' });
  const tag = await create(api, root + '/tags', owner, 'tag', { name: 'Reviewed' });
  const textTag = await create(api, root + '/tags', owner, 'tag', { name: 'River sampling' });
  const foreignCollection = await create(api, foreign + '/collections', owner, 'collection', { name: 'Private' });
  const foreignTag = await create(api, foreign + '/tags', owner, 'tag', { name: 'Private' });

  const selected = await create(api, path, owner, 'resource', {
    type: 'journal', title: 'Annual report', collectionId: collection.id, tagIds: [tag.id, textTag.id],
  });
  const noTag = await create(api, path, owner, 'resource', {
    type: 'journal', title: 'River sediment', collectionId: collection.id,
  });
  const noCollection = await create(api, path, owner, 'resource', {
    type: 'journal', title: 'River clarity', tagIds: [tag.id],
  });
  const otherType = await create(api, path, owner, 'resource', {
    type: 'note', title: 'River notes', noteBody: 'Details', collectionId: collection.id, tagIds: [tag.id],
  });
  const noText = await create(api, path, owner, 'resource', {
    type: 'journal', title: 'Annual summary', collectionId: collection.id, tagIds: [tag.id],
  });

  expectItems(await list(api, path, owner, { type: 'journal' }), selected.id, noTag.id, noCollection.id, noText.id);
  expectItems(await list(api, path, owner, { collectionId: collection.id }), selected.id, noTag.id, otherType.id, noText.id);
  expectItems(await list(api, path, owner, { tagId: tag.id }), selected.id, noCollection.id, otherType.id, noText.id);
  expectItems(await list(api, path, owner, {
    q: 'river', type: 'journal', collectionId: collection.id, tagId: tag.id,
  }), selected.id);
  for (const [field, id] of [['tagId', foreignTag.id], ['collectionId', foreignCollection.id],
    ['tagId', new Types.ObjectId()], ['collectionId', new Types.ObjectId()]]) {
    await expectError(await api.request(path + '?' + new URLSearchParams({ [field]: id }), { account: owner }), 404, 'NOT_FOUND');
  }
});

test('keeps ties in id-descending order and returns the real total beyond the last page', async t => {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const path = '/workspaces/' + (await api.workspace(owner)).id + '/resources';
  const older = await create(api, path, owner, 'resource', { type: 'journal', title: 'Same title' });
  const newer = await create(api, path, owner, 'resource', { type: 'journal', title: 'Same title' });
  const earlierTitle = await create(api, path, owner, 'resource', { type: 'journal', title: 'Aardvark' });
  await api.database.Resource.collection.updateMany({
    _id: { $in: [older.id, newer.id].map(id => new Types.ObjectId(id)) },
  }, { $set: { createdAt: new Date('2026-01-01T00:00:00Z') } });

  for (const order of ['asc', 'desc']) {
    for (const sort of ['title', 'createdAt']) {
      const page = { q: 'same title', sort, order, limit: 1 };
      const first = await list(api, path, owner, { ...page, page: 1 });
      assert.equal(first.total, 2);
      assert.deepEqual(first.items.map(item => item.id), [newer.id]);
      const second = await list(api, path, owner, { ...page, page: 2 });
      assert.equal(second.total, 2);
      assert.deepEqual(second.items.map(item => item.id), [older.id]);
      assert.deepEqual(await list(api, path, owner, { ...page, page: 3 }), { items: [], page: 3, limit: 1, total: 2 });
    }
  }
  const ascending = await list(api, path, owner, { sort: 'title', order: 'asc' });
  assert.deepEqual(ascending.items.map(item => item.id), [earlierTitle.id, newer.id, older.id]);
});

test('rejects invalid query fields without changing the library', async t => {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const path = '/workspaces/' + (await api.workspace(owner)).id + '/resources';
  await create(api, path, owner, 'resource', { type: 'journal', title: 'Unchanged' });
  const before = await list(api, path, owner, {});
  assert.equal(before.page, 1);
  assert.equal(before.limit, 20);
  const cases = [['q', 'a'.repeat(201)], ['type', 'document'], ['sort', '_id'], ['order', 'sideways'],
    ['page', '0'], ['page', '1.5'], ['limit', '0'], ['limit', '101']];
  for (const [field, value] of cases) {
    const response = await api.request(path + '?' + new URLSearchParams({ [field]: value }), { account: owner });
    const error = await expectError(response, 400, 'VALIDATION_ERROR');
    assert.equal(error.details[0].field, field);
  }
  await expectError(await api.request(path + '?q=one&q=two', { account: owner }), 400, 'VALIDATION_ERROR');
  assert.equal((await list(api, path, owner, { limit: 100 })).limit, 100);
  assert.deepEqual(await list(api, path, owner, {}), before);
});
