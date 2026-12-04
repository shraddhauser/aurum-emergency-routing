/**
 * Regression: with the real database connected, /api/hospitals returns rows
 * without specialists_on_duty and with DECIMAL lat/lng as strings. The
 * Resources page used to crash on them ("reading 'map'").
 */
import React from 'react';
import { test, expect, vi, beforeAll, afterEach } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';

vi.mock('react-map-gl/maplibre', () => {
  const Stub = ({ children }) => <div>{children}</div>;
  return { __esModule: true, default: Stub, Marker: Stub, Popup: Stub, Source: Stub, Layer: () => null,
    NavigationControl: () => null, FullscreenControl: () => null };
});
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));
vi.mock('socket.io-client', () => {
  const socket = { on: vi.fn(), off: vi.fn(), emit: vi.fn(), disconnect: vi.fn(), connected: false };
  return { io: vi.fn(() => socket), default: vi.fn(() => socket) };
});

const DB_ROW = {
  id: '3dfcae75-367f-4e3a-9148-960f1d0d3795', name: 'Ruby Hall Clinic (Trauma Center)', address: null,
  lat: '18.5362000', lng: '73.8741000', total_icu_beds: 50, avail_icu_beds: 10, total_gen_beds: 200,
  avail_gen_beds: 40, has_ventilator: true, avail_ventilators: 15, has_trauma_centre: true, has_cath_lab: true,
  has_neurosurgery: true, has_cardiac_surgery: true, current_load_pct: 75, is_active: true,
  last_updated_at: '2026-12-01T19:00:00.000Z',
};

beforeAll(() => {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  globalThis.fetch = vi.fn(async (url) => (String(url).endsWith('/api/hospitals')
    ? { ok: true, status: 200, json: async () => [DB_ROW] }
    : { ok: false, status: 503, json: async () => ({}) }));
});

afterEach(cleanup);

test.each(['/app/hospital/resources', '/app/hospital'])('%s renders database rows without crashing', async (path) => {
  const { default: App } = await import('../App.jsx');
  window.history.pushState({}, '', path);
  const errors = [];
  const spy = vi.spyOn(console, 'error').mockImplementation((...a) => errors.push(a.join(' ')));
  await act(async () => { render(<App />); });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });   // let fetchHospitals resolve
  spy.mockRestore();

  expect(errors.filter((e) => /error occurred|reading 'map'/i.test(e))).toEqual([]);
  expect(screen.getAllByText(/Ruby Hall Clinic \(Trauma Center\)/).length).toBeGreaterThan(0);
});
