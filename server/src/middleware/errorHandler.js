function errorHandler(error, req, res, _next) {
  console.error(`[${req.method} ${req.originalUrl}] Request failed`, error);
  res.status(error.status || 500).json({
    error: error.status ? error.message : 'Internal server error',
  });
}

module.exports = { errorHandler };
