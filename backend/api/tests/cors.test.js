import request from 'supertest';
import { createApp, parseCorsOrigins, DEFAULT_CORS_ORIGINS } from '../app.js';
import { fakePool } from './helpers.js';

const app = createApp({ pool: fakePool(), corsOrigins: ['https://aurum.example'] });

test('an allowed origin gets Access-Control-Allow-Origin', async () => {
  const res = await request(app).get('/health').set('Origin', 'https://aurum.example');
  expect(res.headers['access-control-allow-origin']).toBe('https://aurum.example');
});

test('any other origin gets no CORS header (the browser blocks it)', async () => {
  const res = await request(app).get('/health').set('Origin', 'https://evil.example');
  expect(res.headers['access-control-allow-origin']).toBeUndefined();
});

test('preflight for an allowed origin succeeds', async () => {
  const res = await request(app).options('/api/hospitals/h-1/resources')
    .set('Origin', 'https://aurum.example').set('Access-Control-Request-Method', 'PUT');
  expect(res.status).toBe(204);
  expect(res.headers['access-control-allow-origin']).toBe('https://aurum.example');
});

test('CORS_ORIGINS is parsed as a comma-separated list, defaulting to the local frontend', () => {
  expect(parseCorsOrigins(' https://a.example , https://b.example,')).toEqual(['https://a.example', 'https://b.example']);
  expect(parseCorsOrigins('')).toEqual(DEFAULT_CORS_ORIGINS);
  expect(parseCorsOrigins(undefined)).toEqual(DEFAULT_CORS_ORIGINS);
});
