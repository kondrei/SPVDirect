import { NotFoundException } from '@nestjs/common';
import { strFromU8, unzipSync } from 'fflate';
import type { Readable } from 'node:stream';
import { IsNull, type Repository } from 'typeorm';
import type { AnafConnection } from '../../anaf/anaf-connection.entity.js';
import type { SpvMessage } from '../../anaf/spv/spv-message.entity.js';
import type { Company } from '../../companies/company.entity.js';
import { CompanyExportService } from '../../companies/deletion/company-export.service.js';
import type { CompanyExport } from '../../companies/dto/company.types.js';
import type { ZipStream } from '../../companies/deletion/zip-stream.js';
import type { CompaniesService } from '../../companies/services/companies.service.js';
import type { AccountantNotificationSettings } from '../../fiscal-calendar/accountant-notification-settings.entity.js';
import type { FiscalNotificationDelivery } from '../../fiscal-calendar/fiscal-notification-delivery.entity.js';
import { AccountantNotificationSettingsRepository } from '../../fiscal-calendar/repositories/accountant-notification-settings.repository.js';
import { FiscalNotificationDeliveryRepository } from '../../fiscal-calendar/repositories/fiscal-notification-delivery.repository.js';
import { LawAdvisorMessageRole } from '../../law-advisor/dto/law-advisor.enums.js';
import type { LawAdvisorMessage } from '../../law-advisor/law-advisor-message.entity.js';
import type { LawAdvisorSession } from '../../law-advisor/law-advisor-session.entity.js';
import { LawAdvisorMessageRepository } from '../../law-advisor/repositories/law-advisor-message.repository.js';
import { LawAdvisorSessionRepository } from '../../law-advisor/repositories/law-advisor-session.repository.js';
import type { AccountantsService } from '../services/accountants.service.js';
import { AccountExportService } from './account-export.service.js';
import type { ActivityLogsService } from '../../api-logs/activity-logs.service.js';
import { ActivityAction } from '../../api-logs/dto/api-log.enums.js';
import { fakeActivityLogs } from '../../testing/activity-logs.js';
import { AnafConnectionRepository } from '../../anaf/repositories/anaf-connection.repository.js';
import { SpvMessageRepository } from '../../anaf/spv/repositories/spv-message.repository.js';

const COMPANIES = [
  { id: 7, accountantId: 1, cui: '123', name: 'ALFA SRL' },
  { id: 8, accountantId: 1, cui: '456', name: 'BETA SRL' },
] as Company[];

function setup(
  notificationSettings: Partial<AccountantNotificationSettings> | null = null,
  digests: Partial<FiscalNotificationDelivery>[] = [],
  lawSessions: LawAdvisorSession[] = [],
  lawMessages: LawAdvisorMessage[] = [],
) {
  const accountants = {
    getProfile: vi.fn().mockResolvedValue({ id: 1, email: 'a@b.ro' }),
  };
  const companies = { list: vi.fn().mockResolvedValue(COMPANIES) };
  const companyExport = Object.create(
    CompanyExportService.prototype,
  ) as CompanyExportService;
  const writeCompany = vi.fn(
    (zip: ZipStream, company: Company, prefix: string) => {
      zip.add(`${prefix}firma.json`, JSON.stringify({ cui: company.cui }));
      return Promise.resolve(true);
    },
  );
  Object.assign(companyExport, {
    logger: { error: vi.fn() },
    writeCompany,
    writeSpv: vi.fn(
      (zip: ZipStream, _id: number, messages: SpvMessage[], name: string) => {
        zip.add(`${name}.csv`, messages.map((m) => m.anafMessageId).join(','));
        return Promise.resolve(true);
      },
    ),
  });
  const connections = {
    find: vi.fn().mockResolvedValue([
      {
        id: 4,
        label: 'Token USB',
        certSerial: '4C00',
        roles: ['EFACTURA', 'ETRANSPORT'],
        source: 'self',
        status: 'active',
        accessTokenEnc: 'secret-access',
        refreshTokenEnc: 'secret-refresh',
      },
    ]),
  };
  const messages = {
    find: vi.fn().mockResolvedValue([
      { id: 1, anafMessageId: '900', cif: 'RO123' },
      { id: 2, anafMessageId: '901', cif: '999' },
    ]),
  };
  const notificationSettingsRepo = {
    findOneBy: vi.fn().mockResolvedValue(notificationSettings),
  };
  const deliveryRepo = {
    find: vi.fn().mockResolvedValue(digests),
  };
  const lawSessionRepo = {
    find: vi.fn().mockResolvedValue(lawSessions),
  };
  const lawMessageRepo = {
    find: vi.fn().mockResolvedValue(lawMessages),
  };
  const activity = fakeActivityLogs();
  const service = new AccountExportService(
    accountants as unknown as AccountantsService,
    companies as unknown as CompaniesService,
    companyExport,
    new AnafConnectionRepository(
      connections as unknown as Repository<AnafConnection>,
    ),
    new SpvMessageRepository(messages as unknown as Repository<SpvMessage>),
    activity as unknown as ActivityLogsService,
    new AccountantNotificationSettingsRepository(
      notificationSettingsRepo as unknown as Repository<AccountantNotificationSettings>,
    ),
    new FiscalNotificationDeliveryRepository(
      deliveryRepo as unknown as Repository<FiscalNotificationDelivery>,
    ),
    new LawAdvisorSessionRepository(
      lawSessionRepo as unknown as Repository<LawAdvisorSession>,
    ),
    new LawAdvisorMessageRepository(
      lawMessageRepo as unknown as Repository<LawAdvisorMessage>,
    ),
  );
  return {
    service,
    accountants,
    writeCompany,
    messages,
    deliveryRepo,
    lawSessionRepo,
    lawMessageRepo,
    activity,
  };
}

async function unzip(result: CompanyExport): Promise<Record<string, string>> {
  const chunks: Buffer[] = [];
  for await (const chunk of result.content as Readable) {
    chunks.push(chunk as Buffer);
  }
  return Object.fromEntries(
    Object.entries(unzipSync(Buffer.concat(chunks))).map(([n, b]) => [
      n,
      strFromU8(b),
    ]),
  );
}

describe('AccountExportService', () => {
  it('packs the profile, certificates, and one folder per company', async () => {
    const { service } = setup();
    const result = await service.export(1, new Date('2026-10-20T09:00:00Z'));
    expect(result.filename).toBe('cont-spvdirect-export-2026-10-20.zip');
    const files = await unzip(result);
    expect(Object.keys(files).toSorted((a, b) => a.localeCompare(b))).toEqual([
      'activitate.csv',
      'certificate.csv',
      'cont.json',
      'firme.csv',
      'firme/123/firma.json',
      'firme/456/firma.json',
      'spv-fara-firma.csv',
    ]);
    expect(JSON.parse(files['cont.json'])).toEqual({ id: 1, email: 'a@b.ro' });
    expect(files['firme.csv']).toContain('7;123;ALFA SRL;firme/123;');
  });

  it('includes setari-notificari.json without snsSubscriptionArn and notificari-fiscale.json when digests exist', async () => {
    const { service, deliveryRepo } = setup(
      {
        accountantId: 1,
        snsEmailEnabled: true,
        snsSubscriptionArn: 'arn:aws:sns:eu-central-1:123:topic:secret-sub',
        autoNotifyUnconfirmedCompanies: true,
        leadDays: [7, 3],
        createdAt: new Date('2026-10-01T00:00:00Z'),
        updatedAt: new Date('2026-10-02T00:00:00Z'),
      },
      [{ id: 33, accountantId: 1, companyId: null, dueDate: '2026-03-25' }],
    );
    const files = await unzip(await service.export(1));
    expect(files['setari-notificari.json']).toBeDefined();
    expect(JSON.parse(files['notificari-fiscale.json'])).toHaveLength(1);
    expect(deliveryRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { accountantId: 1, companyId: IsNull() },
      }),
    );
    const parsed = JSON.parse(files['setari-notificari.json']) as Record<
      string,
      unknown
    >;
    expect(parsed).toMatchObject({
      accountantId: 1,
      snsEmailEnabled: true,
      autoNotifyUnconfirmedCompanies: true,
      leadDays: [7, 3],
    });
    expect(parsed.snsSubscriptionArn).toBeUndefined();
    expect(JSON.stringify(files)).not.toContain('arn:aws:sns');
  });

  it('logs the export and adds the activity log with the accountant name', async () => {
    const { service, activity } = setup();
    activity.all.mockResolvedValue([
      {
        id: 1,
        action: ActivityAction.InvoiceIssued,
        companyId: 7,
        description:
          'Factura FCT 000001 a fost emisă către BETA SRL: 10,00 RON',
        details: { invoiceId: 9 },
        accountantName: 'Andrei K',
        createdAt: new Date('2026-10-20T08:00:00Z'),
      },
    ]);
    const files = await unzip(await service.export(1));
    expect(activity.record).toHaveBeenCalledWith(1, {
      action: ActivityAction.AccountExported,
      description: 'Exportul complet al contului a fost descărcat (ZIP)',
    });
    expect(files['activitate.csv']).toContain(
      'data;utilizator;operatiune;firma_id;descriere;detalii',
    );
    expect(files['activitate.csv']).toContain(
      '2026-10-20T08:00:00.000Z;Andrei K;invoice.issued;7;Factura FCT 000001 a fost emisă către BETA SRL: 10,00 RON;"{""invoiceId"":9}"',
    );
  });

  it('never puts ANAF tokens in the archive', async () => {
    const { service } = setup();
    const files = await unzip(await service.export(1));
    expect(files['certificate.csv']).toContain(
      '4;Token USB;4C00;EFACTURA,ETRANSPORT;self;active',
    );
    expect(JSON.stringify(files)).not.toContain('secret-');
  });

  it('adds only the SPV messages that match none of the companies', async () => {
    const { service, messages } = setup();
    const files = await unzip(await service.export(1));
    expect(messages.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { accountantId: 1, companyId: IsNull() },
      }),
    );
    expect(files['spv-fara-firma.csv']).toBe('901');
  });

  it('includes conversatii-anuska.json with ordered messages when Law Advisor sessions exist', async () => {
    const { service } = setup(
      null,
      [],
      [
        {
          id: 5,
          accountantId: 1,
          title: 'Termen facturare art. 319',
          createdAt: new Date('2026-12-15T10:00:00Z'),
          updatedAt: new Date('2026-12-15T10:01:00Z'),
        },
      ],
      [
        {
          id: 101,
          sessionId: 5,
          role: LawAdvisorMessageRole.User,
          content: 'Care este termenul de facturare?',
          citations: [],
          webSources: [],
          warnings: [],
          tokenUsage: null,
          createdAt: new Date('2026-12-15T10:00:00Z'),
        },
        {
          id: 102,
          sessionId: 5,
          role: LawAdvisorMessageRole.Advisor,
          content: 'Până la data de 15 a lunii următoare.',
          citations: [],
          webSources: [],
          warnings: [],
          tokenUsage: { inputTokens: 450, outputTokens: 28 },
          createdAt: new Date('2026-12-15T10:00:02Z'),
        },
      ],
    );
    const files = await unzip(await service.export(1));
    expect(files['conversatii-anuska.json']).toBeDefined();
    const exported = JSON.parse(files['conversatii-anuska.json']) as {
      id: number;
      title: string;
      messages: { role: string; usage: { inputTokens: number } | null }[];
    }[];
    expect(exported).toHaveLength(1);
    expect(exported[0]).toMatchObject({
      id: 5,
      title: 'Termen facturare art. 319',
    });
    expect(exported[0].messages).toHaveLength(2);
    expect(exported[0].messages[1].usage).toEqual({
      inputTokens: 450,
      outputTokens: 28,
    });
  });

  it('answers 404 before streaming for an unknown account', async () => {
    const { service, accountants, writeCompany } = setup();
    accountants.getProfile.mockRejectedValue(new NotFoundException());
    await expect(service.export(1)).rejects.toBeInstanceOf(NotFoundException);
    expect(writeCompany).not.toHaveBeenCalled();
  });
});
