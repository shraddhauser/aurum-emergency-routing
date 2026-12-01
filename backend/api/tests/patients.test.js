import request from 'supertest';
import { buildApp, emitted } from './helpers.js';

const VITALS = {
  source: 'monitor',
  heart_rate: 128,
  systolic_bp: 175,
  diastolic_bp: 105,
  spo2: 91.5,
  respiratory_rate: 22,
  temperature: 37.4,
  gcs_score: 14,
};

// Echo the inserted values back the way Postgres RETURNING * would
const echoInsert = (sql, p) => [{
  id: 1, patient_id: p[0], source: p[1], heart_rate: p[2], systolic_bp: p[3], diastolic_bp: p[4],
  spo2: p[5], respiratory_rate: p[6], temperature: p[7], gcs_score: p[8],
}];

describe('POST /api/patients/:id/vitals', () => {
  test('stores the reading and broadcasts vitals:update with the patient_id', async () => {
    const { app, pool, io } = buildApp({ respond: echoInsert });
    const res = await request(app).post('/api/patients/P-SIM-01/vitals').send(VITALS);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ patient_id: 'P-SIM-01', heart_rate: 128, spo2: 91.5 });

    const events = emitted(io, 'vitals:update');
    expect(events).toHaveLength(1);
    const [, payload] = events[0];
    expect(payload.patient_id).toBe('P-SIM-01');
    expect(payload.vitals).toMatchObject({ heart_rate: 128, gcs_score: 14 });

    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toMatch(/VALUES \(\$1, \$2, \$3, \$4, \$5, \$6, \$7, \$8, \$9\)/);
    expect(params[0]).toBe('P-SIM-01');
  });

  test('source is optional', async () => {
    const { app } = buildApp({ respond: echoInsert });
    const { source, ...withoutSource } = VITALS;
    const res = await request(app).post('/api/patients/P-1/vitals').send(withoutSource);
    expect(res.status).toBe(201);
  });

  test.each([
    ['heart_rate'],
    ['spo2'],
    ['gcs_score'],
  ])('missing %s gives 400 and broadcasts nothing', async (field) => {
    const { app, pool, io } = buildApp({ respond: echoInsert });
    const body = { ...VITALS };
    delete body[field];
    const res = await request(app).post('/api/patients/P-1/vitals').send(body);
    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.field)).toContain(field);
    expect(pool.query).not.toHaveBeenCalled();
    expect(io.emit).not.toHaveBeenCalled();
  });

  test.each([
    ['SpO2 above 100', { spo2: 140 }],
    ['GCS below 3', { gcs_score: 2 }],
    ['non-numeric heart rate', { heart_rate: 'fast' }],
  ])('%s gives 400', async (_label, override) => {
    const { app } = buildApp({ respond: echoInsert });
    const res = await request(app).post('/api/patients/P-1/vitals').send({ ...VITALS, ...override });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/patients', () => {
  const echoPatient = (sql, p) => [{ id: 'uuid-1', session_code: p[0], ambulance_id: p[1], age: p[2], sex: p[3], chief_complaint: p[4] }];

  test('creates a patient with a generated session code', async () => {
    const { app, pool } = buildApp({ respond: echoPatient });
    const res = await request(app).post('/api/patients').send({ age: 58, sex: 'male', chief_complaint: 'chest pain' });
    expect(res.status).toBe(201);
    expect(res.body.session_code).toMatch(/^P-\d{8}-\d+$/);
    expect(pool.query.mock.calls[0][0]).toMatch(/VALUES \(\$1, \$2, \$3, \$4, \$5, \$6\)/);
  });

  test.each([
    ['no chief_complaint', { age: 40 }],
    ['a blank chief_complaint', { chief_complaint: '   ' }],
    ['age as a string', { chief_complaint: 'fall', age: 'forty' }],
    ['an unknown sex value', { chief_complaint: 'fall', sex: 'M' }],
    ['a non-UUID ambulance_id', { chief_complaint: 'fall', ambulance_id: "1; DROP TABLE patients" }],
  ])('%s gives 400 and never reaches the database', async (_label, body) => {
    const { app, pool } = buildApp({ respond: echoPatient });
    const res = await request(app).post('/api/patients').send(body);
    expect(res.status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });
});
