const express = require('express');
const { notFound, requireId, validationError } = require('./http');
const { readResourceInput } = require('./resource-input');
const { readAssignments } = require('./resource-assignments');

function presentResource(resource) {
  const { _id, workspaceId, type, title, description, url, metadata, noteBody, collectionId, tagIds,
    createdBy, createdAt, updatedAt } = resource;
  return {
    id: String(_id), workspaceId: String(workspaceId), type, title, description, url, metadata, noteBody,
    collectionId: collectionId ? String(collectionId) : null, tagIds: tagIds.map(String),
    createdBy: String(createdBy), createdAt, updatedAt,
  };
}

function positiveInteger(value, field, defaultValue) {
  if (value === undefined) return defaultValue;
  const integer = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(integer) || integer < 1) throw validationError(field, 'Enter a positive integer.');
  return integer;
}

function createResourceRouter(database, access) {
  const { Resource } = database;
  const router = express.Router({ mergeParams: true });

  router.get('/', async (req, res) => {
    const { workspaceId } = await access.read(req);
    const page = positiveInteger(req.query.page, 'page', 1);
    const limit = Math.min(positiveInteger(req.query.limit, 'limit', 20), 100);
    const offset = (page - 1) * limit;
    if (!Number.isSafeInteger(offset)) throw validationError('page', 'Page number is too large.');
    const [result] = await Resource.aggregate([
      { $match: { workspaceId } },
      { $sort: { updatedAt: -1, _id: -1 } },
      { $facet: { items: [{ $skip: offset }, { $limit: limit }], counts: [{ $count: 'total' }] } },
    ]);
    res.json({ items: result.items.map(presentResource), page, limit, total: result.counts[0]?.total ?? 0 });
  });

  router.get('/:rid', async (req, res) => {
    const { workspaceId } = await access.read(req);
    const resource = await Resource.findOne({ workspaceId, _id: requireId(req.params.rid) });
    if (!resource) throw notFound();
    res.json({ resource: presentResource(resource) });
  });

  router.post('/', async (req, res) => {
    const resource = await access.write(req, 'editor', async (workspace, session) => {
      const fields = readResourceInput(req.body);
      const assignments = await readAssignments(req.body, workspace._id, session, database);
      return new Resource({ ...fields, ...assignments, workspaceId: workspace._id, createdBy: req.userId }).save({ session });
    });
    res.status(201).json({ resource: presentResource(resource) });
  });

  router.patch('/:rid', async (req, res) => {
    const resource = await access.write(req, 'editor', async (workspace, session) => {
      const resource = await Resource.findOne({ workspaceId: workspace._id, _id: requireId(req.params.rid) }).session(session);
      if (!resource) throw notFound();
      const fields = readResourceInput(req.body, resource);
      const assignments = await readAssignments(req.body, workspace._id, session, database);
      resource.set({ ...fields, ...assignments });
      return resource.save({ session });
    });
    res.json({ resource: presentResource(resource) });
  });

  router.delete('/:rid', async (req, res) => {
    await access.write(req, 'editor', async (workspace, session) => {
      const result = await Resource.deleteOne({ workspaceId: workspace._id, _id: requireId(req.params.rid) }, { session });
      if (!result.deletedCount) throw notFound();
    });
    res.status(204).end();
  });

  return router;
}

module.exports = { createResourceRouter };
