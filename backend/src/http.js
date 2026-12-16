const { isObjectIdOrHexString, mongo } = require('mongoose');

class ApiError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    Object.assign(this, { status, code, details });
  }
}

function sendError(res, status, code, message, details = []) {
  return res.status(status).json({ error: { code, message, details } });
}

function validationError(field, message) {
  return new ApiError(400, 'VALIDATION_ERROR', 'Invalid input', [{ field, message }]);
}

function notFound() {
  return new ApiError(404, 'NOT_FOUND', 'The requested item was not found.');
}

function requireId(value) {
  if (!isObjectIdOrHexString(value)) throw notFound();
  return value;
}

function readName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > 80) throw validationError('name', 'Enter a name with 1 to 80 characters.');
  return name;
}

function createErrorHandler(connection, area, unavailableMessage) {
  return (error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof ApiError) {
      return sendError(res, error.status, error.code, error.message, error.details);
    }
    if (error.status >= 400 && error.status < 500) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid input', [
        { field: 'body', message: 'Send a valid JSON request body.' },
      ]);
    }
    if (connection.readyState !== 1 || error instanceof mongo.MongoNetworkError ||
        error instanceof mongo.MongoServerSelectionError || error instanceof mongo.MongoNotConnectedError ||
        error.code === 20 || error.hasErrorLabel?.('TransientTransactionError') ||
        error.hasErrorLabel?.('UnknownTransactionCommitResult')) {
      return sendError(res, 503, 'SERVICE_UNAVAILABLE', unavailableMessage);
    }
    console.error(`Unexpected ${area.toLowerCase()} error.`);
    return sendError(res, 500, 'INTERNAL_ERROR', `${area} failed.`);
  };
}

module.exports = { ApiError, sendError, validationError, notFound, requireId, readName, createErrorHandler };
