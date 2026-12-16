const express = require('express');
const { notFound, requireId } = require('./http');
const { readResourceInput } = require('./resource-input');
const { readAssignments } = require('./resource-assignments');
const { listResources } = require('./resource-list');
const { createAnnotationRouter } = require('./annotations');
const { createLinkRouter, touchingResource } = require('./links');

function presentResource(resource) {
  const { _id, workspaceId, type, title, description, url, metadata, noteBody, collectionId, tagIds,
    createdBy, createdAt, updatedAt } = resource;
  return {
    id: String(_id), workspaceId: String(workspaceId), type, title, description, url, metadata, noteBody,
    collectionId: collectionId ? String(collectionId) : null, tagIds: tagIds.map(String),
    createdBy: String(createdBy), createdAt, updatedAt,
  };
}

function createResourceRouter(database, access) {
  const { Resource, Annotation, Relationship } = database;
  const router = express.Router({ mergeParams: true });

  router.use('/:rid/annotations', createAnnotationRouter(database, access));
  router.use('/:rid/links', createLinkRouter(database, access));

  router.get('/', async (req, res) => {
    const { workspaceId } = await access.read(req);
    const { items, page, limit, total } = await listResources(database, workspaceId, req.query);
    res.json({ items: items.map(presentResource), page, limit, total });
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
      const resourceId = requireId(req.params.rid);
      const result = await Resource.deleteOne({ workspaceId: workspace._id, _id: resourceId }, { session });
      if (!result.deletedCount) throw notFound();
      await Annotation.deleteMany({ workspaceId: workspace._id, resourceId }, { session });
      await Relationship.deleteMany(touchingResource(workspace._id, resourceId), { session });
    });
    res.status(204).end();
  });

  return router;
}

module.exports = { createResourceRouter };
