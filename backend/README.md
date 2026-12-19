# ASSIGNED API

Use Node.js 24 and a local MongoDB instance. From `backend/`, run `npm ci` and `npm run dev`. The API listens on port 3000 by default. Copy `.env.example` to `.env` to override the defaults. Auth initializes MongoDB and its indexes on first use. `GET /` remains available independently of MongoDB.

The auth API lives under `/api/v1/auth`. `POST /register` and `POST /login` accept JSON and set the session cookie. `GET /me` restores the current user and CSRF token. Send that token as `X-CSRF-Token` on `POST /logout`. Use the same browser origin for the client and API. In development, the Vite proxy forwards `/api` and the default allowed origin is `http://localhost:5173`. In production, set `NODE_ENV=production` and `APP_ORIGIN` to the exact HTTPS browser origin.

Registration and login have separate per-IP limits of ten attempts per fifteen minutes. The counters live in the API process and use the connection's client address. Use a shared limiter and configure trusted proxy addresses before running multiple instances or accepting traffic through a production proxy.

Run `npm test` to exercise the HTTP API against MongoDB. Tests default to `mongodb://127.0.0.1:27017` and accept `TEST_MONGODB_URI` for a dedicated test instance. They create and remove a randomly named test database.

Workspace writes require a MongoDB replica set because ownership and cascading deletes use transactions. For local development, point `MONGODB_URI` at a local replica set, for example `mongodb://127.0.0.1:27017/assigned?replicaSet=assigned-dev`. Point `TEST_MONGODB_URI` at a dedicated replica set to run the workspace integration tests. Standalone MongoDB still supports the auth routes and health check.

To run the API and MongoDB together without Atlas, from the repository root run `docker compose up --build -d`. Compose starts MongoDB 7 as a one-node replica set named `rs0` and the API on `127.0.0.1:3000`. The database port stays inside Compose, so a MongoDB already listening on this machine is left alone. The API container uses `mongodb://mongo:27017/assigned?replicaSet=rs0`. Set `APP_ORIGIN` to the frontend origin before a production start, for example `APP_ORIGIN=https://example.com NODE_ENV=production docker compose up --build -d`. `GET /` stays up when MongoDB is down. `GET /api/v1/auth/me` returns 401 when the database is ready and 503 when it is not. Data is kept in the `assigned_mongo` volume. Stop the stack with `docker compose down`. `docker compose down -v` deletes that database.

Resource create, detail, and update return `{resource}`. The resource list returns `{items, page, limit, total}`, with page 1 and limit 20 by default and a limit cap of 100. On PATCH, omit fields to keep them. Send `null` to clear description, optional URL, or metadata. Optional URLs also accept an empty string to clear. A supplied metadata object replaces the previous one. Changing type clears the previous type-specific fields and requires the fields mandatory for the new type.

Under a workspace, `/collections` and `/tags` return `{items}` on list and `{collection}` or `{tag}` on create and rename. Resource POST and PATCH accept `collectionId` and `tagIds`. Clear them with `null` and `[]` respectively. All assigned ids must exist in the resource's workspace.
