const { Schema } = require('mongoose');
const { ObjectId } = Schema.Types;

const annotationSchema = new Schema({
  workspaceId: { type: ObjectId, required: true },
  resourceId: { type: ObjectId, required: true },
  authorId: { type: ObjectId, required: true },
  body: { type: String, required: true, maxlength: 5000 },
}, { timestamps: true });

annotationSchema.index({ workspaceId: 1, resourceId: 1, createdAt: 1, _id: 1 });

function registerAnnotationModel(connection) {
  return connection.model('Annotation', annotationSchema);
}

module.exports = { registerAnnotationModel };
