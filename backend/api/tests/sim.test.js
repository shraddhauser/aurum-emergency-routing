import { jest } from '@jest/globals';
import request from 'supertest';
import { buildApp, emitted } from './helpers.js';
import { stopSim01 } from '../simEngine.js';

// Sim_01 is a scripted timeline (backend/api/simEngine.js):
//   T+2s routing:decision -> T+15s patient loaded -> T+25s routing:reroute -> T+36s arrival
// Fake timers let the test walk through 36 simulated seconds instantly.
// supertest needs real nextTick/setImmediate, so those stay real.

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
});

afterEach(() => {
  stopSim01();
  jest.useRealTimers();
});

const names = (io) => io.emit.mock.calls.map(([ev]) => ev);

test('start emits routing:decision at T+2s and routing:reroute at T+25s', async () => {
  const { app, io } = buildApp();
  const res = await request(app).post('/api/sim/01/start');
  expect(res.status).toBe(200);

  jest.advanceTimersByTime(1999);
  expect(emitted(io, 'routing:decision')).toHaveLength(0);

  jest.advanceTimersByTime(1);
  const decision = emitted(io, 'routing:decision');
  expect(decision).toHaveLength(1);
  expect(decision[0][1]).toMatchObject({ sim_id: 'Sim_01', assigned_hospital: { id: 'H-02' } });

  jest.advanceTimersByTime(25000 - 2000 - 1);
  expect(emitted(io, 'routing:reroute')).toHaveLength(0);

  jest.advanceTimersByTime(1);
  const reroute = emitted(io, 'routing:reroute');
  expect(reroute).toHaveLength(1);
  // rerouted to the hospital with a Cath Lab
  expect(reroute[0][1].new_assigned_hospital).toMatchObject({ id: 'H-01', hasCathLab: true });

  // decision comes before reroute
  expect(names(io).indexOf('routing:decision')).toBeLessThan(names(io).indexOf('routing:reroute'));
});

test('the ambulance moves between scripted steps and arrives at T+36s', async () => {
  const { app, io } = buildApp();
  await request(app).post('/api/sim/01/start');

  jest.advanceTimersByTime(10000);
  expect(emitted(io, 'ambulance:location_broadcast').length).toBeGreaterThan(5);

  jest.advanceTimersByTime(26000);
  const arrival = emitted(io, 'hospital:status_update');
  expect(arrival).toHaveLength(1);
  expect(arrival[0][1]).toMatchObject({ id: 'H-01' });
});

test('stop halts all further emissions', async () => {
  const { app, io } = buildApp();
  await request(app).post('/api/sim/01/start');

  jest.advanceTimersByTime(5000); // decision sent, ambulance animating
  expect(emitted(io, 'routing:decision')).toHaveLength(1);

  const res = await request(app).post('/api/sim/01/stop');
  expect(res.status).toBe(200);

  const countAtStop = io.emit.mock.calls.length;
  jest.advanceTimersByTime(60000);
  expect(io.emit.mock.calls.length).toBe(countAtStop);
  expect(emitted(io, 'routing:reroute')).toHaveLength(0);
  expect(jest.getTimerCount()).toBe(0);
});

test('a second start while running does not double the timeline', async () => {
  const { app, io } = buildApp();
  await request(app).post('/api/sim/01/start');
  await request(app).post('/api/sim/01/start');
  jest.advanceTimersByTime(3000);
  expect(emitted(io, 'routing:decision')).toHaveLength(1);
});

test('the sim can be started again after a stop', async () => {
  const { app, io } = buildApp();
  await request(app).post('/api/sim/01/start');
  await request(app).post('/api/sim/01/stop');
  await request(app).post('/api/sim/01/start');
  jest.advanceTimersByTime(2000);
  expect(emitted(io, 'routing:decision')).toHaveLength(1);
});
