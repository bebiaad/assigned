const mongoose = require('mongoose');
const { registerWorkspaceModels } = require('./workspace-models');
const { registerResourceModel } = require('./resource-model');
const { registerAnnotationModel } = require('./annotation-model');
const { registerRelationshipModel } = require('./relationship-model');
const { registerClassificationModels } = require('./classification-models');

const userSchema = new mongoose.Schema({
  emailNormalized: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
  displayName: { type: String, required: true, maxlength: 80 },
}, { timestamps: true });

const sessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, required: true, ref: 'User' },
  tokenHash: { type: String, required: true, unique: true },
  csrfTokenHash: { type: String, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});

function createDatabase(uri, options = {}) {
  const connection = mongoose.createConnection();
  const User = connection.model('User', userSchema);
  const Session = connection.model('Session', sessionSchema);
  const workspaceModels = registerWorkspaceModels(connection);
  const Resource = registerResourceModel(connection);
  const classifications = registerClassificationModels(connection);
  const Annotation = registerAnnotationModel(connection);
  const Relationship = registerRelationshipModel(connection);
  const models = { User, Session, ...workspaceModels, Resource, Annotation, Relationship, ...classifications };
  let indexed = false;
  let pending;

  async function connectAndIndex() {
    try {
      if (connection.readyState !== 1) {
        await connection.openUri(uri, {
          autoCreate: false,
          autoIndex: false,
          bufferCommands: false,
          serverSelectionTimeoutMS: 1000,
          ...options,
        });
      }
      await Promise.all(Object.values(models).map(model => model.createIndexes()));
      indexed = true;
      return true;
    } catch {
      return false;
    }
  }

  function ready() {
    if (indexed) return connection.readyState === 1;
    // Share startup so no registration runs before the unique index exists.
    pending ??= connectAndIndex().finally(() => { pending = undefined; });
    return pending;
  }

  return { connection, ...models, ready };
}

module.exports = { createDatabase };
