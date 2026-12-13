import { trackApiCall } from './track-api-call.js';

const target = {
  accountantId: 1,
  anafConnectionId: null,
  companyId: null,
  service: 'X',
  method: 'GET',
  endpoint: '/x',
};

describe('trackApiCall', () => {
  it('records the outcome the call reported, with its duration', async () => {
    const record = vi.fn().mockResolvedValue(undefined);
    await expect(
      trackApiCall({ record }, target, (outcome) => {
        outcome.statusCode = 201;
        return Promise.resolve('done');
      }),
    ).resolves.toBe('done');
    expect(record).toHaveBeenCalledWith({
      ...target,
      statusCode: 201,
      error: null,
      responseTimeMs: expect.any(Number),
    });
  });

  it('still records when the call throws', async () => {
    const record = vi.fn().mockResolvedValue(undefined);
    await expect(
      trackApiCall({ record }, target, (outcome) => {
        outcome.error = 'ECONNRESET';
        return Promise.reject(new Error('boom'));
      }),
    ).rejects.toThrow('boom');
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: null, error: 'ECONNRESET' }),
    );
  });

  it('merges target.details and outcome.details when provided', async () => {
    const record = vi.fn().mockResolvedValue(undefined);
    await trackApiCall(
      { record },
      { ...target, details: { request: { model: 'gemini' } } },
      (outcome) => {
        outcome.statusCode = 200;
        outcome.details = { response: { text: 'ok' } };
        return Promise.resolve('done');
      },
    );
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        details: {
          request: { model: 'gemini' },
          response: { text: 'ok' },
        },
      }),
    );
  });

  it('keeps target.details when the call throws before setting outcome.details', async () => {
    const record = vi.fn().mockResolvedValue(undefined);
    await expect(
      trackApiCall(
        { record },
        { ...target, details: { request: { model: 'gemini' } } },
        (outcome) => {
          outcome.statusCode = 500;
          outcome.error = 'HTTP 500';
          return Promise.reject(new Error('fail'));
        },
      ),
    ).rejects.toThrow('fail');
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        details: { request: { model: 'gemini' } },
      }),
    );
  });
});
