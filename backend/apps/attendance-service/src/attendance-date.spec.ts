import { describe, expect, it } from 'vitest';
import { attendanceDate } from './attendance-service.service.js';

describe('Jakarta business date', () => {
  it('rolls over at Jakarta midnight, not UTC midnight', () => {
    expect(attendanceDate(new Date('2025-12-31T16:59:59.999Z'))).toBe('2025-12-31');
    expect(attendanceDate(new Date('2025-12-31T17:00:00.000Z'))).toBe('2026-01-01');
  });
});
