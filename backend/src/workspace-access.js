const { ApiError, notFound, requireId } = require('./http');

function createWorkspaceAccess({ connection, Workspace, Membership }) {
  async function membership(wid, userId, session) {
    const entry = await Membership.findOne({ workspaceId: wid, userId }).session(session ?? null);
    if (!entry) throw notFound();
    return entry;
  }

  function requireRole(entry, role) {
    if (entry.role === 'owner' || role === 'editor' && entry.role === 'editor') return;
    if (role === 'owner') throw new ApiError(403, 'NOT_OWNER', 'Only the workspace owner can make this request.');
    throw new ApiError(403, 'FORBIDDEN', 'This request requires an owner or editor role.');
  }

  async function read(req, requiredRole) {
    const wid = requireId(req.params.wid);
    const entry = await membership(wid, req.userId);
    if (requiredRole) requireRole(entry, requiredRole);
    return entry;
  }

  function transaction(operation) {
    return connection.transaction(operation, { readPreference: 'primary', timeoutMS: 5000 });
  }

  function writeWithMembership(req, operation) {
    const wid = requireId(req.params.wid);
    return transaction(async session => {
      // Serialize mutations so access checks and scoped references cannot race revocation or deletion.
      const workspace = await Workspace.findOneAndUpdate(
        { _id: wid }, { $inc: { writeVersion: 1 } }, { session, timestamps: false, returnDocument: 'after' },
      );
      if (!workspace) throw notFound();
      const entry = await membership(wid, req.userId, session);
      return operation(workspace, session, entry);
    });
  }

  function write(req, requiredRole, operation) {
    return writeWithMembership(req, (workspace, session, entry) => {
      requireRole(entry, requiredRole);
      return operation(workspace, session);
    });
  }

  return { read, write, writeWithMembership, transaction, requireRole };
}

module.exports = { createWorkspaceAccess };
