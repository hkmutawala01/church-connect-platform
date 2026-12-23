import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { getEnv, getTrustProxySetting } from './common/env';
import { GlobalExceptionFilter } from './common/errors';
import { createRateLimitMiddleware, requestIdMiddleware } from './common/security.middleware';

async function bootstrap() {
  const env = getEnv();
  const app = await NestFactory.create(AppModule);
  const expressInstance = app.getHttpAdapter().getInstance() as { set: (key: string, value: unknown) => void };
  expressInstance.set('trust proxy', getTrustProxySetting());

  app.use(requestIdMiddleware);
  app.use(createRateLimitMiddleware());
  app.use(helmet());
  app.useGlobalFilters(new GlobalExceptionFilter());
  app.enableCors({
    origin: env.CORS_ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean),
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Tenant-Id', 'Idempotency-Key', 'X-Request-Id'],
  });
  app.enableShutdownHooks();

  const swaggerConfig = new DocumentBuilder()
    .setTitle('CHURCH CONNECT API')
    .setDescription('Unified multi-tenant REST API for church management, member engagement, finance, and SaaS platform operations.')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  await app.listen(env.API_PORT, env.API_HOST);
  console.log(`CHURCH CONNECT API listening on http://${env.API_HOST}:${env.API_PORT}`);
}

bootstrap().catch((err) => {
  console.error(err);
  process.exit(1);
});
