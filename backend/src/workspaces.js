const express = require('express');
const { createRequestGuards, normalizeEmail } = require('./auth');
const { ApiError, notFound, readName, requireId, validationError } = require('./http');
const { createWorkspaceAccess } = require('./workspace-access');
const { createResourceRouter } = require('./resources');
const { createClassificationRouter } = require('./classifications');

const dependentCollections = ['resources', 'collections', 'tags', 'annotations', 'relationships'];

function presentWorkspace(workspace, role) {
  const { _id, name, ownerId, revision, createdAt, updatedAt } = workspace;
  return { id: String(_id), name, role, ownerId: String(ownerId), revision, createdAt, updatedAt };
}

function presentMember(user, role) {
  return { userId: String(user._id), email: user.emailNormalized, displayName: user.displayName, role };
}

function readRole(role) {
  if (role !== 'editor' && role !== 'viewer') throw validationError('role', 'Choose editor or viewer.');
  return role;
}

function assertEditableMember(workspace, userId) {
  if (workspace.ownerId.equals(userId)) {
    throw new ApiError(403, 'OWNER_LOCKED', 'The owner role cannot be changed.');
  }
}

function createWorkspaceRouter({ database, appOrigin, production }) {
  const { connection, User, Workspace, Membership } = database;
  const { readCookie, requireOrigin, requireDatabase, requireSession, requireCsrf, handleError } =
    createRequestGuards({ database, appOrigin, production, area: 'Workspace request' });
  const access = createWorkspaceAccess(database);
  const router = express.Router();
  router.use(...readCookie, requireDatabase, requireSession, (req, res, next) => {
    if (!['POST', 'PATCH', 'DELETE'].includes(req.method)) return next();
    return requireOrigin(req, res, () => requireCsrf(req, res, next));
  }, express.json({ limit: '128kb' }));

  router.post('/', async (req, res) => {
    const name = readName(req.body?.name);
    const workspace = await access.transaction(async session => {
      const workspace = await new Workspace({ name, ownerId: req.userId }).save({ session });
      await new Membership({ workspaceId: workspace._id, userId: req.userId, role: 'owner' }).save({ session });
      return workspace;
    });
    res.status(201).json({ workspace: presentWorkspace(workspace, 'owner') });
  });

  router.get('/', async (req, res) => {
    const memberships = await Membership.find({ userId: req.userId }).lean();
    const roles = new Map(memberships.map(entry => [String(entry.workspaceId), entry.role]));
    const workspaces = await Workspace.find({ _id: { $in: memberships.map(entry => entry.workspaceId) } })
      .sort({ updatedAt: -1, _id: -1 }).lean();
    res.json({ items: workspaces.map(workspace => presentWorkspace(workspace, roles.get(String(workspace._id)))) });
  });

  router.get('/:wid', async (req, res) => {
    const { workspaceId, role } = await access.read(req);
    const workspace = await Workspace.findById(workspaceId);
    if (!workspace) throw notFound();
    const memberCount = await Membership.countDocuments({ workspaceId });
    res.json({ workspace: { ...presentWorkspace(workspace, role), memberCount } });
  });

  router.patch('/:wid', async (req, res) => {
    const workspace = await access.write(req, 'owner', async (workspace, session) => {
      workspace.name = readName(req.body?.name);
      workspace.revision += 1;
      return workspace.save({ session });
    });
    res.json({ workspace: presentWorkspace(workspace, 'owner') });
  });

  router.delete('/:wid', async (req, res) => {
    await access.write(req, 'owner', async (workspace, session) => {
      if (req.body?.confirm !== true) throw validationError('confirm', 'Confirm workspace deletion.');
      const filter = { workspaceId: workspace._id };
      await Membership.deleteMany(filter, { session });
      for (const name of dependentCollections) {
        await connection.collection(name).deleteMany(filter, { session });
      }
      await workspace.deleteOne({ session });
    });
    res.status(204).end();
  });

  router.get('/:wid/members', async (req, res) => {
    const { workspaceId } = await access.read(req, 'owner');
    const memberships = await Membership.find({ workspaceId }).sort({ _id: 1 }).populate('userId');
    res.json({ items: memberships.filter(entry => entry.userId).map(entry => presentMember(entry.userId, entry.role)) });
  });

  router.post('/:wid/members', async (req, res) => {
    let member;
    try {
      member = await access.write(req, 'owner', async (workspace, session) => {
        const email = normalizeEmail(req.body?.email);
        if (!email) throw validationError('email', 'Enter a valid email address.');
        const role = readRole(req.body?.role);
        const user = await User.findOne({ emailNormalized: email }).session(session);
        if (!user) throw new ApiError(404, 'ACCOUNT_NOT_FOUND', 'No account uses this email.');
        await new Membership({ workspaceId: workspace._id, userId: user._id, role }).save({ session });
        return presentMember(user, role);
      });
    } catch (error) {
      if (error.code === 11000 && error.keyPattern?.userId) {
        throw new ApiError(409, 'MEMBERSHIP_EXISTS', 'This account is already a member.');
      }
      throw error;
    }
    res.status(201).json({ member });
  });

  router.patch('/:wid/members/:userId', async (req, res) => {
    const member = await access.write(req, 'owner', async (workspace, session) => {
      const userId = requireId(req.params.userId);
      assertEditableMember(workspace, userId);
      const role = readRole(req.body?.role);
      const user = await User.findById(userId).session(session);
      if (!user) throw notFound();
      const result = await Membership.updateOne({ workspaceId: workspace._id, userId }, { role }, { session });
      if (!result.matchedCount) throw notFound();
      return presentMember(user, role);
    });
    res.json({ member });
  });

  router.delete('/:wid/members/:userId', async (req, res) => {
    await access.write(req, 'owner', async (workspace, session) => {
      const userId = requireId(req.params.userId);
      assertEditableMember(workspace, userId);
      const result = await Membership.deleteOne({ workspaceId: workspace._id, userId }, { session });
      if (!result.deletedCount) throw notFound();
    });
    res.status(204).end();
  });

  router.use('/:wid/resources', createResourceRouter(database, access));
  router.use('/:wid/collections', createClassificationRouter(database, access, 'collection'));
  router.use('/:wid/tags', createClassificationRouter(database, access, 'tag'));
  router.use(handleError);
  return router;
}

module.exports = { createWorkspaceRouter };
