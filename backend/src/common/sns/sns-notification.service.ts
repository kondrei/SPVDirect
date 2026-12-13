import {
  GetSubscriptionAttributesCommand,
  PublishCommand,
  SNSClient,
  SetSubscriptionAttributesCommand,
  SubscribeCommand,
  UnsubscribeCommand,
} from '@aws-sdk/client-sns';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiLogsService } from '../../api-logs/api-logs.service.js';
import { ApiLogMethod, ApiLogService } from '../../api-logs/dto/api-log.enums.js';
import { trackApiCall } from '../../api-logs/track-api-call.js';
import {
  MAX_SNS_SUBJECT_LENGTH,
  SNS_DEFAULT_SUBJECT,
  SNS_NOTIFICATIONS_DISABLED,
  SNS_PENDING_ARN,
} from '../constants.js';
import {
  SnsAwsError,
  SnsBooleanAttr,
  SnsOperation,
  SnsSubscriptionStatus,
} from '../dto/common.enums.js';
import type { SnsPublishResult, SnsSubscribeResult } from '../dto/common.types.js';
import type { Env } from '../../config/env.validation.js';

function filterPolicyFor(accountantId: number): string {
  return JSON.stringify({ accountantId: [String(accountantId)] });
}

export function sanitizeSnsSubject(subject: string): string {
  const ascii = subject
    .normalize('NFKD')
    .replaceAll(/[^\x20-\x7E]/g, '')
    .replaceAll(/\s+/g, ' ')
    .trimStart();
  const sliced = ascii.slice(0, MAX_SNS_SUBJECT_LENGTH).trimEnd();
  return sliced || SNS_DEFAULT_SUBJECT;
}

function awsHttpStatus(err: unknown): number | null {
  if (typeof err !== 'object' || err === null || !('$metadata' in err)) {
    return null;
  }
  const meta = (err as { $metadata?: { httpStatusCode?: number } }).$metadata;
  return typeof meta?.httpStatusCode === 'number' ? meta.httpStatusCode : null;
}

function awsErrorName(err: unknown): string | undefined {
  return err instanceof Error ? err.name : undefined;
}

function isNotFoundSnsError(err: unknown): boolean {
  return (
    awsErrorName(err) === SnsAwsError.NotFound || awsHttpStatus(err) === 404
  );
}

function isPendingArn(arn: string | null | undefined): boolean {
  return typeof arn === 'string' && arn.trim().toLowerCase() === SNS_PENDING_ARN;
}

function isPendingUnsubscribeError(err: unknown): boolean {
  if (awsErrorName(err) !== SnsAwsError.InvalidParameter) return false;
  return (
    err instanceof Error &&
    err.message.toLowerCase().includes(SNS_PENDING_ARN)
  );
}

@Injectable()
export class SnsNotificationService {
  private client: SNSClient | null = null;

  constructor(
    private readonly configService: ConfigService<Env, true>,
    private readonly apiLogsService: ApiLogsService,
  ) {}

  isEnabled(): boolean {
    return (
      this.configService.get('FISCAL_NOTIFICATIONS_ENABLED', { infer: true }) ===
        true && Boolean(this.topicArn())
    );
  }

  async subscribeAccountantEmail(
    accountantId: number,
    email: string,
  ): Promise<SnsSubscribeResult> {
    const topicArn = this.requireTopicArn();
    const policy = filterPolicyFor(accountantId);

    const response = await this.callSns(
      accountantId,
      ApiLogMethod.Post,
      SnsOperation.Subscribe,
      () =>
        this.getClient().send(
          new SubscribeCommand({
            TopicArn: topicArn,
            Protocol: 'email',
            Endpoint: email,
            ReturnSubscriptionArn: true,
            Attributes: { FilterPolicy: policy },
          }),
        ),
    );

    const subscriptionArn = response.SubscriptionArn ?? SNS_PENDING_ARN;
    if (isPendingArn(subscriptionArn)) {
      return {
        subscriptionArn,
        status: SnsSubscriptionStatus.PendingConfirmation,
      };
    }

    const { status, filterPolicy } = await this.fetchSubscriptionState(
      accountantId,
      subscriptionArn,
    );

    if (
      status === SnsSubscriptionStatus.Confirmed &&
      filterPolicy !== policy
    ) {
      await this.callSns(
        accountantId,
        ApiLogMethod.Put,
        SnsOperation.SetSubscriptionAttributes,
        () =>
          this.getClient().send(
            new SetSubscriptionAttributesCommand({
              SubscriptionArn: subscriptionArn,
              AttributeName: 'FilterPolicy',
              AttributeValue: policy,
            }),
          ),
      );
    }

    return { subscriptionArn, status };
  }

  async getSubscriptionStatus(
    accountantId: number,
    subscriptionArn: string | null | undefined,
  ): Promise<SnsSubscriptionStatus> {
    if (!subscriptionArn) return SnsSubscriptionStatus.NotSubscribed;
    if (isPendingArn(subscriptionArn)) {
      return SnsSubscriptionStatus.PendingConfirmation;
    }
    if (!this.isEnabled()) {
      return SnsSubscriptionStatus.PendingConfirmation;
    }

    try {
      const { status } = await this.fetchSubscriptionState(
        accountantId,
        subscriptionArn,
      );
      return status;
    } catch (err) {
      if (isNotFoundSnsError(err)) {
        return SnsSubscriptionStatus.NotSubscribed;
      }
      throw err;
    }
  }

  async unsubscribe(
    accountantId: number | null,
    subscriptionArn: string | null | undefined,
  ): Promise<boolean> {
    if (!subscriptionArn || isPendingArn(subscriptionArn)) {
      return true;
    }
    if (!this.isEnabled()) {
      return false;
    }

    try {
      await this.callSns(
        accountantId,
        ApiLogMethod.Delete,
        SnsOperation.Unsubscribe,
        () =>
          this.getClient().send(
            new UnsubscribeCommand({ SubscriptionArn: subscriptionArn }),
          ),
      );
      return true;
    } catch (err) {
      if (isNotFoundSnsError(err) || isPendingUnsubscribeError(err)) {
        return true;
      }
      throw err;
    }
  }

  async publishAccountantDigest(
    accountantId: number,
    subject: string,
    message: string,
  ): Promise<SnsPublishResult> {
    const topicArn = this.requireTopicArn();

    const response = await this.callSns(
      accountantId,
      ApiLogMethod.Post,
      SnsOperation.Publish,
      () =>
        this.getClient().send(
          new PublishCommand({
            TopicArn: topicArn,
            Subject: sanitizeSnsSubject(subject),
            Message: message,
            MessageAttributes: {
              accountantId: {
                DataType: 'String',
                StringValue: String(accountantId),
              },
            },
          }),
        ),
    );

    return { messageId: response.MessageId ?? '' };
  }

  private async fetchSubscriptionState(
    accountantId: number,
    subscriptionArn: string,
  ): Promise<{ status: SnsSubscriptionStatus; filterPolicy?: string }> {
    const res = await this.callSns(
      accountantId,
      ApiLogMethod.Get,
      SnsOperation.GetSubscriptionAttributes,
      () =>
        this.getClient().send(
          new GetSubscriptionAttributesCommand({
            SubscriptionArn: subscriptionArn,
          }),
        ),
    );
    const pending = res.Attributes?.PendingConfirmation !== SnsBooleanAttr.False;
    return {
      status: pending
        ? SnsSubscriptionStatus.PendingConfirmation
        : SnsSubscriptionStatus.Confirmed,
      filterPolicy: res.Attributes?.FilterPolicy,
    };
  }

  private async callSns<T extends { $metadata?: { httpStatusCode?: number } }>(
    accountantId: number | null,
    method: ApiLogMethod,
    endpoint: SnsOperation,
    work: () => Promise<T>,
  ): Promise<T> {
    return trackApiCall(
      this.apiLogsService,
      {
        accountantId,
        anafConnectionId: null,
        companyId: null,
        service: ApiLogService.AwsSns,
        method,
        endpoint,
      },
      async (outcome) => {
        try {
          const result = await work();
          outcome.statusCode = result.$metadata?.httpStatusCode ?? 200;
          return result;
        } catch (err) {
          outcome.statusCode = awsHttpStatus(err);
          outcome.error =
            err instanceof Error ? err.message : 'Eroare AWS SNS';
          throw err;
        }
      },
    );
  }

  private topicArn(): string | undefined {
    return this.configService.get('AWS_SNS_TOPIC_ARN', { infer: true });
  }

  private requireTopicArn(): string {
    const topicArn = this.topicArn();
    const enabled =
      this.configService.get('FISCAL_NOTIFICATIONS_ENABLED', { infer: true }) ===
      true;
    if (!enabled || !topicArn) {
      throw new ServiceUnavailableException(SNS_NOTIFICATIONS_DISABLED);
    }
    return topicArn;
  }

  private getClient(): SNSClient {
    if (this.client) return this.client;
    const region = this.configService.get('AWS_SNS_REGION', { infer: true });
    const accessKeyId = this.configService.get('AWS_ACCESS_KEY_ID', {
      infer: true,
    });
    const secretAccessKey = this.configService.get('AWS_SECRET_ACCESS_KEY', {
      infer: true,
    });
    this.client = new SNSClient({
      region,
      ...(accessKeyId && secretAccessKey
        ? { credentials: { accessKeyId, secretAccessKey } }
        : {}),
    });
    return this.client;
  }
}
