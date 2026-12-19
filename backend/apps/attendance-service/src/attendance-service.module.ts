import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { dataSourceOptions } from '../../../libs/common/src/database.js';
import { InternalClient } from '../../../libs/common/src/rpc.js';
import { AttendanceServiceController, AttendanceUploadGuard } from './attendance-service.controller.js';
import { ATTENDANCE_EMPLOYEE_CLIENT, AttendanceServiceService } from './attendance-service.service.js';
import { LocalPhotoStorage, PhotoStorage } from './photo-storage.js';
import { MonitoringController } from './monitoring.controller.js';
import { MonitoringService } from './monitoring.service.js';

@Module({
  imports: [TypeOrmModule.forRootAsync({ useFactory: () => ({ ...dataSourceOptions('ATTENDANCE'), retryAttempts: 1 }) })],
  controllers: [AttendanceServiceController, MonitoringController],
  providers: [AttendanceServiceService, AttendanceUploadGuard, MonitoringService,
    { provide: PhotoStorage, useClass: LocalPhotoStorage },
    { provide: ATTENDANCE_EMPLOYEE_CLIENT, useFactory: () => new InternalClient('EMPLOYEE', 'ATTENDANCE_EMPLOYEE_KEY', 1500) },
  ],
})
export class AttendanceServiceModule {}
