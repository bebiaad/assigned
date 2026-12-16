const { Schema } = require('mongoose');
const { ObjectId } = Schema.Types;
const linkTypes = ['supports', 'contradicts', 'references', 'related_to'];

const relationshipSchema = new Schema({
  workspaceId: { type: ObjectId, required: true },
  sourceId: { type: ObjectId, required: true },
  targetId: { type: ObjectId, required: true },
  type: { type: String, enum: linkTypes, required: true },
}, { timestamps: { updatedAt: false } });

relationshipSchema.index({ workspaceId: 1, sourceId: 1, type: 1, targetId: 1 }, { unique: true });
relationshipSchema.index({ workspaceId: 1, sourceId: 1, createdAt: 1, _id: 1 });
relationshipSchema.index({ workspaceId: 1, targetId: 1, createdAt: 1, _id: 1 });

function registerRelationshipModel(connection) {
  return connection.model('Relationship', relationshipSchema);
}

module.exports = { registerRelationshipModel, linkTypes };
