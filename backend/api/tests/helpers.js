import { jest } from '@jest/globals';
import { createApp } from '../app.js';

/**
 * A stand-in for the pg Pool. `respond(sql, params)` returns the rows for a
 * query (or throws to simulate a DB error). Calls are recorded on .query.mock.
 */
export function fakePool(respond = () => []) {
  return {
    query: jest.fn(async (sql, params) => ({ rows: await respond(sql, params) })),
  };
}

/** A stand-in for the Socket.io server: records every io.emit(event, payload). */
export function fakeIo() {
  return { emit: jest.fn() };
}

/** Builds the Express app with a fake pool and fake io. No network, no DB. */
export function buildApp({ respond, dbConnected = true } = {}) {
  const pool = fakePool(respond);
  const io = fakeIo();
  const app = createApp({ pool, dbConnected });
  app.locals.io = io;
  return { app, pool, io };
}

/** Events emitted on a fake io, as [eventName, payload] pairs. */
export function emitted(io, eventName) {
  return io.emit.mock.calls.filter(([ev]) => ev === eventName);
}
