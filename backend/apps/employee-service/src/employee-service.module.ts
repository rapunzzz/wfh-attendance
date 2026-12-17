import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { dataSourceOptions } from '../../../libs/common/src/database.js';
import { EmployeeServiceController } from './employee-service.controller.js';
import { ACCOUNT_CLIENT, EmployeeServiceService } from './employee-service.service.js';
import { InternalClient } from '../../../libs/common/src/rpc.js';

@Module({
  imports: [TypeOrmModule.forRootAsync({ useFactory: () => ({ ...dataSourceOptions('EMPLOYEE'), retryAttempts: 1 }) })],
  controllers: [EmployeeServiceController],
  providers: [EmployeeServiceService, {
    provide: ACCOUNT_CLIENT, useFactory: () => new InternalClient('AUTH', 'EMPLOYEE_AUTH_KEY', 2500),
  }],
})
export class EmployeeServiceModule {}
