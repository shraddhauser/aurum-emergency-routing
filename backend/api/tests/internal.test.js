import request from 'supertest';
import { createApp, INTERNAL_BROADCAST_EVENTS } from '../app.js';
import { fakeIo, fakePool } from './helpers.js';

const TOKEN = 'test-internal-token';

function build(internalToken = TOKEN) {
  const app = createApp({ pool: fakePool(), internalToken });
  const io = fakeIo();
  app.locals.io = io;
  return { app, io };
}

const send = (app, body, token) => {
  const req = request(app).post('/api/internal/broadcast');
  if (token !== undefined) req.set('X-Internal-Token', token);
  return req.send(body);
};

const DECISION = { event: 'routing:decision', payload: { patient_id: 'P-1', routed_to_hospital_id: 'h-1' } };

describe('POST /api/internal/broadcast', () => {
  test('with the right token and an allowed event, relays it to every client', async () => {
    const { app, io } = build();
    const res = await send(app, DECISION, TOKEN);
    expect(res.status).toBe(200);
    expect(io.emit).toHaveBeenCalledWith('routing:decision', DECISION.payload);
  });

  test('without a token gives 401 and broadcasts nothing', async () => {
    const { app, io } = build();
    const res = await send(app, DECISION);
    expect(res.status).toBe(401);
    expect(io.emit).not.toHaveBeenCalled();
  });

  test.each([['a wrong token', 'not-the-token'], ['a token of a different length', 'x'], ['an empty token', '']])(
    'with %s gives 401', async (_label, token) => {
      const { app, io } = build();
      const res = await send(app, DECISION, token);
      expect(res.status).toBe(401);
      expect(io.emit).not.toHaveBeenCalled();
    });

  test('an event outside the allow-list gives 400, even with the right token', async () => {
    const { app, io } = build();
    const res = await send(app, { event: 'routing:reroute', payload: { fake: true } }, TOKEN);
    expect(res.status).toBe(400);
    expect(io.emit).not.toHaveBeenCalled();
  });

  test.each([['a string payload', 'hi'], ['an array payload', [1, 2]], ['a numeric event', 42]])(
    'a malformed body (%s) gives 400', async (_label, value) => {
      const { app, io } = build();
      const body = typeof value === 'number' ? { event: value, payload: {} } : { event: 'message', payload: value };
      const res = await send(app, body, TOKEN);
      expect(res.status).toBe(400);
      expect(io.emit).not.toHaveBeenCalled();
    });

  test('missing payload gives 400', async () => {
    const { app } = build();
    const res = await send(app, { event: 'routing:decision' }, TOKEN);
    expect(res.status).toBe(400);
  });

  test('when INTERNAL_API_TOKEN is not configured the route refuses everything (503)', async () => {
    const { app, io } = build('');
    const res = await send(app, DECISION, '');
    expect(res.status).toBe(503);
    expect(io.emit).not.toHaveBeenCalled();
  });

  test('the allow-list is exactly the events the ML engine sends', () => {
    expect([...INTERNAL_BROADCAST_EVENTS].sort()).toEqual(['mce:triggered', 'message', 'roadblock:added', 'routing:decision']);
  });
});
