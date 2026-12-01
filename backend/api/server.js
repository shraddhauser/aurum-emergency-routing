import { createServer } from 'http';
import pkg from 'pg';
import { createApp, createSocketServer } from './app.js';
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
    console.warn('⚠️ PostgreSQL unavailable on localhost - Running in graceful fallback mode with mock data.');
    app.locals.dbConnected = false;
  } else {
    console.log('✅ Connected to PostgreSQL');
    app.locals.dbConnected = true;
    release();
  }
});

pool.on('error', (err) => {
  console.warn('⚠️ PostgreSQL client error:', err.message);
});

const PORT = process.env.PORT || process.env.API_PORT || 3001;
httpServer.listen(PORT, () => {
  console.log(`🚀 Node.js AURUM API Hub running on port ${PORT}`);
});
