import { NestFactory } from '@nestjs/core';
import { AttendanceServiceModule } from './attendance-service.module.js';
import { Transport } from '@nestjs/microservices';

async function bootstrap() {
  const app = await NestFactory.createMicroservice(AttendanceServiceModule, {
    transport: Transport.TCP,
    options: {
      host: '0.0.0.0',
      port: 3003,
    },
  });

  await app.listen();
}

await bootstrap();