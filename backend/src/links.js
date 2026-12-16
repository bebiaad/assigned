const express = require('express');
const { isObjectIdOrHexString } = require('mongoose');
const { ApiError, notFound, requireId, validationError } = require('./http');
const { linkTypes } = require('./relationship-model');

function readLinkInput(body, sourceId) {
  const { type, targetId } = body ?? {};
  if (!linkTypes.includes(type)) {
    throw validationError('type', 'Choose supports, contradicts, references, or related_to.');
  }
  if (typeof targetId !== 'string' || !isObjectIdOrHexString(targetId)) {
    throw validationError('targetId', 'Choose a valid target resource.');
  }
  if (sourceId.equals(targetId)) {
    throw validationError('targetId', 'Choose a different resource.');
  }
  return { type, targetId };
}

function presentLink(link, sourceTitle, targetTitle) {
  const { _id, workspaceId, type, sourceId, targetId, createdAt } = link;
  return {
    id: String(_id), workspaceId: String(workspaceId), type, sourceId: String(sourceId),
    targetId: String(targetId), sourceTitle: sourceTitle ?? null, targetTitle: targetTitle ?? null, createdAt,
  };
}

function touchingResource(workspaceId, resourceId) {
  return { workspaceId, $or: [{ sourceId: resourceId }, { targetId: resourceId }] };
}

function createLinkRouter(database, access) {
  const { Relationship, Resource, Workspace } = database;
  const router = express.Router({ mergeParams: true });

  async function readResource(workspaceId, resourceId, session) {
    const resource = await Resource.findOne({ workspaceId, _id: requireId(resourceId) })
      .select('title').session(session ?? null).lean();
    if (!resource) throw notFound();
    return resource;
  }

  function write(req, operation) {
    return access.writeWithMembership(req, async (workspace, session, member) => {
      const resource = await readResource(workspace._id, req.params.rid, session);
      const linkId = req.params.lid === undefined ? undefined : requireId(req.params.lid);
      access.requireRole(member, 'editor');
      return operation(workspace._id, resource, session, linkId);
    });
  }

  router.get('/', async (req, res) => {
    const { workspaceId } = await access.read(req);
    if (!await Workspace.exists({ _id: workspaceId })) throw notFound();
    const resource = await readResource(workspaceId, req.params.rid);
    const links = await Relationship.find(touchingResource(workspaceId, resource._id))
      .sort({ createdAt: 1, _id: 1 }).lean();

    const endpointIds = new Set(links.flatMap(link => [String(link.sourceId), String(link.targetId)]));
    const resources = await Resource.find({ workspaceId, _id: { $in: [...endpointIds] } }).select('title').lean();
    const titles = new Map(resources.map(endpoint => [String(endpoint._id), endpoint.title]));
    const outgoing = [];
    const incoming = [];
    for (const link of links) {
      const list = resource._id.equals(link.sourceId) ? outgoing : incoming;
      list.push(presentLink(link, titles.get(String(link.sourceId)), titles.get(String(link.targetId))));
    }
    res.json({ outgoing, incoming });
  });

  router.post('/', async (req, res) => {
    let link;
    try {
      link = await write(req, async (workspaceId, source, session) => {
        const { type, targetId } = readLinkInput(req.body, source._id);
        const target = await readResource(workspaceId, targetId, session);
        const saved = await new Relationship({
          workspaceId, sourceId: source._id, targetId: target._id, type,
        }).save({ session });
        return presentLink(saved, source.title, target.title);
      });
    } catch (error) {
      if (error.code === 11000 && error.keyPattern?.workspaceId && error.keyPattern?.sourceId &&
          error.keyPattern?.type && error.keyPattern?.targetId) {
        throw new ApiError(409, 'DUPLICATE_LINK', 'This link already exists.');
      }
      throw error;
    }
    res.status(201).json({ link });
  });

  router.delete('/:lid', async (req, res) => {
    await write(req, async (workspaceId, resource, session, linkId) => {
      const result = await Relationship.deleteOne({
        _id: linkId, ...touchingResource(workspaceId, resource._id),
      }, { session });
      if (!result.deletedCount) throw notFound();
    });
    res.status(204).end();
  });

  return router;
}

module.exports = { createLinkRouter, touchingResource };
