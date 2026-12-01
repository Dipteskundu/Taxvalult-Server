import cors from 'cors';
import { getEnv } from '../config/env.js';

const env = getEnv();

const corsOptions: cors.CorsOptions = {
  origin: env.FRONTEND_ORIGIN,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID'],
  exposedHeaders: ['X-Request-ID'],
  maxAge: 86400,
};

export const corsMiddleware = cors(corsOptions);