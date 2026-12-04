import { jest } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../app.js';
import { fakeIo, fakePool } from './helpers.js';

// A pool whose every query fails with the given error
function appFailingWith(err) {
  const pool = { query: jest.fn(async () => { throw err; }) };
  const logger = { error: jest.fn(), warn: jest.fn(), info: jest.fn() };
  const app = createApp({ pool, dbConnected: true, logger });
  app.locals.io = fakeIo();
  return { app, logger };
}

const VITALS = { heart_rate: 90, systolic_bp: 120, diastolic_bp: 80, spo2: 97, respiratory_rate: 16, temperature: 37, gcs_score: 15 };

test('an unexpected DB error gives 500 { error, code } without leaking its message or stack', async () => {
  const err = new Error('relation "vitals_stream" does not exist at /srv/secret/path.js:12');
  const { app, logger } = appFailingWith(err);
  const res = await request(app).post('/api/patients/P-1/vitals').send(VITALS);

  expect(res.status).toBe(500);
  expect(res.body).toEqual({ error: 'Internal server error', code: 'INTERNAL_ERROR' });
  expect(JSON.stringify(res.body)).not.toMatch(/vitals_stream|secret|\.js/);
  expect(logger.error).toHaveBeenCalledTimes(1); // the details are logged server-side instead
});

test('a malformed id (Postgres 22P02) gives 400 INVALID_ID, not a leaked driver message', async () => {
  const { app } = appFailingWith(Object.assign(new Error('invalid input syntax for type uuid: "x\' OR 1=1"'), { code: '22P02' }));
  const res = await request(app).put('/api/ambulances/not-a-uuid/location').send({ lat: 18.5, lng: 73.8 });
  expect(res.status).toBe(400);
  expect(res.body).toEqual({ error: 'Invalid id', code: 'INVALID_ID' });
});

test('GET /api/hospitals/:id with a malformed id still checks the mock hospitals first', async () => {
  const { app } = appFailingWith(Object.assign(new Error('bad uuid'), { code: '22P02' }));
  const res = await request(app).get('/api/hospitals/H-01'); // the Sim_01 mock id
  expect(res.status).toBe(200);
  expect(res.body.id).toBe('H-01');
});

test('database unreachable gives 503 DB_UNAVAILABLE', async () => {
  const { app } = appFailingWith(Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' }));
  const res = await request(app).post('/api/patients').send({ chief_complaint: 'fall' });
  expect(res.status).toBe(503);
  expect(res.body).toEqual({ error: 'Database unavailable', code: 'DB_UNAVAILABLE' });
});

test('malformed JSON gives 400 INVALID_JSON with no stack trace', async () => {
  const app = createApp({ pool: fakePool() });
  const res = await request(app).post('/api/patients').set('Content-Type', 'application/json').send('{"chief_complaint": ');
  expect(res.status).toBe(400);
  expect(res.body).toEqual({ error: 'Request body is not valid JSON', code: 'INVALID_JSON' });
  expect(res.text).not.toMatch(/at .*\(|node_modules/);
});

test('an unknown route gives a JSON 404', async () => {
  const app = createApp({ pool: fakePool() });
  const res = await request(app).get('/api/nope');
  expect(res.status).toBe(404);
  expect(res.body).toEqual({ error: 'No route for GET /api/nope', code: 'NOT_FOUND' });
});

test('validation errors carry code VALIDATION_ERROR', async () => {
  const app = createApp({ pool: fakePool() });
  const res = await request(app).put('/api/ambulances/a/location').send({ lat: 'x' });
  expect(res.status).toBe(400);
  expect(res.body.code).toBe('VALIDATION_ERROR');
});
