import { NestFactory } from '@nestjs/core';
import { EmployeeServiceModule } from './employee-service.module.js';
import { Transport } from '@nestjs/microservices';

async function bootstrap() {
  const app = await NestFactory.createMicroservice(EmployeeServiceModule, {
    transport: Transport.TCP,
    options: {
      host: '0.0.0.0',
      port: 3002,
    },
  });

  await app.listen();
}

await bootstrap();