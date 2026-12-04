// Silence pino in tests (read when logger.js is first imported)
process.env.LOG_LEVEL = 'silent';
// The API logs with emoji console.log/console.warn; keep test output readable.
console.log = () => {};
console.warn = () => {};
