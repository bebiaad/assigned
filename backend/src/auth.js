const { createHash, createHmac, randomBytes, timingSafeEqual } = require('node:crypto');
const argon2 = require('argon2');
const cookieParser = require('cookie-parser');
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { createErrorHandler, sendError } = require('./http');

const cookieName = 'assigned_session';
const sessionLifetime = 7 * 24 * 60 * 60 * 1000;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const passwordOptions = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };

function unauthenticated(res) {
  return sendError(res, 401, 'UNAUTHENTICATED', 'Sign in required.');
}

function attemptLimit() {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    ipv6Subnet: false,
    legacyHeaders: false,
    standardHeaders: 'draft-8',
    validate: { xForwardedForHeader: false, forwardedHeader: false },
    handler: (req, res) => sendError(res, 429, 'RATE_LIMITED', 'Too many attempts. Try again later.'),
  });
}

function normalizeEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return email.length <= 254 && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(email) ? email : null;
}

function validateCredentials(body, registering) {
  const email = normalizeEmail(body?.email);
  const password = body?.password;
  const details = [];
  if (!email) {
    details.push({ field: 'email', message: 'Enter a valid email address.' });
  }
  if (typeof password !== 'string') {
    details.push({ field: 'password', message: 'Enter a password.' });
  } else if (registering && (password.length < 12 || password.length > 128)) {
    details.push({ field: 'password', message: 'Use 12 to 128 characters.' });
  }

  let displayName = email?.split('@', 1)[0].slice(0, 80);
  if (registering && body?.displayName !== undefined) {
    displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
    if (!displayName || displayName.length > 80) {
      details.push({ field: 'displayName', message: 'Enter a name with 1 to 80 characters.' });
    }
  }
  return { email, password, displayName, details };
}

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

function csrfFor(token) {
  // Derive the same token on /me without storing either raw token.
  return createHmac('sha256', token).update('assigned-session-csrf-v1').digest('base64url');
}

function liveSession(token) {
  return { tokenHash: digest(token), expiresAt: { $gt: new Date() } };
}

function sessionData(userId) {
  const token = randomBytes(32).toString('base64url');
  const csrfToken = csrfFor(token);
  const record = {
    userId,
    tokenHash: digest(token),
    csrfTokenHash: digest(csrfToken),
    expiresAt: new Date(Date.now() + sessionLifetime),
  };
  return { token, csrfToken, record };
}

function sessionResponse(user, csrfToken) {
  return { user: { id: String(user._id), email: user.emailNormalized, displayName: user.displayName }, csrfToken };
}

function hasCsrfToken(req, session) {
  const token = req.get('X-CSRF-Token');
  return typeof token === 'string' && tokenPattern.test(token) && timingSafeEqual(
    Buffer.from(digest(token), 'hex'), Buffer.from(session.csrfTokenHash, 'hex'),
  );
}

function createRequestGuards({ database, appOrigin, production, area }) {
  const unavailableMessage = area === 'Authentication'
    ? 'Authentication is temporarily unavailable.'
    : 'Workspace data is temporarily unavailable.';

  function requireOrigin(req, res, next) {
    const origin = req.get('Origin');
    if (origin !== appOrigin && (origin !== undefined || production)) {
      return sendError(res, 403, 'ORIGIN_REJECTED', 'Request origin is not allowed.');
    }
    next();
  }

  async function requireDatabase(req, res, next) {
    if (!await database.ready()) return sendError(res, 503, 'SERVICE_UNAVAILABLE', unavailableMessage);
    next();
  }

  function readCookie(req, res, next) {
    res.set('Cache-Control', 'no-store');
    const token = req.cookies[cookieName];
    if (typeof token === 'string' && tokenPattern.test(token)) req.sessionToken = token;
    next();
  }

  async function requireSession(req, res, next) {
    const session = req.sessionToken && await database.Session.findOne(liveSession(req.sessionToken));
    if (!session || !await database.User.exists({ _id: session.userId })) return unauthenticated(res);
    req.userId = session.userId;
    req.authSession = session;
    next();
  }

  function requireCsrf(req, res, next) {
    if (!hasCsrfToken(req, req.authSession)) return sendError(res, 403, 'CSRF_FAILED', 'Invalid CSRF token.');
    next();
  }

  return {
    readCookie: [cookieParser(), readCookie],
    requireOrigin,
    requireDatabase,
    requireSession,
    requireCsrf,
    handleError: createErrorHandler(database.connection, area, unavailableMessage),
  };
}

function createAuthRouter({ database, appOrigin, production }) {
  const { User, Session } = database;
  const { readCookie, requireOrigin, requireDatabase, handleError } = createRequestGuards({
    database, appOrigin, production, area: 'Authentication',
  });
  const router = express.Router();
  const json = express.json({ limit: '8kb' });
  const cookieOptions = { httpOnly: true, secure: production, sameSite: 'lax', path: '/' };
  let dummyHash;

  function setSession(res, status, user, { token, csrfToken }) {
    return res.cookie(cookieName, token, { ...cookieOptions, maxAge: sessionLifetime })
      .status(status).json(sessionResponse(user, csrfToken));
  }

  router.use(...readCookie);

  router.post('/register', requireOrigin, requireDatabase, attemptLimit(), json, async (req, res) => {
    const { email, password, displayName, details } = validateCredentials(req.body, true);
    if (details.length) return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid input', details);

    const passwordHash = await argon2.hash(password, passwordOptions);
    const user = new User({ emailNormalized: email, passwordHash, displayName });
    const session = sessionData(user._id);
    // Hold back the cookie until both writes succeed. The TTL cleans up an orphan after an outage.
    const savedSession = await Session.create(session.record);
    try {
      await user.save();
    } catch (error) {
      await Session.deleteOne({ _id: savedSession._id }).catch(() => {});
      if (error.code === 11000 && error.keyPattern?.emailNormalized) {
        const message = 'An account with this email already exists.';
        return sendError(res, 409, 'EMAIL_IN_USE', message, [{ field: 'email', message }]);
      }
      throw error;
    }
    return setSession(res, 201, user, session);
  });

  router.post('/login', requireOrigin, requireDatabase, attemptLimit(), json, async (req, res) => {
    const { email, password, details } = validateCredentials(req.body, false);
    if (details.length) return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid input', details);

    const user = await User.findOne({ emailNormalized: email }).select('+passwordHash');
    const fallbackHash = await (dummyHash ??= argon2.hash(randomBytes(32), passwordOptions));
    const valid = await argon2.verify(user?.passwordHash ?? fallbackHash, password);
    if (!user || !valid) {
      return sendError(res, 401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }

    const session = sessionData(user._id);
    // Replace a live session in one write so failure leaves the previous session usable.
    if (req.sessionToken) {
      const result = await Session.updateOne(liveSession(req.sessionToken), { $set: session.record });
      if (result.matchedCount) return setSession(res, 200, user, session);
    }
    await Session.create(session.record);
    return setSession(res, 200, user, session);
  });

  router.get('/me', requireDatabase, async (req, res) => {
    if (!req.sessionToken) return unauthenticated(res);
    const session = await Session.findOne(liveSession(req.sessionToken));
    if (!session) return unauthenticated(res);
    const user = await User.findById(session.userId);
    if (!user) return unauthenticated(res);
    return res.json(sessionResponse(user, csrfFor(req.sessionToken)));
  });

  router.post('/logout', requireOrigin, requireDatabase, async (req, res) => {
    const session = req.sessionToken && await Session.findOne(liveSession(req.sessionToken));
    if (!session) {
      res.clearCookie(cookieName, cookieOptions);
      return unauthenticated(res);
    }
    if (!hasCsrfToken(req, session)) {
      return sendError(res, 403, 'CSRF_FAILED', 'Invalid CSRF token.');
    }

    const result = await Session.deleteOne(liveSession(req.sessionToken));
    res.clearCookie(cookieName, cookieOptions);
    if (!result.deletedCount) return unauthenticated(res);
    return res.status(204).end();
  });

  router.use(handleError);

  return router;
}

module.exports = { createAuthRouter, createRequestGuards, normalizeEmail };
