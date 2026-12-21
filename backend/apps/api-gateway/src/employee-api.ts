import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags, ApiResponse } from '@nestjs/swagger';
import type { z } from 'zod';
import { EMPLOYEE, createEmployee, employeeId, employeePage, updateEmployee, masterPage,masterSave,masterFields,credentialAction,overviewQuery } from '../../../libs/contracts/src/employee.js';
import type { EmployeeFailure } from '../../../libs/contracts/src/auth.js';
import { InternalClient } from '../../../libs/common/src/rpc.js';
import { failure, RequireRoles, SessionGuard } from './auth-api.js';
import type { AuthRequest } from './auth-api.js';
import { SwaggerBody } from './swagger-body.js';

export const EMPLOYEE_CLIENT = Symbol('EMPLOYEE_CLIENT');
const employeeErrors = new Set<EmployeeFailure>(['EMAIL_EXISTS', 'EMPLOYEE_NOT_FOUND', 'EMPLOYEE_NUMBER_EXISTS',
  'EMPLOYEE_INACTIVE', 'PROVISIONING_INCOMPLETE', 'DEACTIVATION_INCOMPLETE','MASTER_CONFLICT','INVALID_ASSIGNMENT','INVALID_TRANSITION']);

@ApiTags('Employees')
@ApiBearerAuth()
@ApiResponse({ status: 401, description: 'Missing or invalid session' })
@ApiResponse({ status: 403, description: 'HR administrator required' })
@Controller('employees')
@UseGuards(SessionGuard)
@RequireRoles('HR_ADMIN')
export class EmployeeApiController {
  constructor(@Inject(EMPLOYEE_CLIENT) private readonly employee: InternalClient) {}

  @Get('reports/overview')
  overview(@Query() q:unknown,@Req() req:AuthRequest){return this.call(EMPLOYEE.overview,overviewQuery,q,req);}
  @Get('master/:kind')
  catalog(@Param('kind') kind:string,@Query() q:Record<string,unknown>,@Req() req:AuthRequest){return this.call(EMPLOYEE.masterList,masterPage,{...q,kind},req);}
  @Post('master/:kind')
  @SwaggerBody(masterFields)
  addMaster(@Param('kind') kind:string,@Body() values:unknown,@Req() req:AuthRequest){return this.call(EMPLOYEE.masterSave,masterSave,{kind,values},req);}
  @Patch('master/:kind/:id')
  @SwaggerBody(masterFields)
  editMaster(@Param('kind') kind:string,@Param('id') id:string,@Body() values:unknown,@Req() req:AuthRequest){return this.call(EMPLOYEE.masterSave,masterSave,{kind,id,values},req);}
  @Post(':id/access/:action')
  @HttpCode(200)
  credentials(@Param('id') employeeId:string,@Param('action') action:string,@Req() req:AuthRequest){return this.call(EMPLOYEE.credentials,credentialAction,{employeeId,action},req);}

  @Get()
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: 'Default 20, maximum 100' })
  list(@Query() query: unknown, @Req() req: AuthRequest) {
    return this.call(EMPLOYEE.list, employeePage, query, req);
  }

  @Get(':id')
  get(@Param('id') id: string, @Req() req: AuthRequest) {
    return this.call(EMPLOYEE.get, employeeId, { employeeId: id }, req);
  }

  @Post()
  @SwaggerBody(createEmployee)
  @ApiResponse({ status: 409, description: 'Duplicate employee number or email' })
  @ApiResponse({ status: 503, description: 'Account provisioning incomplete; retry with the same employee number and email' })
  create(@Body() body: unknown, @Req() req: AuthRequest) {
    return this.call(EMPLOYEE.create, createEmployee, body, req);
  }

  @Patch(':id')
  @SwaggerBody(updateEmployee)
  update(@Param('id') id: string, @Body() body: unknown, @Req() req: AuthRequest) {
    return this.call(EMPLOYEE.update, employeeId.extend({ changes: updateEmployee }), { employeeId: id, changes: body }, req);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiResponse({ status: 204, description: 'Employee deactivated and sessions revoked' })
  @ApiResponse({ status: 503, description: 'Deactivation not fully confirmed; retry the same request' })
  async deactivate(@Param('id') id: string, @Req() req: AuthRequest) {
    await this.call(EMPLOYEE.deactivate, employeeId, { employeeId: id }, req);
  }

  private async call(pattern: string, schema: z.ZodType, input: unknown, req: AuthRequest) {
    const parsed = schema.safeParse(input);
    if (!parsed.success) throw failure('VALIDATION_ERROR', req.correlationId);
    if (req.user?.role !== 'HR_ADMIN') throw failure('FORBIDDEN', req.correlationId);
    try {
      return await this.employee.call(pattern, { data: parsed.data, actor: { id: req.user.id, role: req.user.role } }, req.correlationId);
    } catch (error) {
      const code = (error as { code?: EmployeeFailure } | undefined)?.code;
      throw failure(code && employeeErrors.has(code) ? code : 'SERVICE_UNAVAILABLE', req.correlationId);
    }
  }
}
