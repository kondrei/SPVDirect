import type { SnsSubscriptionStatus } from './common.enums.js';

export interface SnsSubscribeResult {
  subscriptionArn: string;
  status: SnsSubscriptionStatus;
}

export interface SnsPublishResult {
  messageId: string;
}
