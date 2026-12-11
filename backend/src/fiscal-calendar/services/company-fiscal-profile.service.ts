import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { companyFiscalProfileUpdated } from '../../api-logs/activity-entries.js';
import { ActivityLogsService } from '../../api-logs/activity-logs.service.js';
import type { Company } from '../../companies/company.entity.js';
import { lockLiveCompany } from '../../companies/company-lock.js';
import { CompanyRepository } from '../../companies/repositories/company.repository.js';
import { CompaniesService } from '../../companies/services/companies.service.js';
import { InvoiceRepository } from '../../invoices/repositories/invoice.repository.js';
import type { CompanyFiscalProfile } from '../company-fiscal-profile.entity.js';
import {
  BULK_CLIENT_EMAIL_MISSING_ERROR,
  BULK_COMPANY_NOT_OWNED_ERROR,
  BULK_EMPTY_COMPANIES_ERROR,
  CLIENT_EMAIL_MISSING_ERROR,
} from '../dto/fiscal-calendar.constants.js';
import type {
  BulkUpdateFiscalProfilesDto,
  UpdateCompanyFiscalProfileDto,
} from '../dto/fiscal-calendar.dto.js';
import { FiscalProfileSource } from '../dto/fiscal-calendar.enums.js';
import type {
  BulkProfileUpdateResult,
  CompanyFiscalProfileView,
} from '../dto/fiscal-calendar.types.js';
import { inferFiscalProfile } from '../helpers/fiscal-profile-inference.js';
import { addDaysIso, todayInBucharest } from '../helpers/romanian-holidays.js';
import { CompanyFiscalProfileRepository } from '../repositories/company-fiscal-profile.repository.js';
import { AnafFiscalEnrichmentService } from './anaf-fiscal-enrichment.service.js';
import { resolveEffectiveProfile } from './fiscal-eligibility.service.js';

function toProfileView(
  company: Company,
  stored: CompanyFiscalProfile | undefined,
  intraEuIds: Set<number>,
): CompanyFiscalProfileView {
  const { effective, confirmed, notifyClientByEmail } = resolveEffectiveProfile(
    company,
    stored,
    intraEuIds,
  );
  return {
    companyId: company.id,
    companyName: company.name,
    companyCui: company.cui,
    companyEmail: company.email,
    inactive: company.inactive === true,
    vatPayer: Boolean(company.vatPayer),
    vatOnCollection: Boolean(company.vatOnCollection),
    caenCode: company.caenCode,
    ...effective,
    notifyClientByEmail,
    source: confirmed
      ? FiscalProfileSource.Confirmed
      : FiscalProfileSource.Estimated,
    profileConfirmedAt: stored?.profileConfirmedAt
      ? stored.profileConfirmedAt.toISOString()
      : null,
    anafEnrichedAt: stored?.anafEnrichedAt
      ? stored.anafEnrichedAt.toISOString()
      : null,
    updatedAt: stored?.updatedAt ? stored.updatedAt.toISOString() : null,
  };
}

@Injectable()
export class CompanyFiscalProfileService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly companiesService: CompaniesService,
    private readonly companyRepository: CompanyRepository,
    private readonly companyFiscalProfileRepository: CompanyFiscalProfileRepository,
    private readonly invoiceRepository: InvoiceRepository,
    private readonly anafFiscalEnrichmentService: AnafFiscalEnrichmentService,
    private readonly activityLogsService: ActivityLogsService,
  ) {}

  async get(
    accountantId: number,
    companyId: number,
  ): Promise<CompanyFiscalProfileView> {
    const company = await this.companiesService.get(accountantId, companyId);
    const [stored, intraEuIds] = await Promise.all([
      this.companyFiscalProfileRepository.findByCompanyId(company.id),
      this.recentIntraEuCompanySet(accountantId),
    ]);
    return toProfileView(company, stored ?? undefined, intraEuIds);
  }

  async update(
    accountantId: number,
    companyId: number,
    dto: UpdateCompanyFiscalProfileDto,
  ): Promise<CompanyFiscalProfileView> {
    const company = await this.companiesService.get(accountantId, companyId);
    if (dto.notifyClientByEmail === true && !company.email?.trim()) {
      throw new BadRequestException(CLIENT_EMAIL_MISSING_ERROR);
    }

    const intraEuIds = await this.recentIntraEuCompanySet(accountantId);

    const saved = await this.dataSource.transaction(async (manager) => {
      await lockLiveCompany(
        this.companyRepository,
        manager,
        accountantId,
        company.id,
      );
      const existing =
        await this.companyFiscalProfileRepository.findByCompanyId(
          company.id,
          manager,
        );
      const { effective, notifyClientByEmail } = resolveEffectiveProfile(
        company,
        existing ?? undefined,
        intraEuIds,
      );
      const confirmedAt =
        dto.confirm === false
          ? null
          : (existing?.profileConfirmedAt ?? new Date());

      return this.companyFiscalProfileRepository.upsert(
        {
          companyId: company.id,
          incomeTaxRegime: dto.incomeTaxRegime ?? effective.incomeTaxRegime,
          vatFilingPeriod: dto.vatFilingPeriod ?? effective.vatFilingPeriod,
          payrollPeriod: dto.payrollPeriod ?? effective.payrollPeriod,
          hasIntracommunityOps:
            dto.hasIntracommunityOps ?? effective.hasIntracommunityOps,
          hasOss: dto.hasOss ?? effective.hasOss,
          hasExcise: dto.hasExcise ?? effective.hasExcise,
          agricSpecialRegime:
            dto.agricSpecialRegime ?? effective.agricSpecialRegime,
          cultRegime: dto.cultRegime ?? effective.cultRegime,
          bilantEmployeesHint: effective.bilantEmployeesHint,
          bilantTurnoverHint: effective.bilantTurnoverHint,
          notifyClientByEmail: dto.notifyClientByEmail ?? notifyClientByEmail,
          profileConfirmedAt: confirmedAt,
          anafEnrichedAt: existing?.anafEnrichedAt ?? null,
        },
        manager,
      );
    });

    await this.activityLogsService.record(
      accountantId,
      companyFiscalProfileUpdated(company),
    );
    return toProfileView(company, saved, intraEuIds);
  }

  async bulkUpdate(
    accountantId: number,
    dto: BulkUpdateFiscalProfilesDto,
  ): Promise<BulkProfileUpdateResult> {
    const targetIds = [...new Set(dto.companyIds)];
    if (!targetIds.length) {
      throw new BadRequestException(BULK_EMPTY_COMPANIES_ERROR);
    }

    const [ownedCompanies, intraEuIds] = await Promise.all([
      this.companyRepository.listByName(accountantId),
      this.recentIntraEuCompanySet(accountantId),
    ]);

    const companyById = new Map(ownedCompanies.map((c) => [c.id, c]));
    const targetCompanies: Company[] = [];
    for (const id of targetIds) {
      const company = companyById.get(id);
      if (!company) {
        throw new NotFoundException(BULK_COMPANY_NOT_OWNED_ERROR);
      }
      if (dto.notifyClientByEmail === true && !company.email?.trim()) {
        throw new BadRequestException(BULK_CLIENT_EMAIL_MISSING_ERROR);
      }
      targetCompanies.push(company);
    }

    const now = new Date();
    const savedViews = await this.dataSource.transaction(async (manager) => {
      const lockedIds = new Set(
        await this.companyRepository.lockLive(manager, accountantId),
      );
      for (const company of targetCompanies) {
        if (!lockedIds.has(company.id)) {
          throw new NotFoundException(BULK_COMPANY_NOT_OWNED_ERROR);
        }
      }
      const existingProfiles =
        await this.companyFiscalProfileRepository.findByCompanyIds(
          targetIds,
          manager,
        );
      const profileById = new Map(
        existingProfiles.map((p) => [p.companyId, p]),
      );

      const views: CompanyFiscalProfileView[] = [];
      for (const company of targetCompanies) {
        const existing = profileById.get(company.id);
        const { effective, notifyClientByEmail } = resolveEffectiveProfile(
          company,
          existing,
          intraEuIds,
        );
        const profileConfirmedAt =
          dto.confirm === false
            ? null
            : (existing?.profileConfirmedAt ?? now);

        const saved = await this.companyFiscalProfileRepository.upsert(
          {
            companyId: company.id,
            incomeTaxRegime: dto.incomeTaxRegime ?? effective.incomeTaxRegime,
            vatFilingPeriod: dto.vatFilingPeriod ?? effective.vatFilingPeriod,
            payrollPeriod: dto.payrollPeriod ?? effective.payrollPeriod,
            hasIntracommunityOps:
              dto.hasIntracommunityOps ?? effective.hasIntracommunityOps,
            hasOss: dto.hasOss ?? effective.hasOss,
            hasExcise: dto.hasExcise ?? effective.hasExcise,
            agricSpecialRegime: effective.agricSpecialRegime,
            cultRegime: effective.cultRegime,
            bilantEmployeesHint: effective.bilantEmployeesHint,
            bilantTurnoverHint: effective.bilantTurnoverHint,
            notifyClientByEmail: dto.notifyClientByEmail ?? notifyClientByEmail,
            profileConfirmedAt,
            anafEnrichedAt: existing?.anafEnrichedAt ?? null,
          },
          manager,
        );
        views.push(toProfileView(company, saved, intraEuIds));
      }
      return views;
    });

    await this.activityLogsService.recordMany(
      accountantId,
      targetCompanies.map((company) => companyFiscalProfileUpdated(company)),
    );

    return { updated: savedViews, count: savedViews.length };
  }

  async refreshFromAnaf(
    accountantId: number,
    companyId: number,
  ): Promise<CompanyFiscalProfileView> {
    const company = await this.companiesService.get(accountantId, companyId);
    const [intraEuIds, enrichment] = await Promise.all([
      this.recentIntraEuCompanySet(accountantId),
      this.anafFiscalEnrichmentService.enrichCompany(
        accountantId,
        company.id,
        company.cui,
      ),
    ]);

    const saved = await this.dataSource.transaction(async (manager) => {
      await lockLiveCompany(
        this.companyRepository,
        manager,
        accountantId,
        company.id,
      );
      const existing =
        await this.companyFiscalProfileRepository.findByCompanyId(
          company.id,
          manager,
        );
      const inferred = inferFiscalProfile(
        company,
        enrichment,
        intraEuIds.has(company.id),
      );
      const keepConfirmed = Boolean(existing?.profileConfirmedAt);

      return this.companyFiscalProfileRepository.upsert(
        {
          companyId: company.id,
          incomeTaxRegime:
            keepConfirmed && existing
              ? existing.incomeTaxRegime
              : inferred.incomeTaxRegime,
          vatFilingPeriod:
            keepConfirmed && existing
              ? existing.vatFilingPeriod
              : inferred.vatFilingPeriod,
          payrollPeriod:
            keepConfirmed && existing
              ? existing.payrollPeriod
              : inferred.payrollPeriod,
          hasIntracommunityOps:
            keepConfirmed && existing
              ? existing.hasIntracommunityOps
              : inferred.hasIntracommunityOps,
          hasOss:
            keepConfirmed && existing ? existing.hasOss : inferred.hasOss,
          hasExcise:
            keepConfirmed && existing
              ? existing.hasExcise
              : inferred.hasExcise,
          agricSpecialRegime: enrichment.agricSpecialRegime,
          cultRegime: enrichment.cultRegime,
          bilantEmployeesHint: enrichment.bilantEmployeesHint,
          bilantTurnoverHint: enrichment.bilantTurnoverHint,
          notifyClientByEmail: existing?.notifyClientByEmail ?? false,
          profileConfirmedAt: existing?.profileConfirmedAt ?? null,
          anafEnrichedAt: enrichment.enrichedAt,
        },
        manager,
      );
    });

    await this.activityLogsService.record(
      accountantId,
      companyFiscalProfileUpdated(company),
    );
    return toProfileView(company, saved, intraEuIds);
  }

  private async recentIntraEuCompanySet(
    accountantId: number,
  ): Promise<Set<number>> {
    const today = todayInBucharest();
    const ids = await this.invoiceRepository.companiesWithIntraEuInPeriod(
      accountantId,
      addDaysIso(today, -90),
      today,
    );
    return new Set(ids);
  }
}
