const express = require('express');
const { ApiError, notFound, requireId, validationError } = require('./http');
const { readPagination, pageStages } = require('./pagination');

function readBody(value) {
  const body = typeof value === 'string' ? value.trim() : '';
  if (!body || body.length > 5000) {
    throw validationError('body', 'Enter an annotation with 1 to 5000 characters.');
  }
  return body;
}

function presentAnnotation(annotation, authorName) {
  const { _id, workspaceId, resourceId, authorId, body, createdAt, updatedAt } = annotation;
  return {
    id: String(_id), workspaceId: String(workspaceId), resourceId: String(resourceId),
    authorId: String(authorId), authorName: authorName ?? null, body, createdAt, updatedAt,
  };
}

function createAnnotationRouter(database, access) {
  const { Annotation, Resource, User, Workspace } = database;
  const router = express.Router({ mergeParams: true });

  async function resourceScope(req, workspaceId, session) {
    const resource = await Resource.exists({ workspaceId, _id: requireId(req.params.rid) }).session(session ?? null);
    if (!resource) throw notFound();
    return { workspaceId, resourceId: resource._id };
  }

  function write(req, operation) {
    return access.writeWithMembership(req, async (workspace, session, member) => {
      const scope = await resourceScope(req, workspace._id, session);
      if (req.params.aid !== undefined) {
        scope._id = requireId(req.params.aid);
        const annotation = await Annotation.findOne(scope).select('authorId').session(session);
        if (!annotation) throw notFound();
        if (member.role === 'editor' && !annotation.authorId.equals(req.userId)) {
          throw new ApiError(403, 'FORBIDDEN', 'Editors can only change their own annotation.');
        }
      }
      access.requireRole(member, 'editor');
      return operation(scope, session);
    });
  }

  async function presentWrittenAnnotation(annotation, session) {
    const author = await User.findById(annotation.authorId).select('displayName').session(session);
    return presentAnnotation(annotation, author?.displayName);
  }

  router.get('/', async (req, res) => {
    const { workspaceId } = await access.read(req);
    if (!await Workspace.exists({ _id: workspaceId })) throw notFound();
    const scope = await resourceScope(req, workspaceId);
    const { page, limit } = readPagination(req.query);
    const [result] = await Annotation.aggregate([
      { $match: scope },
      { $sort: { createdAt: 1, _id: 1 } },
      {
        $facet: {
          items: [
            ...pageStages(page, limit),
            {
              $lookup: {
                from: User.collection.name, localField: 'authorId', foreignField: '_id',
                pipeline: [{ $project: { _id: 0, displayName: 1 } }], as: 'authors',
              },
            },
          ],
          counts: [{ $count: 'total' }],
        },
      },
    ]);
    res.json({
      items: result.items.map(annotation => presentAnnotation(annotation, annotation.authors[0]?.displayName)),
      page, limit, total: result.counts[0]?.total ?? 0,
    });
  });

  router.post('/', async (req, res) => {
    const annotation = await write(req, async (scope, session) => {
      const body = readBody(req.body?.body);
      const saved = await new Annotation({ ...scope, authorId: req.userId, body }).save({ session });
      return presentWrittenAnnotation(saved, session);
    });
    res.status(201).json({ annotation });
  });

  router.patch('/:aid', async (req, res) => {
    const annotation = await write(req, async (scope, session) => {
      const body = readBody(req.body?.body);
      const saved = await Annotation.findOneAndUpdate(scope, { $set: { body } }, { session, returnDocument: 'after' });
      return presentWrittenAnnotation(saved, session);
    });
    res.json({ annotation });
  });

  router.delete('/:aid', async (req, res) => {
    await write(req, (scope, session) => Annotation.deleteOne(scope, { session }));
    res.status(204).end();
  });

  return router;
}

module.exports = { createAnnotationRouter };
