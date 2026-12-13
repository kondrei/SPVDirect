import { ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiLogsService } from '../../api-logs/api-logs.service.js';
import { ApiLogMethod, ApiLogService } from '../../api-logs/dto/api-log.enums.js';
import type { Env } from '../../config/env.validation.js';
import { SnsSubscriptionStatus } from '../dto/common.enums.js';

const { sendMock, snsClientCtor } = vi.hoisted(() => ({
  sendMock: vi.fn(),
  snsClientCtor: vi.fn(),
}));

vi.mock('@aws-sdk/client-sns', () => {
  class FakeCommand {
    constructor(public readonly input: Record<string, unknown>) {}
  }
  return {
    SNSClient: class {
      constructor(config: Record<string, unknown>) {
        snsClientCtor(config);
      }
      send = sendMock;
    },
    SubscribeCommand: class extends FakeCommand {},
    GetSubscriptionAttributesCommand: class extends FakeCommand {},
    SetSubscriptionAttributesCommand: class extends FakeCommand {},
    UnsubscribeCommand: class extends FakeCommand {},
    PublishCommand: class extends FakeCommand {},
  };
});

import { SNS_NOTIFICATIONS_DISABLED } from '../constants.js';
import {
  SnsNotificationService,
  sanitizeSnsSubject,
} from './sns-notification.service.js';

const TOPIC_ARN = 'arn:aws:sns:eu-central-1:123456789012:spvdirect-fiscal';

function makeService(overrides: Partial<Env> = {}) {
  const values: Partial<Env> = {
    FISCAL_NOTIFICATIONS_ENABLED: true,
    AWS_SNS_REGION: 'eu-central-1',
    AWS_SNS_TOPIC_ARN: TOPIC_ARN,
    ...overrides,
  };
  const configService = {
    get: vi.fn((key: keyof Env) => values[key]),
  } as unknown as ConfigService<Env, true>;
  const record = vi.fn().mockResolvedValue(undefined);
  const apiLogsService = { record } as unknown as ApiLogsService;

  return {
    service: new SnsNotificationService(configService, apiLogsService),
    record,
  };
}

describe('sanitizeSnsSubject', () => {
  it('strips non-ASCII marks, newlines, leading spaces, and clamps length to 99 chars', () => {
    const raw =
      '  \nȘtire urgentă: Termene fiscale scadente pe 25.03.2026 pentru 50 de firme din portofoliu — verificare imediată';
    const clean = sanitizeSnsSubject(raw);

    expect(clean.length).toBeLessThanOrEqual(99);
    expect(clean.startsWith(' ')).toBe(false);
    expect(clean).not.toContain('\n');
    expect(clean).toContain('Stire urgenta:');
  });

  it('falls back to a safe ASCII default if stripped empty', () => {
    expect(sanitizeSnsSubject('\n\t  ')).toBe('SPVDirect Notification');
  });
});

describe('SnsNotificationService', () => {
  beforeEach(() => {
    sendMock.mockReset();
    snsClientCtor.mockReset();
  });

  it('reports disabled and throws ServiceUnavailableException when notifications are off', async () => {
    const { service } = makeService({
      FISCAL_NOTIFICATIONS_ENABLED: false,
      AWS_SNS_TOPIC_ARN: undefined,
    });

    expect(service.isEnabled()).toBe(false);
    await expect(
      service.subscribeAccountantEmail(4, 'contabil@example.ro'),
    ).rejects.toThrow(
      new ServiceUnavailableException(SNS_NOTIFICATIONS_DISABLED),
    );
  });

  it('subscribes an accountant email with ReturnSubscriptionArn and accountantId FilterPolicy', async () => {
    const subArn = `${TOPIC_ARN}:sub-4`;
    sendMock
      .mockResolvedValueOnce({
        $metadata: { httpStatusCode: 200 },
        SubscriptionArn: subArn,
      })
      .mockResolvedValueOnce({
        $metadata: { httpStatusCode: 200 },
        Attributes: { PendingConfirmation: 'true' },
      });

    const { service, record } = makeService();
    const res = await service.subscribeAccountantEmail(4, 'contabil@example.ro');

    expect(res).toEqual({
      subscriptionArn: subArn,
      status: SnsSubscriptionStatus.PendingConfirmation,
    });
    expect(sendMock.mock.calls[0]?.[0].input).toEqual({
      TopicArn: TOPIC_ARN,
      Protocol: 'email',
      Endpoint: 'contabil@example.ro',
      ReturnSubscriptionArn: true,
      Attributes: {
        FilterPolicy: JSON.stringify({ accountantId: ['4'] }),
      },
    });
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        accountantId: 4,
        service: ApiLogService.AwsSns,
        method: ApiLogMethod.Post,
        endpoint: 'Subscribe',
        statusCode: 200,
      }),
    );
    expect(JSON.stringify(record.mock.calls)).not.toContain(
      'contabil@example.ro',
    );
  });

  it('updates FilterPolicy when existing subscription is confirmed with stale filter', async () => {
    const subArn = `${TOPIC_ARN}:sub-9`;
    sendMock
      .mockResolvedValueOnce({
        $metadata: { httpStatusCode: 200 },
        SubscriptionArn: subArn,
      })
      .mockResolvedValueOnce({
        $metadata: { httpStatusCode: 200 },
        Attributes: {
          PendingConfirmation: 'false',
          FilterPolicy: JSON.stringify({ accountantId: ['999'] }),
        },
      })
      .mockResolvedValueOnce({ $metadata: { httpStatusCode: 200 } });

    const { service } = makeService();
    const res = await service.subscribeAccountantEmail(9, 'a@b.ro');

    expect(res).toEqual({
      subscriptionArn: subArn,
      status: SnsSubscriptionStatus.Confirmed,
    });
    expect(sendMock).toHaveBeenCalledTimes(3);
    expect(sendMock.mock.calls[2]?.[0].input).toEqual({
      SubscriptionArn: subArn,
      AttributeName: 'FilterPolicy',
      AttributeValue: JSON.stringify({ accountantId: ['9'] }),
    });
  });

  it('returns NotSubscribed when SNS subscription ARN is missing in AWS', async () => {
    const notFound = Object.assign(new Error('Subscription does not exist'), {
      name: 'NotFoundException',
      $metadata: { httpStatusCode: 404 },
    });
    sendMock.mockRejectedValueOnce(notFound);

    const { service, record } = makeService();
    const status = await service.getSubscriptionStatus(
      7,
      `${TOPIC_ARN}:deleted-sub`,
    );

    expect(status).toBe(SnsSubscriptionStatus.NotSubscribed);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: 'GetSubscriptionAttributes',
        statusCode: 404,
      }),
    );
  });

  it('ignores NotFound and pending-confirmation errors on unsubscribe', async () => {
    const pendingErr = Object.assign(
      new Error('Cannot unsubscribe a subscription in pending confirmation state'),
      { name: 'InvalidParameterException', $metadata: { httpStatusCode: 400 } },
    );
    const notFoundErr = Object.assign(new Error('Subscription does not exist'), {
      name: 'NotFoundException',
      $metadata: { httpStatusCode: 404 },
    });
    sendMock.mockRejectedValueOnce(pendingErr).mockRejectedValueOnce(notFoundErr);

    const { service } = makeService();
    await expect(
      service.unsubscribe(7, `${TOPIC_ARN}:pending`),
    ).resolves.toBe(true);
    await expect(
      service.unsubscribe(7, `${TOPIC_ARN}:missing`),
    ).resolves.toBe(true);
  });

  it('publishes grouped digest with accountantId MessageAttribute and returns MessageId', async () => {
    sendMock.mockResolvedValueOnce({
      $metadata: { httpStatusCode: 200 },
      MessageId: 'msg-123',
    });

    const { service, record } = makeService({
      AWS_ACCESS_KEY_ID: 'AKIA123',
      AWS_SECRET_ACCESS_KEY: 'secret-key',
    });
    const result = await service.publishAccountantDigest(
      12,
      'SPVDirect: Termene fiscale scadente pe 25.03.2026',
      'Rezumat obligații',
    );

    expect(result).toEqual({ messageId: 'msg-123' });
    expect(snsClientCtor).toHaveBeenCalledWith({
      region: 'eu-central-1',
      credentials: { accessKeyId: 'AKIA123', secretAccessKey: 'secret-key' },
    });
    expect(sendMock.mock.calls[0]?.[0].input).toEqual({
      TopicArn: TOPIC_ARN,
      Subject: 'SPVDirect: Termene fiscale scadente pe 25.03.2026',
      Message: 'Rezumat obligații',
      MessageAttributes: {
        accountantId: { DataType: 'String', StringValue: '12' },
      },
    });
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        accountantId: 12,
        endpoint: 'Publish',
        statusCode: 200,
      }),
    );
  });

  it('handles case-insensitive pending confirmation ARNs on subscribe, status check, and unsubscribe', async () => {
    sendMock.mockResolvedValueOnce({
      $metadata: { httpStatusCode: 200 },
      SubscriptionArn: 'Pending confirmation',
    });

    const { service } = makeService();
    const sub = await service.subscribeAccountantEmail(5, 'c@spv.ro');
    expect(sub).toEqual({
      subscriptionArn: 'Pending confirmation',
      status: SnsSubscriptionStatus.PendingConfirmation,
    });
    expect(sendMock).toHaveBeenCalledOnce();

    const status = await service.getSubscriptionStatus(5, 'Pending Confirmation');
    expect(status).toBe(SnsSubscriptionStatus.PendingConfirmation);

    await expect(
      service.unsubscribe(5, 'Pending Confirmation'),
    ).resolves.toBe(true);
    expect(sendMock).toHaveBeenCalledOnce();
  });

  it('returns false without calling AWS SNS when notifications are disabled', async () => {
    const { service } = makeService({ FISCAL_NOTIFICATIONS_ENABLED: false });

    await expect(
      service.unsubscribe(5, `${TOPIC_ARN}:sub-disabled`),
    ).resolves.toBe(false);
    expect(sendMock).not.toHaveBeenCalled();
    expect(snsClientCtor).not.toHaveBeenCalled();
  });
});
