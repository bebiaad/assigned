const express = require('express');
const { ApiError, notFound, readName, requireId } = require('./http');

function presentClassification({ _id, workspaceId, name, createdAt, updatedAt }) {
  return { id: String(_id), workspaceId: String(workspaceId), name, createdAt, updatedAt };
}

function classificationName(body) {
  const name = readName(body?.name);
  return { name, nameNormalized: name.toLowerCase() };
}

async function uniqueName(write) {
  try {
    return await write();
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.nameNormalized) {
      throw new ApiError(409, 'NAME_IN_USE', 'This name is already in use in this workspace.');
    }
    throw error;
  }
}

function createClassificationRouter({ Resource, Collection, Tag }, access, key) {
  const Model = key === 'collection' ? Collection : Tag;
  const router = express.Router({ mergeParams: true });

  router.get('/', async (req, res) => {
    const { workspaceId } = await access.read(req);
    const items = await Model.find({ workspaceId }).sort({ nameNormalized: 1 }).lean();
    res.json({ items: items.map(presentClassification) });
  });

  router.post('/', async (req, res) => {
    const item = await uniqueName(() => access.write(req, 'editor', async (workspace, session) => {
      const fields = classificationName(req.body);
      return new Model({ workspaceId: workspace._id, ...fields }).save({ session });
    }));
    res.status(201).json({ [key]: presentClassification(item) });
  });

  router.patch('/:id', async (req, res) => {
    const item = await uniqueName(() => access.write(req, 'editor', async (workspace, session) => {
      const filter = { workspaceId: workspace._id, _id: requireId(req.params.id) };
      const fields = classificationName(req.body);
      const item = await Model.findOneAndUpdate(filter, fields, { session, returnDocument: 'after' });
      if (!item) throw notFound();
      return item;
    }));
    res.json({ [key]: presentClassification(item) });
  });

  router.delete('/:id', async (req, res) => {
    await access.write(req, 'editor', async (workspace, session) => {
      const workspaceId = workspace._id;
      const id = requireId(req.params.id);
      const result = await Model.deleteOne({ workspaceId, _id: id }, { session });
      if (!result.deletedCount) throw notFound();
      if (key === 'collection') {
        await Resource.updateMany({ workspaceId, collectionId: id }, { $set: { collectionId: null } }, { session });
      } else {
        await Resource.updateMany({ workspaceId, tagIds: id }, { $pull: { tagIds: id } }, { session });
      }
    });
    res.status(204).end();
  });

  return router;
}

module.exports = { createClassificationRouter };
