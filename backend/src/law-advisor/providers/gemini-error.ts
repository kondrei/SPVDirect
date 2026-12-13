import { BadGatewayException, ServiceUnavailableException } from '@nestjs/common';
import {
  ALLOWED_GEMINI_RPC_STATUSES,
  LAW_ADVISOR_UPSTREAM_ERROR_MESSAGE,
} from '../dto/law-advisor.constants.js';

export function extractHttpStatus(error: unknown): number | null {
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === 'number' && Number.isInteger(status)) return status;
  }
  return null;
}

function extractRpcStatusCode(message: string): string | null {
  try {
    const parsed = JSON.parse(message) as {
      error?: { status?: unknown };
    };
    const status = parsed?.error?.status;
    if (
      typeof status === 'string' &&
      ALLOWED_GEMINI_RPC_STATUSES.has(status)
    ) {
      return status;
    }
  } catch {
    return null;
  }
  return null;
}

function extractNetworkCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const direct = (error as { code?: unknown }).code;
  if (typeof direct === 'string' && /^[A-Z0-9_]{2,40}$/.test(direct)) {
    return direct;
  }
  const cause = (error as { cause?: { code?: unknown } }).cause?.code;
  if (typeof cause === 'string' && /^[A-Z0-9_]{2,40}$/.test(cause)) {
    return cause;
  }
  return null;
}

export function extractSafeErrorMessage(error: unknown): string {
  const status = extractHttpStatus(error);
  if (status !== null) {
    const rpcStatus =
      error instanceof Error ? extractRpcStatusCode(error.message) : null;
    return rpcStatus ? `HTTP ${status} (${rpcStatus})` : `HTTP ${status}`;
  }

  const netCode = extractNetworkCode(error);
  if (netCode) return `Network error (${netCode})`;

  if (error instanceof Error) {
    if (error.message.startsWith('Expected ')) {
      return error.message.slice(0, 120);
    }
    return error.name || 'Unexpected Gemini API error';
  }
  return 'Unexpected Gemini API error';
}

export function toUpstreamHttpException(
  statusCode: number | null,
): BadGatewayException | ServiceUnavailableException {
  if (statusCode === 429 || statusCode === 503) {
    return new ServiceUnavailableException(LAW_ADVISOR_UPSTREAM_ERROR_MESSAGE);
  }
  return new BadGatewayException(LAW_ADVISOR_UPSTREAM_ERROR_MESSAGE);
}
