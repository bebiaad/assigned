const { Schema } = require('mongoose');
const { ObjectId } = Schema.Types;

const workspaceSchema = new Schema({
  name: { type: String, required: true, maxlength: 80 },
  ownerId: { type: ObjectId, required: true },
  revision: { type: Number, required: true, default: 1 },
  writeVersion: { type: Number, default: 0 },
}, { timestamps: true });

const membershipSchema = new Schema({
  workspaceId: { type: ObjectId, required: true },
  userId: { type: ObjectId, required: true, ref: 'User' },
  role: { type: String, required: true, enum: ['owner', 'editor', 'viewer'] },
}, { timestamps: true });

membershipSchema.index({ workspaceId: 1, userId: 1 }, { unique: true });
membershipSchema.index({ workspaceId: 1, role: 1 }, { unique: true, partialFilterExpression: { role: 'owner' } });
membershipSchema.index({ userId: 1, workspaceId: 1 });

function registerWorkspaceModels(connection) {
  return {
    Workspace: connection.model('Workspace', workspaceSchema),
    Membership: connection.model('Membership', membershipSchema),
  };
}

module.exports = { registerWorkspaceModels };
