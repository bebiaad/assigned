const { isObjectIdOrHexString } = require('mongoose');
const { notFound, validationError } = require('./http');

async function readAssignments(body, workspaceId, session, { Collection, Tag }) {
  const assignments = {};
  if (Object.hasOwn(body, 'collectionId')) {
    const id = body.collectionId;
    if (id !== null) {
      if (typeof id !== 'string' || !isObjectIdOrHexString(id)) {
        throw validationError('collectionId', 'Provide one collection id or null.');
      }
      if (!await Collection.exists({ _id: id, workspaceId }).session(session)) throw notFound();
    }
    assignments.collectionId = id;
  }
  if (Object.hasOwn(body, 'tagIds')) {
    const ids = body.tagIds;
    if (!Array.isArray(ids) || ids.length > 20 ||
        ids.some(id => typeof id !== 'string' || !isObjectIdOrHexString(id))) {
      throw validationError('tagIds', 'Provide up to 20 valid tag ids.');
    }
    const normalized = ids.map(id => id.toLowerCase());
    if (new Set(normalized).size !== normalized.length) throw validationError('tagIds', 'Tag ids must be unique.');
    if (normalized.length) {
      const matching = await Tag.countDocuments({ _id: { $in: normalized }, workspaceId }).session(session);
      if (matching !== normalized.length) throw notFound();
    }
    assignments.tagIds = normalized;
  }
  return assignments;
}

module.exports = { readAssignments };
