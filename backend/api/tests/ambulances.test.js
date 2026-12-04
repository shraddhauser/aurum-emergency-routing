import request from 'supertest';
import { buildApp, emitted } from './helpers.js';
import { MOCK_AMBULANCE } from '../simEngine.js';

describe('PUT /api/ambulances/:id/location', () => {
  test('updates the row and broadcasts ambulance:location_broadcast with lat/lng', async () => {
    const row = { id: 'amb-1', current_lat: 18.52, current_lng: 73.85 };
    const { app, pool, io } = buildApp({ respond: () => [row] });
    const res = await request(app).put('/api/ambulances/amb-1/location').send({ lat: 18.52, lng: 73.85 });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(row);
    expect(emitted(io, 'ambulance:location_broadcast')).toEqual([
      ['ambulance:location_broadcast', { ambulance_id: 'amb-1', lat: 18.52, lng: 73.85 }],
    ]);
    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toMatch(/WHERE id = \$3/);
    expect(params).toEqual([18.52, 73.85, 'amb-1']);
  });

  test.each([
    ['non-numeric lat', { lat: 'north', lng: 73.85 }],
    ['lat as a numeric string', { lat: '18.52', lng: 73.85 }],
    ['lat out of range', { lat: 95, lng: 73.85 }],
    ['lng out of range', { lat: 18.52, lng: -200 }],
    ['missing lng', { lat: 18.52 }],
  ])('%s gives 400 and broadcasts nothing', async (_label, body) => {
    const { app, pool, io } = buildApp({ respond: () => [] });
    const res = await request(app).put('/api/ambulances/amb-1/location').send(body);
    expect(res.status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
    expect(io.emit).not.toHaveBeenCalled();
  });
});

describe('GET /api/ambulances', () => {
  test('returns database rows when connected', async () => {
    const { app } = buildApp({ respond: () => [{ id: 'amb-1' }, { id: 'amb-2' }] });
    const res = await request(app).get('/api/ambulances');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
  });

  test('falls back to the mock ambulance without a database', async () => {
    const { app } = buildApp({ dbConnected: false });
    const res = await request(app).get('/api/ambulances');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([MOCK_AMBULANCE]);
  });
});
