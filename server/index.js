import express from 'express';
import pg from 'pg';
import Stripe from 'stripe';
import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { exam, publicExam, publicQuestions, scoreAttempt, validAnswers } from './exam.js';

const { DATABASE_URL, BASE_URL = 'http://localhost:5173', STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_CCAR_F, PORT = 3000 } = process.env;
if (!DATABASE_URL) throw new Error('DATABASE_URL is required');
const baseUrl = new URL(BASE_URL);
if (!['http:', 'https:'].includes(baseUrl.protocol) || baseUrl.origin !== BASE_URL) throw new Error('BASE_URL must be an origin without a trailing slash');
if (process.env.NODE_ENV === 'production' && baseUrl.protocol !== 'https:') throw new Error('HTTPS BASE_URL is required in production');
const pool = new pg.Pool({ connectionString: DATABASE_URL });
await pool.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
const stripe = STRIPE_SECRET_KEY ? new Stripe(STRIPE_SECRET_KEY) : null;
const scrypt = promisify(scryptCallback);
const app = express();
app.disable('x-powered-by');
const hash = value => createHash('sha256').update(value).digest('hex');
const secureCookie = baseUrl.protocol === 'https:' ? '; Secure' : '';
const cookie = (value, age) => `session=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secureCookie}`;

app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  if (!stripe || !STRIPE_WEBHOOK_SECRET) return res.sendStatus(503);
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.get('stripe-signature'), STRIPE_WEBHOOK_SECRET);
  } catch {
    return res.sendStatus(400);
  }
  if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) {
    const session = event.data.object;
    if (session.payment_status === 'paid' && session.metadata?.examId === exam.id && session.metadata?.userId) {
      try {
        await pool.query(
          'INSERT INTO purchases (user_id, exam_id, checkout_session_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
          [session.metadata.userId, exam.id, session.id]
        );
      } catch (error) {
        console.error('Unable to fulfill checkout', error);
        return res.sendStatus(500);
      }
    }
  }
  res.sendStatus(200);
});

app.use(express.json({ limit: '32kb' }));
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('origin') !== baseUrl.origin) {
    return res.status(403).json({ error: 'Invalid request origin' });
  }
  next();
});

const authAttempts = new Map();
function limitAuth(req, res, next) {
  const now = Date.now();
  for (const [key, entry] of authAttempts) if (entry.until <= now) authAttempts.delete(key);
  const key = req.ip;
  const entry = authAttempts.get(key) || { count: 0, until: now + 15 * 60 * 1000 };
  entry.count++;
  authAttempts.set(key, entry);
  if (entry.count > 30) return res.status(429).json({ error: 'Too many requests. Try again later.' });
  next();
}

async function createSession(res, userId) {
  const token = randomBytes(32).toString('hex');
  await pool.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '7 days')", [hash(token), userId]);
  res.setHeader('Set-Cookie', cookie(token, 7 * 24 * 60 * 60));
}

async function authenticate(req, res, next) {
  const token = /(?:^|;\s*)session=([a-f0-9]{64})(?:;|$)/.exec(req.get('cookie') || '')?.[1];
  if (!token) return res.status(401).json({ error: 'Please sign in.' });
  const result = await pool.query('SELECT users.id, users.email FROM sessions JOIN users ON users.id = sessions.user_id WHERE token_hash = $1 AND expires_at > now()', [hash(token)]);
  if (!result.rows.length) return res.status(401).json({ error: 'Please sign in.' });
  req.user = result.rows[0];
  req.token = token;
  next();
}

app.post('/api/register', limitAuth, async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = req.body?.password;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof password !== 'string' || password.length < 12 || password.length > 128) {
    return res.status(400).json({ error: 'Enter a valid email and a password of 12–128 characters.' });
  }
  const salt = randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, 64);
  const id = randomUUID();
  try {
    await pool.query('INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3)', [id, email, `${salt}:${derived.toString('hex')}`]);
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'Unable to register with this email.' });
    throw error;
  }
  await createSession(res, id);
  res.status(201).json({ email });
});

app.post('/api/login', limitAuth, async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' && req.body.password.length <= 128 ? req.body.password : '';
  const result = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
  const [salt, stored] = (result.rows[0]?.password_hash || `${'0'.repeat(32)}:${'0'.repeat(128)}`).split(':');
  const derived = await scrypt(password, salt, 64);
  if (!result.rows.length || !timingSafeEqual(derived, Buffer.from(stored, 'hex'))) return res.status(401).json({ error: 'Invalid email or password.' });
  await createSession(res, result.rows[0].id);
  res.json({ email });
});

app.post('/api/logout', authenticate, async (req, res) => {
  await pool.query('DELETE FROM sessions WHERE token_hash = $1', [hash(req.token)]);
  res.setHeader('Set-Cookie', cookie('', 0));
  res.sendStatus(204);
});
app.get('/api/me', authenticate, (req, res) => res.json({ email: req.user.email }));

app.get('/api/exams', async (req, res) => res.json([publicExam(exam)]));
app.get('/api/access', authenticate, async (req, res) => {
  const purchases = await pool.query('SELECT exam_id FROM purchases WHERE user_id = $1', [req.user.id]);
  res.json({ exams: purchases.rows.map(row => row.exam_id) });
});
app.post('/api/exams/:id/checkout', authenticate, async (req, res) => {
  if (req.params.id !== exam.id) return res.sendStatus(404);
  if (!stripe || !STRIPE_PRICE_CCAR_F || !STRIPE_WEBHOOK_SECRET) return res.status(503).json({ error: 'Payments are not configured.' });
  const owned = await pool.query('SELECT 1 FROM purchases WHERE user_id = $1 AND exam_id = $2', [req.user.id, exam.id]);
  if (owned.rowCount) return res.status(409).json({ error: 'You already own this exam.' });
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    line_items: [{ price: STRIPE_PRICE_CCAR_F, quantity: 1 }],
    customer_email: req.user.email,
    metadata: { userId: req.user.id, examId: exam.id },
    success_url: `${BASE_URL}/?checkout=success`,
    cancel_url: `${BASE_URL}/?checkout=cancelled`
  });
  res.json({ url: session.url });
});

async function requireAccess(req, res, next) {
  if (req.params.id !== exam.id) return res.sendStatus(404);
  const owned = await pool.query('SELECT 1 FROM purchases WHERE user_id = $1 AND exam_id = $2', [req.user.id, exam.id]);
  if (!owned.rowCount) return res.status(403).json({ error: 'Purchase access to this exam first.' });
  next();
}

function attemptResponse(row) {
  return {
    id: row.id, examId: row.exam_id, startedAt: row.started_at, deadline: row.deadline,
    submittedAt: row.submitted_at, answers: row.answers,
    questions: row.submitted_at ? undefined : publicQuestions(row.questions),
    result: row.result
  };
}

async function finishExpired(client, userId, examId) {
  const active = await client.query('SELECT * FROM attempts WHERE user_id = $1 AND exam_id = $2 AND submitted_at IS NULL AND deadline <= clock_timestamp() FOR UPDATE', [userId, examId]);
  for (const row of active.rows) {
    await client.query('UPDATE attempts SET submitted_at = deadline, result = $1 WHERE id = $2', [JSON.stringify(scoreAttempt(row.questions, row.answers)), row.id]);
  }
}

app.post('/api/exams/:id/attempts', authenticate, requireAccess, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [req.user.id]);
    await finishExpired(client, req.user.id, exam.id);
    let active = await client.query('SELECT * FROM attempts WHERE user_id = $1 AND exam_id = $2 AND submitted_at IS NULL', [req.user.id, exam.id]);
    if (!active.rowCount) {
      active = await client.query("INSERT INTO attempts (id, user_id, exam_id, questions, deadline) VALUES ($1, $2, $3, $4, now() + $5 * interval '1 minute') RETURNING *", [randomUUID(), req.user.id, exam.id, JSON.stringify(exam.questions), exam.durationMinutes]);
    }
    await client.query('COMMIT');
    res.json(attemptResponse(active.rows[0]));
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
});

app.get('/api/exams/:id/attempts', authenticate, requireAccess, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await finishExpired(client, req.user.id, exam.id);
    const result = await client.query('SELECT * FROM attempts WHERE user_id = $1 AND exam_id = $2 ORDER BY started_at DESC', [req.user.id, exam.id]);
    await client.query('COMMIT');
    res.json(result.rows.map(attemptResponse));
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
});

app.post('/api/exams/:id/attempts/:attemptId', authenticate, requireAccess, async (req, res) => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.attemptId)) return res.sendStatus(404);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query('SELECT * FROM attempts WHERE id = $1 AND user_id = $2 AND exam_id = $3 FOR UPDATE', [req.params.attemptId, req.user.id, exam.id]);
    if (!found.rowCount) {
      await client.query('ROLLBACK');
      return res.sendStatus(404);
    }
    let row = found.rows[0];
    const { rows: [{ expired }] } = await client.query('SELECT deadline <= clock_timestamp() AS expired FROM attempts WHERE id = $1', [row.id]);
    if (!row.submitted_at) {
      if (!expired && !validAnswers(row.questions, req.body?.answers)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Invalid answers.' });
      }
      const answers = expired ? row.answers : req.body.answers;
      if (expired || req.body.submit === true) {
        const result = scoreAttempt(row.questions, answers);
        row = (await client.query('UPDATE attempts SET answers = $1, result = $2, submitted_at = CASE WHEN $4 THEN deadline ELSE clock_timestamp() END WHERE id = $3 RETURNING *', [JSON.stringify(answers), JSON.stringify(result), row.id, expired])).rows[0];
      } else {
        row = (await client.query('UPDATE attempts SET answers = $1 WHERE id = $2 RETURNING *', [JSON.stringify(answers), row.id])).rows[0];
      }
    }
    await client.query('COMMIT');
    res.json(attemptResponse(row));
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
});

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(new URL('../dist', import.meta.url).pathname));
  app.get('/{*path}', (req, res) => res.sendFile(new URL('../dist/index.html', import.meta.url).pathname));
}
app.use((error, req, res, next) => {
  console.error(error);
  res.status(error.status === 400 ? 400 : 500).json({ error: 'Request could not be completed.' });
});
app.listen(PORT, () => console.log(`Server listening on ${PORT}`));
