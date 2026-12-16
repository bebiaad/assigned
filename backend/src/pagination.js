const { validationError } = require('./http');

function positiveInteger(value, field, defaultValue, maximum = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) return defaultValue;
  const integer = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(integer) || integer < 1 || integer > maximum) {
    const message = maximum === Number.MAX_SAFE_INTEGER ? 'Enter a positive integer.' : 'Enter an integer from 1 to 100.';
    throw validationError(field, message);
  }
  return integer;
}

function readPagination(query) {
  const page = positiveInteger(query.page, 'page', 1);
  const limit = positiveInteger(query.limit, 'limit', 20, 100);
  return { page, limit };
}

function pageStages(page, limit) {
  // Large valid page numbers still return the total without asking MongoDB to skip an unsafe offset.
  const offset = (page - 1) * limit;
  return Number.isSafeInteger(offset)
    ? [{ $skip: offset }, { $limit: limit }]
    : [{ $match: { _id: { $exists: false } } }];
}

module.exports = { readPagination, pageStages };
