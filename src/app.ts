import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { authRouter } from './modules/auth/routes.js';
import { contactRouter } from './modules/contact/routes.js';
import { dashboardRouter } from './modules/dashboard/routes.js';
import { auditLogRouter } from './modules/audit-log/routes.js';
import { notificationRouter } from "./modules/notification/routes.js";
import { usersRouter } from './modules/users/routes.js';
import { healthRouter } from './modules/health/routes.js';
import { casesRouter } from './modules/cases/routes.js';
import { documentsRouter } from './modules/documents/routes.js';
import { searchRouter } from './modules/search/routes.js';
import { askRouter } from './modules/ask/routes.js';
import { gapAnalysisRouter } from './modules/gap-analysis/index.js';
import { noticeRouter } from './modules/notice/routes.js';
import { metaRouter } from './modules/meta/routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp(): express.Express {
  const app = express();

  // Behind a proxy (Render/Netlify) trust X-Forwarded-* for req.ip / secure cookies
  app.set('trust proxy', 1);

  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url === '/health' },
    }),
  );

  app.use(
    helmet({
      contentSecurityPolicy: false, // Swagger UI + Next.js assets need inline styles
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );

  // CORS: explicit origin only, never a wildcard (DEP-04)
  app.use(
    cors({
      origin: env.FRONTEND_ORIGIN,
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());

  // Health first, unauthenticated, used for wake-up pings (NFR-F-01)
  app.use('/health', healthRouter);

  app.use('/api', apiLimiter);

  // OpenAPI docs (DEP-03)
  try {
    const specPath = path.join(__dirname, '..', 'docs', 'openapi.yaml');
    const spec = YAML.parse(readFileSync(specPath, 'utf8'));
    // swagger-ui's static middleware redirects /api/docs -> /api/docs/, but the
    // Next.js proxy normalises trailing slashes the other way (308 back to
    // /api/docs), which would create a redirect loop. Serve the UI directly at
    // both spellings with absolute asset paths so either URL works.
    const docsHtml = swaggerUi
      .generateHTML(spec, { customSiteTitle: 'TaxVault API docs' })
      .replace(/(href|src)="\.\//g, '$1="/api/docs/');
    app.get('/api/docs', (_req, res) => {
      res.type('html').send(docsHtml);
    });
    app.use(
      '/api/docs',
      swaggerUi.serve,
      swaggerUi.setup(spec, { customSiteTitle: 'TaxVault API docs' }),
    );
  } catch (err) {
    logger.warn({ err }, 'OpenAPI spec not loaded; /api/docs disabled');
  }

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/contact', contactRouter);
  app.use('/api/v1/dashboard', dashboardRouter);
  app.use('/api/v1/audit-logs', auditLogRouter);
app.use("/api/v1/notifications", notificationRouter);
  app.use('/api/v1/users', usersRouter);
  app.use('/api/v1/cases', casesRouter);
  app.use('/api/v1/documents', documentsRouter);
  app.use('/api/v1/search', searchRouter);
  app.use('/api/v1/ask', askRouter);
  app.use('/api/v1/gap-analysis', gapAnalysisRouter);
  app.use('/api/v1/notices', noticeRouter);
  app.use('/api/v1/meta', metaRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
