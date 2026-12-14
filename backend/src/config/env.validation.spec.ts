import { envValidationSchema } from './env.validation.js';

const base = {
  API_URL: 'https://localhost:3000',
  FRONTEND_URL: 'http://localhost:5173',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_SECRET: 'x'.repeat(32),
  TOKEN_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
  ANAF_CLIENT_ID: 'id',
  ANAF_CLIENT_SECRET: 'secret',
  ANAF_REDIRECT_URI: 'https://localhost:3000/anaf/callback',
  RECAPTCHA_SECRET_KEY: 'recaptcha-secret',
  ADMIN_EMAIL: 'admin@example.com',
  MAIL_FROM: 'SPVDirect <no-reply@example.com>',
  SMTP_HOST: 'smtp.example.com',
};

function validate(env: Record<string, unknown>) {
  return envValidationSchema.validate(env);
}

describe('envValidationSchema: public URLs', () => {
  it.each(['API_URL', 'FRONTEND_URL'])(
    'rejects a trailing slash on %s',
    (key) => {
      expect(
        validate({ ...base, [key]: 'https://api.spvdirect.example.ro/' }).error
          ?.message,
      ).toMatch(key);
    },
  );

  it('accepts the two-host production layout', () => {
    expect(
      validate({
        ...base,
        API_URL: 'https://api.spvdirect.example.ro',
        FRONTEND_URL: 'https://spvdirect.example.ro',
        ANAF_REDIRECT_URI: 'https://api.spvdirect.example.ro/anaf/callback',
      }).error,
    ).toBeUndefined();
  });

  it.each([
    'https://spvdirect.example.ro/anaf/callback',
    'https://api.spvdirect.example.ro/api/anaf/callback',
    'https://api.spvdirect.example.ro/anaf/callback/',
  ])('rejects ANAF_REDIRECT_URI %s, which is not API_URL + /anaf/callback', (uri) => {
    expect(
      validate({
        ...base,
        API_URL: 'https://api.spvdirect.example.ro',
        ANAF_REDIRECT_URI: uri,
      }).error?.message,
    ).toMatch('ANAF_REDIRECT_URI');
  });
});

describe('envValidationSchema: logging', () => {
  it('defaults LOG_LEVEL to info', () => {
    expect(validate(base).value.LOG_LEVEL).toBe('info');
  });

  it('defaults DB_SLOW_QUERY_MS to 1000 and rejects a negative value', () => {
    expect(validate(base).value.DB_SLOW_QUERY_MS).toBe(1000);
    expect(validate({ ...base, DB_SLOW_QUERY_MS: -1 }).error?.message).toMatch(
      /DB_SLOW_QUERY_MS/,
    );
  });

  it('rejects an unknown LOG_LEVEL', () => {
    expect(validate({ ...base, LOG_LEVEL: 'loud' }).error?.message).toMatch(
      /LOG_LEVEL/,
    );
  });
});

describe('envValidationSchema: registration and mail', () => {
  it('applies the reCAPTCHA and SMTP defaults', () => {
    const { value, error } = validate(base);
    expect(error).toBeUndefined();
    expect(value).toMatchObject({
      RECAPTCHA_MIN_SCORE: 0.5,
      RECAPTCHA_VERIFY_URL: 'https://www.google.com/recaptcha/api/siteverify',
      SMTP_PORT: 587,
      SMTP_SECURE: false,
    });
  });

  it.each(['ADMIN_EMAIL', 'RECAPTCHA_SECRET_KEY', 'MAIL_FROM', 'SMTP_HOST'])(
    'requires %s',
    (key) => {
      const env: Record<string, unknown> = { ...base };
      delete env[key];
      expect(validate(env).error?.message).toMatch(key);
    },
  );

  it('rejects an ADMIN_EMAIL that is not an email', () => {
    expect(
      validate({ ...base, ADMIN_EMAIL: 'not-an-email' }).error?.message,
    ).toMatch(/ADMIN_EMAIL/);
  });

  it('keeps RECAPTCHA_MIN_SCORE between 0 and 1', () => {
    expect(validate({ ...base, RECAPTCHA_MIN_SCORE: 1.5 }).error).toBeDefined();
  });

  it('accepts the empty SMTP credentials from .env.example', () => {
    expect(
      validate({ ...base, SMTP_USER: '', SMTP_PASS: '' }).error,
    ).toBeUndefined();
  });
});

describe('envValidationSchema: SPV storage', () => {
  it('defaults to the database and ignores empty Supabase values', () => {
    const { value, error } = validate({
      ...base,
      SUPABASE_URL: '',
      SUPABASE_SERVICE_KEY: '',
    });
    expect(error).toBeUndefined();
    expect(value).toMatchObject({
      SPV_STORAGE: 'database',
      SUPABASE_SPV_BUCKET: 'spv-messages',
    });
  });

  it.each(['SUPABASE_URL', 'SUPABASE_SERVICE_KEY'])(
    'requires %s when SPV_STORAGE is supabase',
    (key) => {
      const env: Record<string, unknown> = {
        ...base,
        SPV_STORAGE: 'supabase',
        SUPABASE_URL: 'https://abc.supabase.co',
        SUPABASE_SERVICE_KEY: 'key',
      };
      delete env[key];
      expect(validate(env).error?.message).toMatch(key);
    },
  );

  it('accepts a full Supabase configuration', () => {
    expect(
      validate({
        ...base,
        SPV_STORAGE: 'supabase',
        SUPABASE_URL: 'https://abc.supabase.co',
        SUPABASE_SERVICE_KEY: 'key',
      }).error,
    ).toBeUndefined();
  });

  it('requires the Supabase keys when only EFACTURA_STORAGE is supabase', () => {
    const error = validate({ ...base, EFACTURA_STORAGE: 'supabase' }).error;
    expect(error?.message).toMatch(
      'SUPABASE_URL" is required when EFACTURA_STORAGE is supabase',
    );
  });

  it('defaults the e-Factura archive to the database with the sync off', () => {
    expect(validate(base).value).toMatchObject({
      EFACTURA_STORAGE: 'database',
      SUPABASE_EFACTURA_BUCKET: 'efactura',
      EFACTURA_ARCHIVE_SYNC: false,
    });
  });

  it('rejects an unknown storage mode and a bad bucket name', () => {
    expect(validate({ ...base, SPV_STORAGE: 's3' }).error).toBeDefined();
    expect(
      validate({ ...base, SUPABASE_SPV_BUCKET: 'Bad Bucket' }).error,
    ).toBeDefined();
  });
});

describe('envValidationSchema: law advisor', () => {
  it('applies Gemini defaults and allows an empty GEMINI_API_KEY', () => {
    const { value, error } = validate({ ...base, GEMINI_API_KEY: '' });
    expect(error).toBeUndefined();
    expect(value).toMatchObject({
      LAW_ADVISOR_LLM_PROVIDER: 'gemini',
      LAW_ADVISOR_EMBEDDING_PROVIDER: 'gemini',
      LAW_ADVISOR_WEB_SEARCH_ENABLED: false,
      GEMINI_MODEL: 'gemini-3.8-flash',
      GEMINI_EMBEDDING_MODEL: 'gemini-embedding-2',
      ANAF_COD_FISCAL_URL:
        'https://static.anaf.ro/static/10/Anaf/legislatie/Cod_fiscal_norme_2023.htm',
    });
    expect(value.GEMINI_API_KEY).toBeUndefined();
  });

  it('rejects unknown LLM or embedding providers and invalid ANAF_COD_FISCAL_URL', () => {
    expect(
      validate({ ...base, LAW_ADVISOR_LLM_PROVIDER: 'unknown' }).error?.message,
    ).toMatch(/LAW_ADVISOR_LLM_PROVIDER/);
    expect(
      validate({ ...base, LAW_ADVISOR_EMBEDDING_PROVIDER: 'unknown' }).error
        ?.message,
    ).toMatch(/LAW_ADVISOR_EMBEDDING_PROVIDER/);
    expect(
      validate({ ...base, ANAF_COD_FISCAL_URL: 'not-a-url' }).error?.message,
    ).toMatch(/ANAF_COD_FISCAL_URL/);
  });
});

describe('envValidationSchema: fiscal calendar and AWS SNS', () => {
  it('defaults notifications and calendar sync to false and allows empty AWS keys', () => {
    const { value, error } = validate({
      ...base,
      AWS_SNS_TOPIC_ARN: '',
      AWS_ACCESS_KEY_ID: '',
      AWS_SECRET_ACCESS_KEY: '',
    });
    expect(error).toBeUndefined();
    expect(value).toMatchObject({
      FISCAL_NOTIFICATIONS_ENABLED: false,
      FISCAL_CALENDAR_SYNC_ENABLED: false,
      AWS_SNS_REGION: 'eu-central-1',
    });
  });

  it('requires AWS_SNS_TOPIC_ARN when FISCAL_NOTIFICATIONS_ENABLED is true', () => {
    const error = validate({
      ...base,
      FISCAL_NOTIFICATIONS_ENABLED: true,
    }).error;
    expect(error?.message).toMatch(/AWS_SNS_TOPIC_ARN/);
  });

  it('accepts a valid SNS topic ARN and paired AWS credentials', () => {
    expect(
      validate({
        ...base,
        FISCAL_NOTIFICATIONS_ENABLED: true,
        AWS_SNS_TOPIC_ARN:
          'arn:aws:sns:eu-central-1:123456789012:spvdirect-fiscal-notifications',
        AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE',
        AWS_SECRET_ACCESS_KEY: 'secret-example',
      }).error,
    ).toBeUndefined();
  });

  it('rejects an invalid SNS ARN or unpaired AWS key', () => {
    expect(
      validate({
        ...base,
        AWS_SNS_TOPIC_ARN: 'not-an-arn',
      }).error,
    ).toBeDefined();
    expect(
      validate({
        ...base,
        AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE',
      }).error,
    ).toBeDefined();
  });
});
