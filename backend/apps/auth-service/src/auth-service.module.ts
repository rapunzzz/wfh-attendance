import { Module } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { TypeOrmModule } from '@nestjs/typeorm';
import { dataSourceOptions } from '../../../libs/common/src/database.js';
import { InternalClient } from '../../../libs/common/src/rpc.js';
import { AuthServiceController } from './auth-service.controller.js';
import { AuthServiceService, EMPLOYEE_CLIENT } from './auth-service.service.js';
import { EmployeeAccounts, EmployeeAccountsController } from './employee-accounts.js';

@Module({
  imports: [TypeOrmModule.forRootAsync({ useFactory: () => ({ ...dataSourceOptions('AUTH'), retryAttempts: 1 }) })],
  controllers: [AuthServiceController, EmployeeAccountsController],
  providers: [
    AuthServiceService,
    EmployeeAccounts,
    { provide: PasswordHasher, useFactory: () => new PasswordHasher() },
    { provide: EMPLOYEE_CLIENT, useFactory: () => new InternalClient('EMPLOYEE', 'AUTH_EMPLOYEE_KEY', 1500) },
  ],
})
export class AuthServiceModule {}
