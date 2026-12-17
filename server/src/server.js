require('dotenv').config();

const app = require('./app');

const port = Number(process.env.PORT) || 5000;

const server = app.listen(port, () => {
  console.log(`SmartHR 360 API listening on port ${port}`);
});

function shutdown(signal) {
  console.log(`${signal} received; closing HTTP server`);
  server.close((error) => {
    if (error) {
      console.error('Failed to close HTTP server cleanly:', error);
      process.exitCode = 1;
    }
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
