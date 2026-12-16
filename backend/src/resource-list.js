const { Types } = require('mongoose');
const { resourceTypes } = require('./resource-model');
const { notFound, requireId, validationError } = require('./http');

function positiveInteger(value, field, defaultValue, maximum = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) return defaultValue;
  const integer = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(integer) || integer < 1 || integer > maximum) {
    const message = maximum === Number.MAX_SAFE_INTEGER ? 'Enter a positive integer.' : 'Enter an integer from 1 to 100.';
    throw validationError(field, message);
  }
  return integer;
}

function parseQuery(query) {
  const { q = '', type, collectionId, tagId, sort = 'updatedAt', order = 'desc' } = query;
  const text = typeof q === 'string' ? q.trim() : null;
  if (text === null || text.length > 200) throw validationError('q', 'Use no more than 200 characters.');
  if (type !== undefined && !resourceTypes.includes(type)) throw validationError('type', 'Choose website, journal, dataset, or note.');
  if (!['updatedAt', 'createdAt', 'title'].includes(sort)) throw validationError('sort', 'Choose updatedAt, createdAt, or title.');
  if (!['asc', 'desc'].includes(order)) throw validationError('order', 'Choose asc or desc.');
  const page = positiveInteger(query.page, 'page', 1);
  const limit = positiveInteger(query.limit, 'limit', 20, 100);
  return { text, type, collectionId, tagId, sort, order, page, limit };
}

async function resolveFilter(Model, value, workspaceId) {
  if (value === undefined) return undefined;
  const id = new Types.ObjectId(requireId(value));
  if (!await Model.exists({ _id: id, workspaceId })) throw notFound();
  return id;
}

function searchStages(text, workspaceId, tagCollection) {
  const escaped = text.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&').replaceAll('\0', '\\x00');
  const literal = { $regex: escaped, $options: 'i' };
  return [
    {
      $lookup: {
        from: tagCollection,
        localField: 'tagIds',
        foreignField: '_id',
        pipeline: [{ $match: { workspaceId, name: literal } }, { $limit: 1 }, { $project: { _id: 1 } }],
        as: 'matchingTags',
      },
    },
    { $match: { $or: [{ title: literal }, { description: literal }, { 'matchingTags.0': { $exists: true } }] } },
    { $unset: 'matchingTags' },
  ];
}

async function listResources({ Resource, Collection, Tag }, workspaceId, query) {
  const filters = parseQuery(query);
  const { page, limit, sort, order } = filters;
  const [collectionId, tagId] = await Promise.all([
    resolveFilter(Collection, filters.collectionId, workspaceId),
    resolveFilter(Tag, filters.tagId, workspaceId),
  ]);
  const match = { workspaceId };
  if (filters.type !== undefined) match.type = filters.type;
  if (collectionId) match.collectionId = collectionId;
  if (tagId) match.tagIds = tagId;

  // Large valid page numbers still return the total without asking MongoDB to skip an unsafe offset.
  const offset = (page - 1) * limit;
  const items = Number.isSafeInteger(offset)
    ? [{ $skip: offset }, { $limit: limit }]
    : [{ $match: { _id: { $exists: false } } }];
  const [result] = await Resource.aggregate([
    { $match: match },
    ...(filters.text ? searchStages(filters.text, workspaceId, Tag.collection.name) : []),
    { $sort: { [sort]: order === 'asc' ? 1 : -1, _id: -1 } },
    { $facet: { items, counts: [{ $count: 'total' }] } },
  ]);
  return { items: result.items, page, limit, total: result.counts[0]?.total ?? 0 };
}

module.exports = { listResources };
