import request from 'supertest';
import { buildApp, emitted } from './helpers.js';
import { MOCK_HOSPITALS } from '../simEngine.js';

const ROWS = [
  { id: 'h-1', name: 'Alpha Hospital', avail_icu_beds: 4, is_active: true },
  { id: 'h-2', name: 'Beta Hospital', avail_icu_beds: 0, is_active: true },
];

const VALID_RESOURCES = { avail_icu_beds: 3, avail_gen_beds: 20, avail_ventilators: 2, current_load_pct: 65 };

describe('GET /api/hospitals', () => {
  test('returns the rows from the database as an array', async () => {
    const { app, pool } = buildApp({ respond: () => ROWS });
    const res = await request(app).get('/api/hospitals');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(2);
    expect(res.body.map((h) => h.id)).toEqual(['h-1', 'h-2']);
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('falls back to mock hospitals when the database is not connected', async () => {
    const { app, pool } = buildApp({ dbConnected: false });
    const res = await request(app).get('/api/hospitals');
    expect(res.status).toBe(200);
    expect(res.body).toEqual(MOCK_HOSPITALS);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('falls back to mock hospitals when the query throws', async () => {
    const { app } = buildApp({ respond: () => { throw new Error('connection reset'); } });
    const res = await request(app).get('/api/hospitals');
    expect(res.status).toBe(200);
    expect(res.body).toEqual(MOCK_HOSPITALS);
  });
});

describe('GET /api/hospitals/:id', () => {
  test('returns one hospital, querying with a $1 placeholder', async () => {
    const { app, pool } = buildApp({ respond: (sql, params) => ROWS.filter((h) => h.id === params[0]) });
    const res = await request(app).get('/api/hospitals/h-2');
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Beta Hospital');
    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toMatch(/WHERE id = \$1/);
    expect(params).toEqual(['h-2']);
  });

  test('unknown id gives 404', async () => {
    const { app } = buildApp({ respond: () => [] });
    const res = await request(app).get('/api/hospitals/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Hospital not found', code: 'NOT_FOUND' });
  });
});

describe('PUT /api/hospitals/:id/resources', () => {
  test('valid body gives 200 and broadcasts hospital:status_update', async () => {
    const updated = { id: 'h-1', name: 'Alpha Hospital', ...VALID_RESOURCES };
    const { app, pool, io } = buildApp({ respond: () => [updated] });
    const res = await request(app).put('/api/hospitals/h-1/resources').send(VALID_RESOURCES);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(updated);
    expect(emitted(io, 'hospital:status_update')).toEqual([['hospital:status_update', updated]]);
    // values are passed as parameters, never concatenated into the SQL
    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toMatch(/WHERE id = \$5/);
    expect(params).toEqual([3, 20, 2, 65, 'h-1']);
  });

  test.each([
    ['missing fields', { avail_icu_beds: 3 }],
    ['a string where a number is expected', { ...VALID_RESOURCES, avail_icu_beds: 'three' }],
    ['a negative bed count', { ...VALID_RESOURCES, avail_gen_beds: -1 }],
    ['load above 100%', { ...VALID_RESOURCES, current_load_pct: 140 }],
    ['an empty body', {}],
  ])('invalid body (%s) gives 400 and touches neither DB nor sockets', async (_label, body) => {
    const { app, pool, io } = buildApp({ respond: () => [] });
    const res = await request(app).put('/api/hospitals/h-1/resources').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Invalid request body');
    expect(res.body.details.length).toBeGreaterThan(0);
    expect(pool.query).not.toHaveBeenCalled();
    expect(io.emit).not.toHaveBeenCalled();
  });

  test('unknown id gives 404 and broadcasts nothing', async () => {
    const { app, io } = buildApp({ respond: () => [] });
    const res = await request(app).put('/api/hospitals/nope/resources').send(VALID_RESOURCES);
    expect(res.status).toBe(404);
    expect(io.emit).not.toHaveBeenCalled();
  });
});

describe('health', () => {
  test('GET /health reports ok and whether the database is connected', async () => {
    const { app } = buildApp({ dbConnected: false });
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', db_connected: false });
    expect(typeof res.body.uptime).toBe('number');
  });
});
