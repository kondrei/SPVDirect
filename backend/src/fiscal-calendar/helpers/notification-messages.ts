import { escapeHtml } from '../../common/html.js';
import { DIGEST_COMPANIES_PER_GROUP } from '../dto/fiscal-calendar.constants.js';
import type {
  AccountantDigestPayload,
  ClientReminderPayload,
} from '../dto/fiscal-calendar.types.js';
import { formatRoDate } from './romanian-holidays.js';

function leadDaysLabel(leadDays: number): string {
  if (leadDays === 0) return 'astăzi';
  if (leadDays === 1) return 'mâine';
  return `peste ${leadDays} zile`;
}

export function buildAccountantDigestMessage(
  payload: AccountantDigestPayload,
): { subject: string; message: string } {
  const dateLabel = formatRoDate(payload.dueDate);
  const subject = `SPVDirect: Termene fiscale scadente pe ${dateLabel}`;

  const lines: string[] = [
    `Bună ziua, ${payload.accountantName},`,
    '',
    `Aveți termene fiscale scadente pe ${dateLabel} (${leadDaysLabel(payload.leadDays)}): ${payload.totalObligations} obligații pentru ${payload.totalCompanies} firme din portofoliu.`,
    '',
  ];

  for (const group of payload.groups) {
    lines.push(
      `• ${group.formCode} — ${group.title} (${group.companies.length} ${group.companies.length === 1 ? 'firmă' : 'firme'})`,
    );
    const shown = group.companies.slice(0, DIGEST_COMPANIES_PER_GROUP);
    for (const company of shown) {
      lines.push(`   - ${company.name} (CUI ${company.cui})`);
    }
    const remaining = group.companies.length - shown.length;
    if (remaining > 0) {
      lines.push(
        `   ... și încă ${remaining} ${remaining === 1 ? 'firmă' : 'firme'} în portal`,
      );
    }
    lines.push('');
  }

  lines.push(
    `Deschide calendarul fiscal complet: ${payload.portalUrl}`,
    '',
    'Puteți gestiona preferințele de notificare și confirmările din pagina Profil din SPVDirect.',
  );

  return { subject, message: lines.join('\n') };
}

export function buildClientReminderEmail(payload: ClientReminderPayload): {
  subject: string;
  text: string;
  html: string;
} {
  const dateLabel = formatRoDate(payload.dueDate);
  const subject = `Termene fiscale scadente pe ${dateLabel} — ${payload.companyName}`;

  const textLines = [
    `Bună ziua,`,
    '',
    `Vă reamintim că pentru ${payload.companyName} (CUI ${payload.companyCui}) sunt scadente pe ${dateLabel} (${leadDaysLabel(payload.leadDays)}) următoarele obligații fiscale:`,
    '',
    ...payload.obligations.map(
      (o) => `• ${o.formCode}: ${o.title} (${o.legalBasis})`,
    ),
    '',
    `Pentru detalii sau transmiterea documentelor necesare, răspundeți la acest mesaj către contabilul dumneavoastră (${payload.accountantName} — ${payload.accountantEmail}).`,
  ];

  const itemsHtml = payload.obligations
    .map(
      (o) =>
        `<li><strong>${escapeHtml(o.formCode)}</strong>: ${escapeHtml(o.title)} <span style="color:#566160">(${escapeHtml(o.legalBasis)})</span></li>`,
    )
    .join('');

  const html = [
    '<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;line-height:1.5;color:#141d1c;max-width:600px">',
    `<h2 style="margin:0 0 12px">Termene fiscale pe ${escapeHtml(dateLabel)}</h2>`,
    `<p>Vă reamintim că pentru <strong>${escapeHtml(payload.companyName)}</strong> (CUI ${escapeHtml(payload.companyCui)}) sunt scadente pe <strong>${escapeHtml(dateLabel)}</strong> (${escapeHtml(leadDaysLabel(payload.leadDays))}) următoarele obligații fiscale:</p>`,
    `<ul>${itemsHtml}</ul>`,
    `<p style="color:#566160;font-size:14px">Mesaj trimis din SPVDirect din partea contabilului dumneavoastră, ${escapeHtml(payload.accountantName)} (${escapeHtml(payload.accountantEmail)}).</p>`,
    '</div>',
  ].join('\n');

  return { subject, text: textLines.join('\n'), html };
}
