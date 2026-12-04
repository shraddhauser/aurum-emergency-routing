import { readFileSync } from 'fs';
import request from 'supertest';
import { buildApp } from './helpers.js';

const INJECTION = "x' OR '1'='1'; DROP TABLE hospitals; --";

const VITALS = { heart_rate: 90, systolic_bp: 120, diastolic_bp: 80, spo2: 97, respiratory_rate: 16, temperature: 37, gcs_score: 15 };

const ROUTES = [
  ['GET /api/hospitals/:id', (app, id) => request(app).get(`/api/hospitals/${encodeURIComponent(id)}`)],
  ['PUT /api/hospitals/:id/resources', (app, id) => request(app).put(`/api/hospitals/${encodeURIComponent(id)}/resources`)
    .send({ avail_icu_beds: 1, avail_gen_beds: 1, avail_ventilators: 1, current_load_pct: 10 })],
  ['POST /api/patients/:id/vitals', (app, id) => request(app).post(`/api/patients/${encodeURIComponent(id)}/vitals`).send(VITALS)],
  ['PUT /api/ambulances/:id/location', (app, id) => request(app).put(`/api/ambulances/${encodeURIComponent(id)}/location`)
    .send({ lat: 18.5, lng: 73.8 })],
];

describe('a malicious id is passed as a parameter, never spliced into SQL', () => {
  test.each(ROUTES)('%s', async (_name, call) => {
    const { app, pool } = buildApp({ respond: () => [] });
    const res = await call(app, INJECTION);

    expect(res.status).toBeLessThan(500);
    expect(pool.query).toHaveBeenCalled();
    for (const [sql, params] of pool.query.mock.calls) {
      expect(sql).not.toContain('DROP TABLE');
      expect(sql).not.toContain(INJECTION);
      expect(params).toContain(INJECTION);
    }
  });
});

test('no pool.query call in app.js builds its SQL with ${...} interpolation', () => {
  const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const calls = src.split('pool.query(').slice(1).map((rest) => rest.slice(0, rest.indexOf(');')));
  expect(calls.length).toBeGreaterThanOrEqual(7);
  for (const call of calls) {
    const sqlLiteral = call.split(/,\s*\[/)[0];
    expect(sqlLiteral).not.toMatch(/\$\{/);
  }
});
