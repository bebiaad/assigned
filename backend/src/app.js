const express = require('express');
const { createAuthRouter } = require('./auth');
const { createDatabase } = require('./db');
const { createWorkspaceRouter } = require('./workspaces');

function createApp({
  database = createDatabase(process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/assigned'),
  appOrigin = process.env.APP_ORIGIN ?? 'http://localhost:5173',
  production = process.env.NODE_ENV === 'production',
} = {}) {
  const app = express();

  app.get('/', (req, res) => {
    res.send('Hello, World!');
  });
  app.use('/api/v1/auth', createAuthRouter({ database, appOrigin, production }));

  app.use('/api/v1/workspaces', createWorkspaceRouter({ database, appOrigin, production }));

  return app;
}

module.exports = { createApp };
