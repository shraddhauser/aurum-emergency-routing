import { createServer } from 'http';
import { io as connect } from 'socket.io-client';
import { createApp, createSocketServer } from '../app.js';
import { fakePool } from './helpers.js';

// Real Socket.io server on a random local port; real clients connect to it.
let httpServer;
let io;
let url;
const clients = [];

function client() {
  const c = connect(url, { transports: ['websocket'], forceNew: true, reconnection: false });
  clients.push(c);
  return new Promise((resolve, reject) => {
    c.on('connect', () => resolve(c));
    c.on('connect_error', reject);
  });
}

function nextEvent(socket, event, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`no ${event} within ${timeoutMs} ms`)), timeoutMs);
    socket.once(event, (payload) => { clearTimeout(t); resolve(payload); });
  });
}

const waitFor = async (check, timeoutMs = 2000) => {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('condition not met in time');
    await new Promise((r) => setTimeout(r, 10));
  }
};

beforeAll((done) => {
  const app = createApp({ pool: fakePool() });
  httpServer = createServer(app);
  io = createSocketServer(httpServer, app);
  httpServer.listen(0, '127.0.0.1', () => {
    url = `http://127.0.0.1:${httpServer.address().port}`;
    done();
  });
});

afterEach(() => {
  while (clients.length) clients.pop().close();
});

afterAll((done) => {
  io.close();
  httpServer.close(done);
});

test('a client can connect to the hub', async () => {
  const c = await client();
  expect(c.connected).toBe(true);
  await waitFor(() => io.engine.clientsCount === 1);
});

test('ambulance:location from one client reaches another as ambulance:location_broadcast', async () => {
  const driver = await client();
  const hospital = await client();
  const received = nextEvent(hospital, 'ambulance:location_broadcast');

  const update = { ambulance_id: 'AMB-002', lat: 18.5204, lng: 73.8567 };
  driver.emit('ambulance:location', update);

  await expect(received).resolves.toEqual(update);
});

test('disconnects are handled and the hub keeps serving the remaining clients', async () => {
  const leaving = await client();
  const staying = await client();
  await waitFor(() => io.engine.clientsCount === 2);

  leaving.close();
  await waitFor(() => io.engine.clientsCount === 1);

  const received = nextEvent(staying, 'ambulance:location_broadcast');
  staying.emit('ambulance:location', { ambulance_id: 'AMB-001', lat: 18.5, lng: 73.8 });
  await expect(received).resolves.toMatchObject({ ambulance_id: 'AMB-001' });
});

describe('ambulance:location validation', () => {
  const silentFor = (socket, event, ms = 300) => new Promise((resolve, reject) => {
    const onEvent = (p) => reject(new Error(`unexpected ${event}: ${JSON.stringify(p)}`));
    socket.once(event, onEvent);
    setTimeout(() => { socket.off(event, onEvent); resolve(); }, ms);
  });

  test.each([
    ['non-numeric lat', { ambulance_id: 'AMB-1', lat: 'north', lng: 73.8 }],
    ['lat out of range', { ambulance_id: 'AMB-1', lat: 123, lng: 73.8 }],
    ['missing ambulance_id', { lat: 18.5, lng: 73.8 }],
    ['empty ambulance_id', { ambulance_id: '', lat: 18.5, lng: 73.8 }],
    ['not an object', 'hello'],
  ])('drops a message with %s', async (_label, bad) => {
    const driver = await client();
    const hospital = await client();
    const nothing = silentFor(hospital, 'ambulance:location_broadcast');
    driver.emit('ambulance:location', bad);
    await nothing;
  });

  test('re-broadcasts only the known fields', async () => {
    const driver = await client();
    const hospital = await client();
    const received = nextEvent(hospital, 'ambulance:location_broadcast');
    driver.emit('ambulance:location', { ambulance_id: 'AMB-1', lat: 18.5, lng: 73.8, injected: '<script>' });
    await expect(received).resolves.toEqual({ ambulance_id: 'AMB-1', lat: 18.5, lng: 73.8 });
  });
});
