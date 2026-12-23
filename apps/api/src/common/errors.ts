import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ZodError } from 'zod';

export class DomainError extends HttpException {
  constructor(status: HttpStatus, public readonly code: string, message: string, public readonly details?: unknown) {
    super({ code, message, details }, status);
  }
}

function isZodError(exception: unknown): exception is ZodError {
  return (
    exception instanceof ZodError ||
    (exception instanceof Error &&
      exception.name === 'ZodError' &&
      Array.isArray((exception as { issues?: unknown }).issues))
  );
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const requestId = (request.headers['x-request-id'] as string | undefined) ?? undefined;

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let message = 'An unexpected error occurred.';
    let details: unknown;

    if (isZodError(exception)) {
      statusCode = HttpStatus.BAD_REQUEST;
      code = 'VALIDATION_ERROR';
      message = 'Request validation failed.';
      details = exception.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    } else if (
      exception &&
      typeof exception === 'object' &&
      ((exception as { type?: string }).type === 'entity.parse.failed' ||
        ((exception as { status?: number }).status === 400 && exception instanceof SyntaxError))
    ) {
      statusCode = HttpStatus.BAD_REQUEST;
      code = 'INVALID_JSON';
      message = 'Request body must be valid JSON.';
    } else if (exception instanceof DomainError) {
      statusCode = exception.getStatus();
      code = exception.code;
      message = exception.message;
      details = exception.details;
    } else if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'object' && body !== null) {
        const rec = body as Record<string, unknown>;
        code = typeof rec.code === 'string' ? rec.code : `HTTP_${statusCode}`;
        message = Array.isArray(rec.message)
          ? rec.message.join('; ')
          : typeof rec.message === 'string'
            ? rec.message
            : exception.message;
      } else {
        message = String(body);
        code = `HTTP_${statusCode}`;
      }
      if (
        statusCode === HttpStatus.BAD_REQUEST &&
        (typeof message === 'string' && /json|unexpected token|unexpected end/i.test(message))
      ) {
        code = 'INVALID_JSON';
        message = 'Request body must be valid JSON.';
      }
    } else if (exception && typeof exception === 'object' && 'code' in exception) {
      const pgErr = exception as { code?: string; message?: string };
      if (pgErr.code === '23505') {
        statusCode = HttpStatus.CONFLICT;
        code = 'DUPLICATE_RECORD';
        message = 'A record with the same unique key already exists.';
      } else if (pgErr.code === '23503') {
        statusCode = HttpStatus.BAD_REQUEST;
        code = 'INVALID_REFERENCE';
        message = 'Referenced entity does not exist within this tenant boundary.';
      } else if (pgErr.code === '23514') {
        statusCode = HttpStatus.UNPROCESSABLE_ENTITY;
        code = 'INTEGRITY_CONSTRAINT';
        message = pgErr.message ?? 'Database integrity constraint rejected this operation.';
      } else if (pgErr.code === '42501') {
        statusCode = HttpStatus.FORBIDDEN;
        code = 'IMMUTABLE_OR_FORBIDDEN';
        message = pgErr.message ?? 'Operation prohibited by database security policy.';
      } else {
        this.logger.error(pgErr.message ?? 'Unhandled database error');
      }
    } else if (exception instanceof Error) {
      this.logger.error(exception.message, exception.stack);
    }

    response.status(statusCode).json({
      statusCode,
      code,
      message,
      requestId,
      timestamp: new Date().toISOString(),
      ...(details !== undefined ? { details } : {}),
    });
  }
}
