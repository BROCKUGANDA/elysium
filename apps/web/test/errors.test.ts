import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api';
import { userMessageFor } from '@/lib/errors';

describe('userMessageFor', () => {
  it('maps stable API codes to friendly copy', () => {
    expect(userMessageFor(new ApiError(503, 'DATABASE_UNAVAILABLE', 'Failed query: select 1'))).toContain('database is temporarily unavailable');
    expect(userMessageFor(new ApiError(401, 'INVALID_SIGNATURE', 'bad sig'))).toContain('signature did not verify');
  });

  it('never echoes SQL from an unmapped error', () => {
    const message = userMessageFor(new Error('Failed query: select "id" from "users"'));
    expect(message).not.toContain('select');
    expect(message).not.toContain('users');
    expect(message).toContain('Something went wrong');
  });

  it('keeps a plain domain message', () => {
    expect(userMessageFor(new Error('Registration is closed'))).toBe('Registration is closed');
  });
});
