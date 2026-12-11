import { DIGEST_COMPANIES_PER_GROUP } from '../dto/fiscal-calendar.constants.js';
import { FiscalObligationCode } from '../dto/fiscal-calendar.enums.js';
import {
  buildAccountantDigestMessage,
  buildClientReminderEmail,
} from './notification-messages.js';

describe('notification-messages', () => {
  it('groups portfolio obligations into one SNS digest and truncates long company lists cleanly', () => {
    const companies = Array.from(
      { length: DIGEST_COMPANIES_PER_GROUP + 5 },
      (_, idx) => ({
        companyId: idx + 1,
        name: `FIRMA ${idx + 1} SRL`,
        cui: String(100000 + idx),
      }),
    );

    const { subject, message } = buildAccountantDigestMessage({
      accountantId: 9,
      accountantName: 'Elena Popescu',
      dueDate: '2026-03-25',
      leadDays: 3,
      portalUrl: 'https://spvdirect.ro/accountants/9/calendar',
      groups: [
        {
          obligationCode: FiscalObligationCode.D300Monthly,
          formCode: 'Formularul 300',
          title: 'Decont de TVA (lunar)',
          companies,
        },
      ],
      totalCompanies: companies.length,
      totalObligations: companies.length,
    });

    expect(subject).toBe('SPVDirect: Termene fiscale scadente pe 25.03.2026');
    expect(message).toContain('Elena Popescu');
    expect(message).toContain('peste 3 zile');
    expect(message).toContain(`(${companies.length} firme)`);
    expect(message).toContain('FIRMA 1 SRL (CUI 100000)');
    expect(message).not.toContain(`FIRMA ${DIGEST_COMPANIES_PER_GROUP + 1} SRL`);
    expect(message).toContain('... și încă 5 firme în portal');
    expect(message).toContain('https://spvdirect.ro/accountants/9/calendar');
  });

  it('escapes HTML and includes strictly the selected client company deadlines', () => {
    const { subject, text, html } = buildClientReminderEmail({
      accountantName: 'Contabil <Test>',
      accountantEmail: 'office@contabil.ro',
      companyId: 12,
      companyName: 'CLIENT & CO <SRL>',
      companyCui: '456789',
      companyEmail: 'client@example.ro',
      dueDate: '2026-03-25',
      leadDays: 1,
      obligations: [
        {
          obligationCode: FiscalObligationCode.D112Monthly,
          formCode: 'Formularul 112',
          title: 'Declarație salarii <test>',
          legalBasis: 'Art. 147 Cod fiscal',
        },
      ],
    });

    expect(subject).toContain('25.03.2026');
    expect(text).toContain('mâine');
    expect(text).toContain('Formularul 112');
    expect(html).toContain('CLIENT &amp; CO &lt;SRL&gt;');
    expect(html).toContain('Contabil &lt;Test&gt;');
    expect(html).toContain('Declarație salarii &lt;test&gt;');
    expect(html).not.toContain('<SRL>');
  });
});
