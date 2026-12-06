import {
  Controller,
  Get,
  Logger,
  Param,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { randomBytes } from 'node:crypto';
import { AccountantParamGuard } from '../../auth/guards/accountant-param.guard.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { cookieOptions } from '../../auth/session.js';
import { isProduction } from '../../common/environment.js';
import { PUBLIC_LINK_THROTTLE } from '../../common/constants.js';
import { escapeHtml, renderPage, sendHtmlPage } from '../../common/html.js';
import { ParseIdPipe } from '../../common/parse-id.pipe.js';
import { ParseLinkTokenPipe } from '../../common/parse-token.pipe.js';
import { AuthorizationLinksService } from '../authorization-links/authorization-links.service.js';
import { AnafAuthorizationService } from '../services/anaf-authorization.service.js';
import {
  OAUTH_STATE_AUDIENCE,
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_TTL_SECONDS,
  OAuthStatePayload,
} from '../oauth-state.js';
import {
  AnafConnectionSource,
  LinkFailure,
  AuthorizationOutcomeKind,
  ConnectCallbackStatus,
} from '../dto/anaf.enums.js';

const LINK_ERRORS: Record<LinkFailure, string> = {
  [LinkFailure.NotFound]: 'Linkul de autorizare nu este valid.',
  [LinkFailure.Used]: 'Acest link de autorizare a fost deja folosit.',
  [LinkFailure.Expired]:
    'Linkul de autorizare a expirat. Cereți contabilului un link nou.',
};

@Controller()
export class AnafOAuthController {
  private readonly logger = new Logger(AnafOAuthController.name);
  private readonly production: boolean;

  constructor(
    private readonly anafAuthorizationService: AnafAuthorizationService,
    private readonly authorizationLinksService: AuthorizationLinksService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {
    this.production = isProduction(configService);
  }

  @Get('accountants/:accountantId/anaf/connect')
  @UseGuards(JwtAuthGuard, AccountantParamGuard)
  async connect(
    @Param('accountantId', ParseIdPipe) accountantId: number,
    @Res() res: Response,
  ) {
    await this.redirectToAnaf(res, {
      mode: AnafConnectionSource.Self,
      accountantId,
    });
  }

  @Get('anaf/authorize/:token')
  @Throttle(PUBLIC_LINK_THROTTLE)
  async linkLanding(
    @Param('token', ParseLinkTokenPipe) token: string,
    @Res() res: Response,
  ) {
    const lookup = await this.authorizationLinksService.findByToken(token);
    if (!lookup.ok) {
      return sendHtmlPage(res, 400, 'Link invalid', LINK_ERRORS[lookup.reason]);
    }
    const { company } = lookup;
    return res.type('html').send(
      renderPage(
        'Autorizare ANAF',
        `<h1>Autorizare acces ANAF</h1>
<p>Contabilul dvs. solicită acces la serviciile ANAF (e-Factura, e-Transport) pentru firma
<strong>${escapeHtml(company.name)}</strong> (CUI ${escapeHtml(company.cui)}), prin aplicația SPVDirect.</p>
<ul>
  <li>Aveți nevoie de certificatul digital calificat (token USB sau certificat în cloud) înregistrat în SPV.</li>
  <li>Veți fi redirecționat către <strong>logincert.anaf.ro</strong>, unde alegeți certificatul și introduceți PIN-ul.</li>
  <li>SPVDirect nu primește certificatul sau PIN-ul, doar un token de acces emis de ANAF, valabil 90 de zile.</li>
</ul>
<a class="btn" href="${escapeHtml(this.configService.getOrThrow<string>('API_URL'))}/anaf/authorize/${encodeURIComponent(token)}/start">Autorizează cu certificatul</a>
<p class="muted">Linkul expiră la ${lookup.link.expiresAt.toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest' })}.</p>`,
      ),
    );
  }

  @Get('anaf/authorize/:token/start')
  @Throttle(PUBLIC_LINK_THROTTLE)
  async linkStart(
    @Param('token', ParseLinkTokenPipe) token: string,
    @Res() res: Response,
  ) {
    const lookup = await this.authorizationLinksService.findByToken(token);
    if (!lookup.ok) {
      return sendHtmlPage(res, 400, 'Link invalid', LINK_ERRORS[lookup.reason]);
    }
    await this.redirectToAnaf(res, {
      mode: AnafConnectionSource.Link,
      linkId: lookup.link.id,
    });
  }

  @Get('anaf/callback')
  @Throttle(PUBLIC_LINK_THROTTLE)
  async callback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const payload = await this.readState(req);
    res.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });
    if (!payload) {
      return sendHtmlPage(
        res,
        400,
        'Sesiune expirată',
        'Sesiunea de autorizare a expirat sau lipsește. Porniți din nou autorizarea.',
      );
    }
    if (!state || state !== payload.state) {
      return this.fail(res, payload, 'Parametrul state nu corespunde.');
    }
    if (error || !code) {
      return this.fail(
        res,
        payload,
        `ANAF a refuzat autorizarea (${error ?? 'fără cod'}).`,
      );
    }

    try {
      const outcome = await this.anafAuthorizationService.complete(
        payload,
        code,
      );
      switch (outcome.kind) {
        case AuthorizationOutcomeKind.Self:
          return res.redirect(
            this.connectionsPage(
              outcome.accountantId,
              `status=${ConnectCallbackStatus.Ok}`,
            ),
          );
        case AuthorizationOutcomeKind.LinkInvalid:
          return sendHtmlPage(
            res,
            outcome.reason === LinkFailure.Used ? 409 : 400,
            'Link invalid',
            LINK_ERRORS[outcome.reason],
          );
        case AuthorizationOutcomeKind.Link:
          return sendHtmlPage(
            res,
            200,
            'Autorizare reușită',
            `Autorizarea pentru ${escapeHtml(outcome.companyName)} a reușit. Puteți închide această pagină.`,
          );
      }
    } catch (err) {
      this.logger.error(`ANAF callback failed: ${String(err)}`);
      return this.fail(res, payload, 'Nu s-a putut obține tokenul de la ANAF.');
    }
  }

  private async redirectToAnaf(
    res: Response,
    flow:
      | { mode: AnafConnectionSource.Self; accountantId: number }
      | { mode: AnafConnectionSource.Link; linkId: number },
  ) {
    const state = randomBytes(24).toString('base64url');
    const payload: OAuthStatePayload = { ...flow, state };
    const signed = await this.jwtService.signAsync(payload, {
      expiresIn: OAUTH_STATE_TTL_SECONDS,
      audience: OAUTH_STATE_AUDIENCE,
    });
    res.cookie(
      OAUTH_STATE_COOKIE,
      signed,
      cookieOptions(OAUTH_STATE_TTL_SECONDS, this.production),
    );
    res.redirect(this.anafAuthorizationService.authorizeUrl(state));
  }

  private async readState(req: Request): Promise<OAuthStatePayload | null> {
    const raw = (req.cookies as Record<string, string> | undefined)?.[
      OAUTH_STATE_COOKIE
    ];
    if (!raw) return null;
    try {
      const payload = await this.jwtService.verifyAsync<OAuthStatePayload>(
        raw,
        {
          audience: OAUTH_STATE_AUDIENCE,
        },
      );
      const id =
        payload.mode === AnafConnectionSource.Self
          ? payload.accountantId
          : payload.linkId;
      if (!Number.isSafeInteger(id)) return null;
      return payload;
    } catch {
      return null;
    }
  }

  private fail(res: Response, payload: OAuthStatePayload, message: string) {
    if (payload.mode === AnafConnectionSource.Self) {
      return res.redirect(
        this.connectionsPage(
          payload.accountantId,
          `status=${ConnectCallbackStatus.Error}&message=${encodeURIComponent(message)}`,
        ),
      );
    }
    return sendHtmlPage(res, 400, 'Autorizare eșuată', escapeHtml(message));
  }

  private connectionsPage(accountantId: number, query: string): string {
    const base = this.configService.getOrThrow<string>('FRONTEND_URL');
    return `${base}/accountants/${encodeURIComponent(accountantId)}/connections?${query}`;
  }
}
