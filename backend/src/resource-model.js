const { Schema } = require('mongoose');
const { Mixed, ObjectId } = Schema.Types;
const resourceTypes = ['website', 'journal', 'dataset', 'note'];

const resourceSchema = new Schema({
  workspaceId: { type: ObjectId, required: true },
  type: { type: String, enum: resourceTypes, required: true },
  title: { type: String, required: true, maxlength: 200 },
  description: { type: String, maxlength: 2000, default: null },
  url: { type: String, default: null },
  metadata: { type: Mixed, default: () => ({}) },
  noteBody: { type: String, maxlength: 10000, default: null },
  collectionId: { type: ObjectId, default: null },
  tagIds: { type: [ObjectId], default: () => [] },
  createdBy: { type: ObjectId, required: true },
}, { timestamps: true, minimize: false });

resourceSchema.index({ workspaceId: 1, updatedAt: -1, _id: -1 });
resourceSchema.index({ workspaceId: 1, collectionId: 1 });
resourceSchema.index({ workspaceId: 1, tagIds: 1 });

function registerResourceModel(connection) {
  return connection.model('Resource', resourceSchema);
}

module.exports = { registerResourceModel, resourceTypes };
