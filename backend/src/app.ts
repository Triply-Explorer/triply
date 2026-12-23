import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFound } from './middleware/notFound.js';
import { isTrustedOrigin } from './middleware/trustedOrigin.js';
import { v1Router } from './routes/index.js';

const JSON_BODY_LIMIT = '100kb';

export function createApp(): express.Express {
  const app = express();
  // Client IP for rate limiting behind TRUST_PROXY reverse proxies (0: direct connection).
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(helmet());
  app.use(
    cors({
      // Same rule as the CSRF check (one matcher), so CORS and CSRF can never disagree.
      origin: (origin, callback) => callback(null, isTrustedOrigin(origin)),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: JSON_BODY_LIMIT }));

  app.use('/api/v1', v1Router);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
