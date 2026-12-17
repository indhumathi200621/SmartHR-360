require('dotenv').config();

const cookieParser = require('cookie-parser');
const cors = require('cors');
const express = require('express');
const helmet = require('helmet');
const { errorHandler } = require('./middleware/errorHandler');
const { notFound } = require('./middleware/notFound');
const apiRoutes = require('./routes');

const app = express();
const configuredOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

function isAllowedOrigin(origin) {
  if (!origin || configuredOrigins.includes(origin)) return true;
  if (process.env.NODE_ENV === 'production') return false;

  try {
    const requestUrl = new URL(origin);
    return configuredOrigins.some((configuredOrigin) => {
      const configuredUrl = new URL(configuredOrigin);
      return localHosts.has(configuredUrl.hostname) &&
        localHosts.has(requestUrl.hostname) &&
        configuredUrl.protocol === requestUrl.protocol &&
        configuredUrl.port === requestUrl.port;
    });
  } catch {
    return false;
  }
}

app.set('trust proxy', 1);
app.use(helmet());
app.use(
  cors({
    origin(origin, callback) {
      callback(null, isAllowedOrigin(origin));
    },
    credentials: true,
  }),
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use('/api', apiRoutes);
app.use(notFound);
app.use(errorHandler);

module.exports = app;
