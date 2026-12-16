const { Schema } = require('mongoose');

const classificationSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, required: true },
  name: { type: String, required: true, maxlength: 80 },
  nameNormalized: { type: String, required: true },
}, { timestamps: true });

classificationSchema.index({ workspaceId: 1, nameNormalized: 1 }, { unique: true });

function registerClassificationModels(connection) {
  return {
    Collection: connection.model('Collection', classificationSchema),
    Tag: connection.model('Tag', classificationSchema),
  };
}

module.exports = { registerClassificationModels };
