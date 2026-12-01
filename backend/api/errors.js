// Every error response has the shape { error: <message for humans>, code: <stable machine code> }.
// Internal details (driver messages, stack traces) are logged, never sent to the client.

export function sendError(res, status, code, error, extra = {}) {
  return res.status(status).json({ error, code, ...extra });
}

// Postgres / network failures that mean "the database is not reachable"
const DB_UNAVAILABLE = new Set(['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN', '57P01', '57P03']);

/** 404 for any route that does not exist. Mount after all routes. */
export function notFoundHandler(req, res) {
  sendError(res, 404, 'NOT_FOUND', `No route for ${req.method} ${req.path}`);
}

/** Central error middleware. Mount last. */
export function errorHandler(log = console) {
  // Express recognises error middleware by its four parameters
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    if (err.type === 'entity.parse.failed') {
      return sendError(res, 400, 'INVALID_JSON', 'Request body is not valid JSON');
    }
    if (err.code === '22P02') {
      // invalid_text_representation, e.g. a non-UUID id
      return sendError(res, 400, 'INVALID_ID', 'Invalid id');
    }
    if (DB_UNAVAILABLE.has(err.code)) {
      log.warn({ err: { code: err.code, message: err.message }, path: req.path }, 'database unavailable');
      return sendError(res, 503, 'DB_UNAVAILABLE', 'Database unavailable');
    }
    log.error({ err, method: req.method, path: req.path }, 'unhandled error');
    return sendError(res, 500, 'INTERNAL_ERROR', 'Internal server error');
  };
}
