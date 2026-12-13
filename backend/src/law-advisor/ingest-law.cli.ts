import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { CommonModule } from '../common/common.module.js';
import { Env, envValidationSchema } from '../config/env.validation.js';
import { buildTypeOrmOptions } from '../config/typeorm.config.js';
import { RepositoriesModule } from '../database/repositories.module.js';
import { parseIngestCliArgs } from './helpers/ingest-cli-args.js';
import { LawAdvisorModule } from './law-advisor.module.js';
import { LawIngestionService } from './services/law-ingestion.service.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: envValidationSchema,
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        buildTypeOrmOptions({
          DATABASE_URL: config.get('DATABASE_URL', { infer: true }),
          DATABASE_SSL: config.get('DATABASE_SSL', { infer: true }),
          DB_SLOW_QUERY_MS: config.get('DB_SLOW_QUERY_MS', { infer: true }),
        }),
    }),
    RepositoriesModule,
    CqrsModule.forRoot(),
    CommonModule,
    AuthModule,
    LawAdvisorModule,
  ],
})
class LawIngestionCliModule {}

async function runCli(): Promise<void> {
  const app = await NestFactory.createApplicationContext(
    LawIngestionCliModule,
    {
      logger: ['log', 'warn', 'error'],
    },
  );

  try {
    const configService = app.get<ConfigService<Env, true>>(ConfigService);
    const defaultUrl = configService.get('ANAF_COD_FISCAL_URL', {
      infer: true,
    });
    const options = parseIngestCliArgs(process.argv.slice(2), defaultUrl);
    const lawIngestionService = app.get(LawIngestionService);
    const result = await lawIngestionService.ingest(options);
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await app.close();
  }
}

runCli().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
