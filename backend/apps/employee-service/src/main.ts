import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { loadEnvironment } from '../../../libs/common/src/config.js';
import { serverOptions } from '../../../libs/common/src/rpc.js';
import { EmployeeServiceModule } from './employee-service.module.js';

loadEnvironment();
const app = await NestFactory.createMicroservice(EmployeeServiceModule, {
  ...serverOptions('EMPLOYEE'), logger: new ConsoleLogger({ json: true }),
});
app.enableShutdownHooks();
await app.listen();
