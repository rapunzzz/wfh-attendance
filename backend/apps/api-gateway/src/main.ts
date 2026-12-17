import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { loadEnvironment, port } from '../../../libs/common/src/config.js';
import { ApiGatewayModule } from './api-gateway.module.js';
import { authRequestContext } from './auth-api.js';

async function bootstrap() {
  loadEnvironment();
  const app = await NestFactory.create(ApiGatewayModule, { logger: new ConsoleLogger({ json: true }) });
  app.use(authRequestContext);
  app.enableShutdownHooks();

  app.setGlobalPrefix('api');
  app.enableCors({
    origin: 'http://localhost:5173',
  });

  await app.listen(port('PORT', 3000), process.env.GATEWAY_BIND_HOST ?? '127.0.0.1');
}
await bootstrap();
