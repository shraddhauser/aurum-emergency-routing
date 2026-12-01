/**
 * Smoke test: every app route renders without crashing.
 * jsdom has no WebGL and there is no backend, so the map library, the
 * Socket.io client and fetch are replaced with inert stubs.
 */
import React from 'react';
import { describe, test, expect, vi, beforeAll, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';

vi.mock('react-map-gl/maplibre', () => {
  const Stub = ({ children }) => <div data-testid="map-stub">{children}</div>;
  return {
    __esModule: true,
    default: Stub,
    Marker: Stub, Popup: Stub, Source: Stub, Layer: () => null,
    NavigationControl: () => null, FullscreenControl: () => null,
  };
});
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));

vi.mock('socket.io-client', () => {
  const socket = { on: vi.fn(), off: vi.fn(), emit: vi.fn(), disconnect: vi.fn(), connected: false };
  return { io: vi.fn(() => socket), default: vi.fn(() => socket) };
});

beforeAll(() => {
  // Recharts warns that jsdom has no layout size; not a failure
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  globalThis.fetch = vi.fn(async () => ({ ok: false, status: 503, json: async () => [] }));
  window.HTMLMediaElement.prototype.play = () => Promise.resolve();
  window.scrollTo = () => {};
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const ROUTES = [
  '/',
  '/app/hospital',
  '/app/hospital/resources',
  '/app/hospital/incidents',
  '/app/hospital/analytics',
  '/app/hospital/mce',
  '/app/ambulance',
  '/app/ambulance/dispatch',
  '/app/ambulance/mce',
  '/app/monitor',
];

describe('every route renders', () => {
  test.each(ROUTES)('%s', async (path) => {
    const { default: App } = await import('../App.jsx');
    window.history.pushState({}, '', path);
    const errors = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...args) => errors.push(args.join(' ')));

    let container;
    await act(async () => {
      ({ container } = render(<App />));
    });

    spy.mockRestore();
    expect(container.innerHTML.length).toBeGreaterThan(100);
    expect(window.location.pathname).toBe(path); // not bounced to the fallback route
    expect(errors.filter((e) => /error occurred|Uncaught|is not defined/i.test(e))).toEqual([]);
  });
});
