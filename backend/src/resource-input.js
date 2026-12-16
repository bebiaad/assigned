const { resourceTypes } = require('./resource-model');
const { validationError } = require('./http');

const text = value => typeof value === 'string';
const metadataFields = {
  website: { author: text, publisher: text },
  journal: {
    authors: value => Array.isArray(value) && value.every(text),
    year: Number.isSafeInteger,
    journalName: text,
    doi: text,
  },
  dataset: { provider: text, format: text },
  note: {},
};

function readMetadata(value, type) {
  if (value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw validationError('metadata', 'Provide an object with the fields allowed for this resource type.');
  }
  const allowed = metadataFields[type];
  for (const [key, field] of Object.entries(value)) {
    if (!Object.hasOwn(allowed, key) || !allowed[key](field)) {
      throw validationError('metadata', 'A metadata field is unknown or has the wrong type.');
    }
  }
  return value;
}

function readUrl(value, type) {
  const required = type === 'website' || type === 'dataset';
  if (typeof value === 'string') value = value.trim();
  if (!required && (value === null || value === '')) return null;
  if (type !== 'note' && typeof value === 'string' && /^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      if (parsed.hostname) return value;
    } catch {
      // Return the same field error for malformed and unsupported URLs.
    }
  }
  throw validationError('url', type === 'note' ? 'Notes cannot have a URL.' : 'Enter an HTTP or HTTPS URL.');
}

function readResourceInput(body, current) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw validationError('body', 'Send a JSON object.');
  }
  const type = Object.hasOwn(body, 'type') ? body.type : current?.type;
  if (!resourceTypes.includes(type)) throw validationError('type', 'Choose website, journal, dataset, or note.');

  const title = Object.hasOwn(body, 'title') ? body.title : current?.title;
  const trimmedTitle = typeof title === 'string' ? title.trim() : '';
  if (!trimmedTitle || trimmedTitle.length > 200) throw validationError('title', 'Enter a title with 1 to 200 characters.');
  const description = Object.hasOwn(body, 'description') ? body.description : current?.description ?? null;
  if (description !== null && (typeof description !== 'string' || description.length > 2000)) {
    throw validationError('description', 'Use no more than 2000 characters.');
  }

  const previous = current?.type === type ? current : null;
  const url = readUrl(Object.hasOwn(body, 'url') ? body.url : previous?.url ?? null, type);
  const metadata = readMetadata(Object.hasOwn(body, 'metadata') ? body.metadata : previous?.metadata ?? {}, type);
  const noteBody = Object.hasOwn(body, 'noteBody') ? body.noteBody : previous?.noteBody ?? null;
  if (type === 'note') {
    if (typeof noteBody !== 'string' || !noteBody.trim() || noteBody.length > 10000) {
      throw validationError('noteBody', 'Enter a note with 1 to 10000 characters.');
    }
  } else if (noteBody !== null) {
    throw validationError('noteBody', 'Only notes can have a note body.');
  }

  return { type, title: trimmedTitle, description, url, metadata, noteBody };
}

module.exports = { readResourceInput };
