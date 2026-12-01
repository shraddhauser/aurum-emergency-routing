import { createServer } from 'http';
import pkg from 'pg';
import { createApp, createSocketServer } from './app.js';
import { logger } from './logger.js';
const { Pool } = pkg;

// Database connection
const pool = new Pool({
  user: process.env.POSTGRES_USER || 'aurum_admin',
  password: process.env.POSTGRES_PASSWORD,
  host: process.env.POSTGRES_HOST || 'localhost',
  database: process.env.POSTGRES_DB || 'aurum_db',
  port: Number(process.env.POSTGRES_PORT) || 5432,
});

const app = createApp({ pool });
const httpServer = createServer(app);
createSocketServer(httpServer, app);

pool.connect((err, client, release) => {
  if (err) {
    logger.warn({ err: err.message }, 'PostgreSQL unavailable; serving mock data');
    app.locals.dbConnected = false;
  } else {
    logger.info('connected to PostgreSQL');
    app.locals.dbConnected = true;
    release();
  }
});

pool.on('error', (err) => {
  logger.warn({ err: err.message }, 'PostgreSQL client error');
});

const PORT = process.env.PORT || process.env.API_PORT || 3001;
httpServer.listen(PORT, () => {
  logger.info({ port: Number(PORT) }, 'AURUM API hub listening');
});
