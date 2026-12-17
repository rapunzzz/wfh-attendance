import { ApiBody } from '@nestjs/swagger';
import type { ApiBodyOptions } from '@nestjs/swagger';
import { z } from 'zod';

export function SwaggerBody(input: z.ZodType) {
  const { $schema: _dialect, ...schema } = z.toJSONSchema(input, { io: 'input', target: 'openapi-3.0' });
  return ApiBody({ schema } as Extract<ApiBodyOptions, { schema: unknown }>);
}
