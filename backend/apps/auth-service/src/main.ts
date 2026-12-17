import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { loadEnvironment } from '../../../libs/common/src/config.js';
import { serverOptions } from '../../../libs/common/src/rpc.js';
import { AuthServiceModule } from './auth-service.module.js';

loadEnvironment();
const app = await NestFactory.createMicroservice(AuthServiceModule, {
  ...serverOptions('AUTH'), logger: new ConsoleLogger({ json: true }),
});
app.enableShutdownHooks();
await app.listen();
