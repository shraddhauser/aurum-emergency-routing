import express from 'express';
import { Server } from 'socket.io';
import cors from 'cors';
import { timingSafeEqual } from 'crypto';
import { runSim01, stopSim01, MOCK_HOSPITALS, MOCK_AMBULANCE } from './simEngine.js';
import { setupSwagger } from './swaggerDoc.js';
import { sendError, notFoundHandler, errorHandler } from './errors.js';
import { logger as defaultLogger } from './logger.js';
import {
  validateBody, hospitalResourcesSchema, vitalsSchema, locationSchema, ambulanceLocationMessageSchema,
  newPatientSchema, internalBroadcastSchema,
} from './validation.js';

/**
 * Builds the Express app. The pg pool is injected so tests can pass a fake.
 * Shared state lives on app.locals:
 *   - dbConnected: whether the pool reached Postgres (else routes fall back to mock data)
 *   - io: the Socket.io server, attached by createSocketServer()
 */
// Events the ML engine may ask the hub to broadcast (see docs/EVENTS.md)
export const INTERNAL_BROADCAST_EVENTS = ['routing:decision', 'roadblock:added', 'mce:triggered', 'message'];

export const DEFAULT_CORS_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

/** CORS_ORIGINS="https://a.example,https://b.example" -> array; unset -> the local frontend */
export function parseCorsOrigins(value = process.env.CORS_ORIGINS) {
  const list = (value || '').split(',').map((s) => s.trim()).filter(Boolean);
  return list.length ? list : DEFAULT_CORS_ORIGINS;
}

function tokensMatch(given, expected) {
  const a = Buffer.from(String(given));
  const b = Buffer.from(String(expected));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createApp({
  pool,
  dbConnected = false,
  internalToken = process.env.INTERNAL_API_TOKEN,
  corsOrigins = parseCorsOrigins(),
  logger = defaultLogger,
} = {}) {
  const app = express();
  app.locals.dbConnected = dbConnected;
  app.locals.corsOrigins = corsOrigins;
  app.locals.io = null;

  // Middleware
  // Only the configured frontend origins may call the API from a browser
  app.use(cors({ origin: corsOrigins }));
  app.use(express.json());
  setupSwagger(app);

  // Health check endpoints for uptime monitors (cron-job.org / Render)
  app.get('/', (req, res) => {
    res.json({
      status: 'ok',
      service: 'AURUM Emergency Response API Hub',
      db_connected: app.locals.dbConnected,
      timestamp: new Date().toISOString()
    });
  });

  app.get('/health', (req, res) => {
    res.json({ status: 'ok', uptime: process.uptime(), db_connected: app.locals.dbConnected });
  });

  // --- REST ENDPOINTS (STAGE 2) ---

  // 2.1 Hospital Endpoints
  app.get('/api/hospitals', async (req, res) => {
    try {
      if (app.locals.dbConnected) {
        const result = await pool.query('SELECT * FROM hospitals WHERE is_active = true');
        if (result.rows && result.rows.length > 0) return res.json(result.rows);
      }
      res.json(MOCK_HOSPITALS);
    } catch (error) {
      logger.warn({ err: error.message }, 'hospital query failed; serving mock hospitals');
      res.json(MOCK_HOSPITALS);
    }
  });

  app.get('/api/hospitals/:id', async (req, res, next) => {
    try {
      if (app.locals.dbConnected) {
        const result = await pool.query('SELECT * FROM hospitals WHERE id = $1', [req.params.id]);
        if (result.rows && result.rows.length > 0) return res.json(result.rows[0]);
      }
      const found = MOCK_HOSPITALS.find(h => h.id === req.params.id);
      if (found) return res.json(found);
      sendError(res, 404, 'NOT_FOUND', 'Hospital not found');
    } catch (error) {
      const found = MOCK_HOSPITALS.find(h => h.id === req.params.id);
      if (found) return res.json(found);
      next(error);
    }
  });

  app.put('/api/hospitals/:id/resources', validateBody(hospitalResourcesSchema), async (req, res, next) => {
    const { avail_icu_beds, avail_gen_beds, avail_ventilators, current_load_pct } = req.body;
    try {
      const result = await pool.query(`
        UPDATE hospitals 
        SET avail_icu_beds = $1, avail_gen_beds = $2, avail_ventilators = $3, current_load_pct = $4, last_updated_at = NOW() 
        WHERE id = $5 RETURNING *
      `, [avail_icu_beds, avail_gen_beds, avail_ventilators, current_load_pct, req.params.id]);
    
      if (!result.rows || result.rows.length === 0) {
        return sendError(res, 404, 'NOT_FOUND', 'Hospital not found');
      }

      // Broadcast status to all interfaces
      app.locals.io.emit('hospital:status_update', result.rows[0]);
      res.json(result.rows[0]);
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/hospitals/:id/specialists', async (req, res) => {
    // Stub for updating specialists
    res.json({ message: "Specialist updated" });
  });

  // 2.2 Patient & Vitals Endpoints
  app.post('/api/patients', validateBody(newPatientSchema), async (req, res, next) => {
    const { ambulance_id, age, sex, chief_complaint, mechanism_of_injury } = req.body;
    const sessionCode = 'P-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + Math.floor(Math.random()*1000);
    try {
      const result = await pool.query(`
        INSERT INTO patients (session_code, ambulance_id, age, sex, chief_complaint, mechanism_of_injury) 
        VALUES ($1, $2, $3, $4, $5, $6) RETURNING *
      `, [sessionCode, ambulance_id, age, sex, chief_complaint, mechanism_of_injury]);
      res.status(201).json(result.rows[0]);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/patients/:id/vitals', validateBody(vitalsSchema), async (req, res, next) => {
    const { heart_rate, systolic_bp, diastolic_bp, spo2, respiratory_rate, temperature, gcs_score, source } = req.body;
    try {
      const result = await pool.query(`
        INSERT INTO vitals_stream (patient_id, source, heart_rate, systolic_bp, diastolic_bp, spo2, respiratory_rate, temperature, gcs_score)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *
      `, [req.params.id, source, heart_rate, systolic_bp, diastolic_bp, spo2, respiratory_rate, temperature, gcs_score]);
    
      // Broadcast to ambulance and patient monitor
      app.locals.io.emit('vitals:update', { patient_id: req.params.id, vitals: result.rows[0] });
      res.status(201).json(result.rows[0]);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/patients/:id/route', async (req, res) => {
    // Proxies call to FastAPI (to be implemented)
    res.json({ message: "Routing triggered - proxied to FastAPI" });
  });

  // 2.3 Ambulance Endpoints
  app.get('/api/ambulances', async (req, res) => {
    try {
      if (app.locals.dbConnected) {
        const result = await pool.query('SELECT * FROM ambulances');
        if (result.rows && result.rows.length > 0) return res.json(result.rows);
      }
      res.json([MOCK_AMBULANCE]);
    } catch (error) {
      res.json([MOCK_AMBULANCE]);
    }
  });

  app.put('/api/ambulances/:id/location', validateBody(locationSchema), async (req, res, next) => {
    const { lat, lng } = req.body;
    try {
      const result = await pool.query('UPDATE ambulances SET current_lat = $1, current_lng = $2, last_location_update = NOW() WHERE id = $3 RETURNING *', [lat, lng, req.params.id]);
      app.locals.io.emit('ambulance:location_broadcast', { ambulance_id: req.params.id, lat, lng });
      res.json(result.rows[0]);
    } catch (error) {
      next(error);
    }
  });

  // --- WEBSOCKET EVENT HOOKS ---
  app.post('/api/sim/01/start', (req, res) => {
    runSim01(app.locals.io);
    res.json({ message: 'Simulation 01 Initiated across all tabs' });
  });

  app.post('/api/sim/01/stop', (req, res) => {
    stopSim01();
    res.json({ message: 'Simulation 01 Stopped' });
  });
  // Internal webhook for ML Engine to trigger broadcasts.
  // Only callers holding INTERNAL_API_TOKEN may use it, and only for known events.
  app.post('/api/internal/broadcast', (req, res) => {
    if (!internalToken) {
      return sendError(res, 503, 'NOT_CONFIGURED', 'Internal broadcast is disabled: INTERNAL_API_TOKEN is not set');
    }
    const given = req.get('X-Internal-Token');
    if (!given || !tokensMatch(given, internalToken)) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Missing or invalid X-Internal-Token');
    }
    const parsed = internalBroadcastSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'Body must be { event: string, payload: object }');
    }
    const { event, payload } = parsed.data;
    if (!INTERNAL_BROADCAST_EVENTS.includes(event)) {
      return sendError(res, 400, 'EVENT_NOT_ALLOWED', 'Event not allowed');
    }
  
    // Forward the ML event to all connected dashboard and ambulance clients
    app.locals.io.emit(event, payload);
    logger.info({ event }, 'relayed internal broadcast');
    res.json({ success: true, relayed: true });
  });

  // Unknown routes and every error end here: { error, code }, no stack traces
  app.use(notFoundHandler);
  app.use(errorHandler(logger));

  return app;
}

/**
 * Attaches a Socket.io server to an http.Server and wires the hub's event
 * handlers. Pass the app so REST routes can broadcast through it.
 */
export function createSocketServer(httpServer, app, logger = defaultLogger) {
  const io = new Server(httpServer, {
    cors: {
      origin: app?.locals.corsOrigins ?? parseCorsOrigins(),
      methods: ["GET", "POST", "PUT"]
    }
  });
  if (app) app.locals.io = io;

  // --- WEBSOCKET EVENTS (Socket.io HUB) ---

  io.on('connection', (socket) => {
    logger.debug({ socket: socket.id }, 'socket connected');

    // Device can push location over websocket directly too. Invalid messages
    // (bad id, non-numeric or out-of-range lat/lng) are dropped, and only the
    // known fields are re-broadcast.
    socket.on('ambulance:location', (data) => {
      const parsed = ambulanceLocationMessageSchema.safeParse(data);
      if (!parsed.success) {
        logger.warn({ socket: socket.id }, 'dropped invalid ambulance:location');
        return;
      }
      io.emit('ambulance:location_broadcast', parsed.data);
    });

    socket.on('disconnect', () => {
      logger.debug({ socket: socket.id }, 'socket disconnected');
    });
  });

  return io;
}
