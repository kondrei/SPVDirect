import { Injectable } from '@nestjs/common';
import type { ActivityItem } from '../../api-logs/dto/api-log.types.js';
import { accountExported } from '../../api-logs/activity-entries.js';
import { ActivityLogsService } from '../../api-logs/activity-logs.service.js';
import type { AnafConnection } from '../../anaf/anaf-connection.entity.js';
import { AnafConnectionRepository } from '../../anaf/repositories/anaf-connection.repository.js';
import { normalizeCif } from '../../anaf/spv/services/spv-archive.service.js';
import { SpvMessageRepository } from '../../anaf/spv/repositories/spv-message.repository.js';
import type { SpvMessage } from '../../anaf/spv/spv-message.entity.js';
import type { Company } from '../../companies/company.entity.js';
import {
  CompanyExportService,
  json,
} from '../../companies/deletion/company-export.service.js';
import type { CompanyExport } from '../../companies/dto/company.types.js';
import { toCsv, type CsvValue } from '../../companies/deletion/csv.js';
import { ZipStream } from '../../companies/deletion/zip-stream.js';
import { CompaniesService } from '../../companies/services/companies.service.js';
import { AccountantNotificationSettingsRepository } from '../../fiscal-calendar/repositories/accountant-notification-settings.repository.js';
import { FiscalNotificationDeliveryRepository } from '../../fiscal-calendar/repositories/fiscal-notification-delivery.repository.js';
import type { ExportedLawAdvisorSession } from '../../law-advisor/dto/law-advisor.types.js';
import type { LawAdvisorMessage } from '../../law-advisor/law-advisor-message.entity.js';
import type { LawAdvisorSession } from '../../law-advisor/law-advisor-session.entity.js';
import { LawAdvisorMessageRepository } from '../../law-advisor/repositories/law-advisor-message.repository.js';
import { LawAdvisorSessionRepository } from '../../law-advisor/repositories/law-advisor-session.repository.js';
import {
  toMessageView,
  toSessionSummary,
} from '../../law-advisor/services/law-advisor-sessions.service.js';
import { AccountantsService } from '../services/accountants.service.js';
import {
  ACTIVITY_HEADER,
  COMPANY_HEADER,
  CONNECTION_HEADER,
  accountExportFilename,
} from '../dto/accountant.constants.js';
import { AccountExportFile } from '../dto/accountant.enums.js';

@Injectable()
export class AccountExportService {
  constructor(
    private readonly accountantsService: AccountantsService,
    private readonly companiesService: CompaniesService,
    private readonly companyExportService: CompanyExportService,
    private readonly anafConnectionRepository: AnafConnectionRepository,
    private readonly spvMessageRepository: SpvMessageRepository,
    private readonly activityLogsService: ActivityLogsService,
    private readonly accountantNotificationSettingsRepository: AccountantNotificationSettingsRepository,
    private readonly fiscalNotificationDeliveryRepository: FiscalNotificationDeliveryRepository,
    private readonly lawAdvisorSessionRepository: LawAdvisorSessionRepository,
    private readonly lawAdvisorMessageRepository: LawAdvisorMessageRepository,
  ) {}

  async export(accountantId: number, now = new Date()): Promise<CompanyExport> {
    const profile = await this.accountantsService.getProfile(accountantId);
    await this.activityLogsService.record(accountantId, accountExported());
    const zip = new ZipStream();
    void this.companyExportService.stream(
      zip,
      `account ${accountantId}`,
      async (errors) => {
        const [
          companies,
          connections,
          activity,
          notificationSettings,
          notificationDeliveries,
          lawAdvisorSessions,
        ] = await Promise.all([
          this.companiesService.list(accountantId),
          this.anafConnectionRepository.listInOrder(accountantId),
          this.activityLogsService.all(accountantId),
          this.accountantNotificationSettingsRepository.findByAccountantId(
            accountantId,
          ),
          this.fiscalNotificationDeliveryRepository.findAccountantDigests(
            accountantId,
          ),
          this.lawAdvisorSessionRepository.listAllOfAccountant(accountantId),
        ]);
        zip.add(AccountExportFile.Profile, json(profile));
        if (notificationSettings) {
          zip.add(
            AccountExportFile.NotificationSettings,
            json({
              accountantId: notificationSettings.accountantId,
              snsEmailEnabled: notificationSettings.snsEmailEnabled,
              autoNotifyUnconfirmedCompanies:
                notificationSettings.autoNotifyUnconfirmedCompanies,
              leadDays: notificationSettings.leadDays,
              createdAt: notificationSettings.createdAt,
              updatedAt: notificationSettings.updatedAt,
            }),
          );
        }
        if (notificationDeliveries.length > 0) {
          zip.add(
            AccountExportFile.NotificationDeliveries,
            json(notificationDeliveries),
          );
        }
        if (lawAdvisorSessions.length > 0) {
          const sessionMessages =
            await this.lawAdvisorMessageRepository.listForSessions(
              lawAdvisorSessions.map((session) => session.id),
            );
          zip.add(
            AccountExportFile.LawAdvisorSessions,
            json(packLawAdvisorSessions(lawAdvisorSessions, sessionMessages)),
          );
        }
        zip.add(
          AccountExportFile.Connections,
          toCsv(
            CONNECTION_HEADER,
            connections.map((c) => connectionRow(c)),
          ),
        );
        zip.add(
          AccountExportFile.Companies,
          toCsv(
            COMPANY_HEADER,
            companies.map((c) => companyRow(c)),
          ),
        );
        zip.add(
          AccountExportFile.Activity,
          toCsv(
            ACTIVITY_HEADER,
            activity.map((a) => activityRow(a)),
          ),
        );
        for (const company of companies) {
          const done = await this.companyExportService.writeCompany(
            zip,
            company,
            `${folder(company)}/`,
            errors,
          );
          if (!done) return;
        }
        await this.companyExportService.writeSpv(
          zip,
          accountantId,
          await this.unmatchedMessages(accountantId, companies),
          AccountExportFile.UnmatchedSpv,
          errors,
        );
      },
    );
    return {
      content: zip.output,
      contentType: 'application/zip',
      filename: accountExportFilename(now),
    };
  }

  private async unmatchedMessages(
    accountantId: number,
    companies: Company[],
  ): Promise<SpvMessage[]> {
    const cuis = new Set(companies.map((c) => c.cui));
    const messages = await this.spvMessageRepository.unmatched(accountantId);
    return messages.filter((m) => !cuis.has(normalizeCif(m.cif) ?? ''));
  }
}

function folder(company: Company): string {
  return `${AccountExportFile.CompaniesFolder}/${company.cui}`;
}

function connectionRow(c: AnafConnection): CsvValue[] {
  return [
    c.id,
    c.label,
    c.certSerial,
    c.roles.join(','),
    c.source,
    c.status,
    c.accessExpiresAt,
    c.refreshExpiresAt,
    c.createdAt,
  ];
}

function activityRow(a: ActivityItem): CsvValue[] {
  return [
    a.createdAt,
    a.accountantName,
    a.action,
    a.companyId,
    a.description,
    JSON.stringify(a.details),
  ];
}

function companyRow(c: Company): CsvValue[] {
  return [c.id, c.cui, c.name, folder(c), c.createdAt];
}

function packLawAdvisorSessions(
  sessions: readonly LawAdvisorSession[],
  messages: readonly LawAdvisorMessage[],
): ExportedLawAdvisorSession[] {
  const bySession = new Map<number, LawAdvisorMessage[]>();
  for (const message of messages) {
    const bucket = bySession.get(message.sessionId);
    if (bucket) {
      bucket.push(message);
    } else {
      bySession.set(message.sessionId, [message]);
    }
  }
  return sessions.map((session) => ({
    ...toSessionSummary(session),
    messages: (bySession.get(session.id) ?? []).map((message) =>
      toMessageView(message),
    ),
  }));
}
