import pino from 'pino';

// Structured JSON logs with levels. LOG_LEVEL: trace | debug | info (default) | warn | error | silent.
// For readable output in development: npm run dev (pipes through pino-pretty).
export const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  base: { service: 'aurum-api' },
});
