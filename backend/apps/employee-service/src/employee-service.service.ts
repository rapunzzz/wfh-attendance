import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

@Injectable()
export class EmployeeServiceService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async eligibility(employeeId: string) {
    const [employee] = await this.db.query<{ employment_status: string }[]>(
      'SELECT employment_status FROM employees WHERE id = ?', [employeeId],
    );
    return { active: employee?.employment_status === 'ACTIVE' };
  }
}
