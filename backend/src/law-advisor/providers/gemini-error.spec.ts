import {
  BadGatewayException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  extractHttpStatus,
  extractSafeErrorMessage,
  toUpstreamHttpException,
} from './gemini-error.js';

describe('gemini-error helpers', () => {
  it('extracts integer HTTP status codes only', () => {
    expect(extractHttpStatus({ status: 429 })).toBe(429);
    expect(extractHttpStatus({ status: 429.5 })).toBeNull();
    expect(extractHttpStatus({ status: '500' })).toBeNull();
    expect(extractHttpStatus(null)).toBeNull();
  });

  it('enforces the allowlist on RPC status codes so arbitrary upstream text is never persisted', () => {
    const allowed = Object.assign(
      new Error(
        JSON.stringify({
          error: { status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' },
        }),
      ),
      { status: 429 },
    );
    expect(extractSafeErrorMessage(allowed)).toBe(
      'HTTP 429 (RESOURCE_EXHAUSTED)',
    );

    const unrecognized = Object.assign(
      new Error(
        JSON.stringify({
          error: { status: 'CUSTOM_PII_LEAK_Ion_Popescu', message: 'secret' },
        }),
      ),
      { status: 400 },
    );
    expect(extractSafeErrorMessage(unrecognized)).toBe('HTTP 400');
  });

  it('formats direct and nested network error codes without exposing raw messages', () => {
    const direct = Object.assign(new Error('connect ETIMEDOUT 1.2.3.4'), {
      code: 'ETIMEDOUT',
    });
    expect(extractSafeErrorMessage(direct)).toBe('Network error (ETIMEDOUT)');

    const nested = Object.assign(new Error('fetch failed'), {
      cause: { code: 'ECONNRESET' },
    });
    expect(extractSafeErrorMessage(nested)).toBe('Network error (ECONNRESET)');
  });

  it('preserves internal Expected dimension errors and falls back to error name for unknown errors', () => {
    expect(
      extractSafeErrorMessage(new Error('Expected 768 dimensions, got 3072')),
    ).toBe('Expected 768 dimensions, got 3072');

    expect(
      extractSafeErrorMessage(new TypeError('Sensitive prompt content')),
    ).toBe('TypeError');
    expect(extractSafeErrorMessage('non-error')).toBe(
      'Unexpected Gemini API error',
    );
  });

  it('maps 429 and 503 to ServiceUnavailableException and other statuses to BadGatewayException', () => {
    expect(toUpstreamHttpException(429)).toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(toUpstreamHttpException(503)).toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(toUpstreamHttpException(500)).toBeInstanceOf(BadGatewayException);
    expect(toUpstreamHttpException(null)).toBeInstanceOf(BadGatewayException);
  });
});
