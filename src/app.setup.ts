import { INestApplication, Logger, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { EnvironmentVariables, NodeEnv, parseCorsOrigins } from './core/config/env.validation';
import { AppExceptionFilter, AppValidationPipe } from './core/errors';

/**
 * Global HTTP configuration, shared by main.ts and the e2e tests so that
 * tests exercise the same prefix, versioning, validation and CORS as production.
 */
export function configureApp(app: INestApplication): void {
  const config = app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);

  const trustProxy = config.get('TRUST_PROXY', { infer: true });
  warnAboutDeployment(config.get('NODE_ENV', { infer: true }), trustProxy);
  if (trustProxy > 0) {
    // Behind a reverse proxy: use the real client IP (rate limiting, audit log).
    (app as NestExpressApplication).set('trust proxy', trustProxy);
  }

  app.use(helmet());
  app.use(cookieParser());

  // Serve uploaded files (avatars) as static assets.
  const uploadsDir = join(process.cwd(), 'uploads');
  mkdirSync(uploadsDir, { recursive: true });
  (app as NestExpressApplication).useStaticAssets(uploadsDir, {
    prefix: '/uploads',
    maxAge: '7d',
  });
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(
    new AppValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  // Adds a stable `code` to every error response (see src/core/errors).
  app.useGlobalFilters(new AppExceptionFilter());
  app.enableCors({
    origin: parseCorsOrigins(config.get('CORS_ORIGIN', { infer: true })),
    // Needed so the browser sends the sign-in cookies on cross-origin requests.
    credentials: true,
  });
}

/**
 * Loud warnings (never a refusal to start, so a live site is not taken down) for
 * the two settings that are easy to forget on a host.
 */
function warnAboutDeployment(nodeEnv: NodeEnv, trustProxy: number): void {
  const logger = new Logger('Deployment');
  const onHost =
    process.env['RENDER'] === 'true' ||
    process.env['RAILWAY_ENVIRONMENT_NAME'] !== undefined ||
    process.env['FLY_APP_NAME'] !== undefined;
  if (onHost && nodeEnv !== NodeEnv.Production) {
    logger.warn(
      'Running on a host without NODE_ENV=production: cookies are not Secure. Set NODE_ENV=production.',
    );
  }
  if (nodeEnv === NodeEnv.Production && trustProxy === 0) {
    logger.warn(
      'TRUST_PROXY=0 in production: behind a reverse proxy every user looks like one IP address, so one person can use up the sign-in rate limit for everyone. Set TRUST_PROXY to the number of proxies in front of the API.',
    );
  }
}
