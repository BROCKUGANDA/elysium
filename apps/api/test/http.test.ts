import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AllExceptionsFilter, ElysiumHttpException, parseInput } from '../src/common/http.js';

function capture(exception: unknown): { status: number; body: { error: { code: string; message: string; details?: unknown } } } {
  let status = 0;
  let body: unknown;
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({
        status: (code: number) => {
          status = code;
          return { json: (value: unknown) => { body = value; } };
        },
      }),
    }),
  } as unknown as Parameters<AllExceptionsFilter['catch']>[1];
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    new AllExceptionsFilter().catch(exception, host);
  } finally {
    consoleError.mockRestore();
  }
  return { status, body: body as { error: { code: string; message: string; details?: unknown } } };
}

describe('API HTTP validation and errors', () => {
  it('surfaces the specific validation error message and issue details', () => {
    const schema = z.object({ start: z.number().positive() });
    let caught: unknown;
    try {
      parseInput(schema, { start: -1 });
    } catch (error: unknown) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ElysiumHttpException);
    const { status, body } = capture(caught);
    expect(status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.message).toBe('Invalid request input');
    expect(Array.isArray(body.error.details)).toBe(true);
  });

  it('preserves domain error messages instead of generic exception text', () => {
    const exception = new ElysiumHttpException(409, 'CONFLICT', 'Registration is closed');
    const { status, body } = capture(exception);
    expect(status).toBe(409);
    expect(body.error.code).toBe('CONFLICT');
    expect(body.error.message).toBe('Registration is closed');
  });

  it('hides database errors behind a 503 without leaking SQL', () => {
    const { status, body } = capture(new Error('Failed query: select "id" from "competitions" where "is_demo" = $1'));
    expect(status).toBe(503);
    expect(body.error.code).toBe('DATABASE_UNAVAILABLE');
    expect(body.error.message).not.toContain('select');
    expect(body.error.message).not.toContain('competitions');
  });

  it('maps unique violations to a 409 without leaking SQL', () => {
    const { status, body } = capture(new Error('Failed query: insert into "users" ... duplicate key value violates unique constraint "users_email_unique"'));
    expect(status).toBe(409);
    expect(body.error.code).toBe('CONFLICT');
    expect(body.error.message).not.toContain('users_email_unique');
  });

  it('does not echo unhandled internal error messages', () => {
    const { status, body } = capture(new Error('boom at /srv/app.ts'));
    expect(status).toBe(500);
    expect(body.error.code).toBe('INTERNAL_ERROR');
    expect(body.error.message).toBe('Unexpected server error');
  });
});
