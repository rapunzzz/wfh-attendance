import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Server } from 'node:https';
import { loadEnvironment, port } from '../../../libs/common/src/config.js';
import { serverOptions, serverTls } from '../../../libs/common/src/rpc.js';
import { AttendanceServiceModule } from './attendance-service.module.js';

loadEnvironment();
const app = await NestFactory.create(AttendanceServiceModule, {
  httpsOptions: serverTls('ATTENDANCE'), logger: new ConsoleLogger({ json: true }),
});
app.connectMicroservice(serverOptions('ATTENDANCE'), { inheritAppConfig: false });
const server = app.getHttpServer() as Server;
server.requestTimeout = 15_000;
server.headersTimeout = 10_000;
app.enableShutdownHooks();
await app.startAllMicroservices();
await app.listen(port('ATTENDANCE_HTTP_PORT', 3004), process.env.SERVICE_BIND_HOST ?? '127.0.0.1');
