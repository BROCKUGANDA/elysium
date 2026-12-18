import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  type ExecutionContext,
  type CanActivate,
  createParamDecorator,
} from '@nestjs/common';
import type { Request } from 'express';
import { z, ZodError } from 'zod';
import { ElysiumError } from '@elysium/shared';

export class ElysiumHttpException extends HttpException {
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super({ error: { code, message, details } }, status);
    this.code = code;
    this.details = details;
  }
}

export function parseInput<TSchema extends z.ZodTypeAny>(schema: TSchema, value: unknown): z.output<TSchema> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ElysiumHttpException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', 'Invalid request input', result.error.issues);
  }
  return result.data;
}

export interface ErrorBody {
  error: { code: string; message: string; details?: unknown };
}

const UNIQUE_VIOLATION = /duplicate key value violates unique constraint/i;
const DATABASE_FAILURE = /^Failed query:|ECONNREFUSED|Connection terminated|terminating connection|the database system is (starting up|shutting down)|password authentication failed/i;

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<{ status: (code: number) => { json: (body: ErrorBody) => void } }>();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: ErrorBody = { error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error' } };

    if (exception instanceof ElysiumHttpException) {
      status = exception.getStatus();
      const res = exception.getResponse() as Partial<ErrorBody>;
      body = res?.error?.message
        ? { error: { code: exception.code, message: res.error.message, details: exception.details } }
        : { error: { code: exception.code, message: exception.message, details: exception.details } };
    } else if (exception instanceof ElysiumError) {
      status = statusForCode(exception.code);
      body = { error: { code: exception.code, message: exception.message, details: exception.details } };
    } else if (exception instanceof ZodError) {
      status = HttpStatus.BAD_REQUEST;
      body = { error: { code: 'VALIDATION_FAILED', message: 'Invalid request input', details: exception.issues } };
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        body = { error: { code: `HTTP_${status}`, message: res } };
      } else if (typeof res === 'object' && res !== null) {
        const record = res as { error?: unknown; message?: unknown };
        if (typeof record.error === 'object' && record.error !== null) {
          body = { error: record.error as ErrorBody['error'] };
        } else {
          const message = Array.isArray(record.message) ? record.message.join('; ') : typeof record.message === 'string' ? record.message : exception.message;
          body = { error: { code: `HTTP_${status}`, message } };
        }
      }
    } else if (exception instanceof Error) {
      const msg = exception.message;
      if (UNIQUE_VIOLATION.test(msg)) {
        status = HttpStatus.CONFLICT;
        body = { error: { code: 'CONFLICT', message: 'That value is already in use.' } };
      } else if (DATABASE_FAILURE.test(msg)) {
        console.error('[api] database failure:', exception);
        status = HttpStatus.SERVICE_UNAVAILABLE;
        body = { error: { code: 'DATABASE_UNAVAILABLE', message: 'The arena database is temporarily unavailable. Retry shortly.' } };
      } else if (/ECONNREFUSED|fetch failed|HTTP 5\d\d|timeout/i.test(msg)) {
        status = HttpStatus.BAD_GATEWAY;
        body = { error: { code: 'PROVIDER_UNAVAILABLE', message: msg } };
      } else {
        console.error('[api] unhandled error:', exception);
        body = { error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error' } };
      }
    }
    response.status(status).json(body);
  }
}

function statusForCode(code: string): number {
  if (code === 'UNAUTHORIZED' || code === 'AUTH_NONCE_INVALID' || code === 'CSRF_INVALID') return HttpStatus.UNAUTHORIZED;
  if (code === 'FORBIDDEN' || code === 'INSUFFICIENT_ELIGIBILITY' || code === 'SELF_JOIN' || code === 'FEATURE_DISABLED') return HttpStatus.FORBIDDEN;
  if (code === 'NOT_FOUND') return HttpStatus.NOT_FOUND;
  if (code === 'CONFLICT' || code === 'ALREADY_JOINED') return HttpStatus.CONFLICT;
  if (code === 'MARKET_NOT_ELIGIBLE' || code === 'VALIDATION_FAILED' || code === 'INVALID_TRANSITION') return HttpStatus.BAD_REQUEST;
  if (code === 'RATE_LIMITED') return HttpStatus.TOO_MANY_REQUESTS;
  if (code === 'PROVIDER_UNAVAILABLE' || code === 'RPC_UNAVAILABLE' || code === 'STALE_DATA') return HttpStatus.BAD_GATEWAY;
  return HttpStatus.BAD_REQUEST;
}
