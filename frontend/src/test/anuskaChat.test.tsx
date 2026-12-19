import {
  ReadableStream,
  type ReadableStreamDefaultController,
} from 'node:stream/web';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LawAdvisorMessageRole, LlmProvider } from '../api/enums';
import type {
  LawAdvisorMessageView,
  LawAdvisorSessionSummary,
} from '../api/types';
import { routes } from '../router';
import { ME } from './render';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function encodeSse(blocks: readonly string[]) {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const block of blocks) {
        controller.enqueue(encoder.encode(block));
      }
      controller.close();
    },
  });
}

function createStreamResponse(stream: ReadableStream<Uint8Array>): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers({
      'content-type': 'text/event-stream; charset=utf-8',
    }),
    body: stream,
  } as unknown as Response;
}

function setupAuthenticatedApp(
  streamResponder: (init?: RequestInit) => Promise<Response> | Response,
  initialSessions: LawAdvisorSessionSummary[] = [],
  initialMessagesBySession: Record<number, LawAdvisorMessageView[]> = {},
) {
  let sessions = [...initialSessions];
  const messagesBySession: Record<number, LawAdvisorMessageView[]> = {
    ...initialMessagesBySession,
  };

  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const path = input.replace(/^\/api/, '');
    const method = init?.method ?? 'GET';
    const key = `${method} ${path}`;

    if (key === 'GET /auth/me') {
      return new Response(JSON.stringify(ME), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (
      key === 'GET /accountants/1/companies' ||
      key === 'GET /accountants/1/anaf/connections'
    ) {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (key === 'GET /accountants/1/law-advisor/sessions') {
      return new Response(JSON.stringify(sessions), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    const messagesMatch = /^\/accountants\/1\/law-advisor\/sessions\/(\d+)\/messages$/.exec(
      path,
    );
    if (method === 'GET' && messagesMatch) {
      const sid = Number(messagesMatch[1]);
      const msgs = messagesBySession[sid];
      if (!msgs) {
        return new Response(
          JSON.stringify({ message: 'Conversația nu a fost găsită.' }),
          { status: 404, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify(msgs), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    const sessionItemMatch = /^\/accountants\/1\/law-advisor\/sessions\/(\d+)$/.exec(
      path,
    );
    if (method === 'PATCH' && sessionItemMatch) {
      const sid = Number(sessionItemMatch[1]);
      const body = JSON.parse(String(init?.body ?? '{}')) as { title: string };
      sessions = sessions.map((s) =>
        s.id === sid ? { ...s, title: body.title } : s,
      );
      const updated = sessions.find((s) => s.id === sid);
      return new Response(JSON.stringify(updated), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (method === 'DELETE' && sessionItemMatch) {
      const sid = Number(sessionItemMatch[1]);
      sessions = sessions.filter((s) => s.id !== sid);
      delete messagesBySession[sid];
      return new Response(null, { status: 204 });
    }
    if (key === 'POST /accountants/1/law-advisor/ask/stream') {
      return streamResponder(init);
    }

    return new Response(JSON.stringify({ message: 'Not Found' }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    });
  });

  vi.stubGlobal('fetch', fetchMock);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter(routes, {
    initialEntries: ['/accountants/1/companies'],
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  return {
    fetchMock,
    router,
    setServerSession(
      session: LawAdvisorSessionSummary,
      msgs: LawAdvisorMessageView[],
    ) {
      sessions = [session, ...sessions.filter((s) => s.id !== session.id)];
      messagesBySession[session.id] = msgs;
    },
  };
}

describe('Anuska legal advisor chat widget', () => {
  it('opens the right drawer from the floating button, enforces the 200-char limit, streams answers via Enter, renders citations and token usage, and copies the answer', async () => {
    const donePayload = {
      answer:
        '**Răspuns direct** – Termenul este data de 15.\n\n- Art. 319 alin. (16)\n- Emitere obligatorie',
      citations: [
        {
          article: 'Art. 319',
          paragraph: 'alin. (16)',
          heading: 'TITLUL VII · Facturarea',
          isMethodologicalNorm: false,
          isTransitional: false,
          excerpt: 'ART. 319 (16) Factura se emite până la data de 15.',
          sourceUrl:
            'https://static.anaf.ro/static/10/Anaf/legislatie/Cod_fiscal_norme_2023.htm',
          documentTitle: 'Codul Fiscal',
        },
      ],
      webSources: [],
      warnings: [],
      corpus: {
        lawEdition: 'LEGEA nr. 204/2026',
        normsEdition: null,
        asOfYear: 2026,
        fetchedAt: '2026-12-11T10:00:00.000Z',
      },
      disclaimer: 'Răspuns orientativ.',
      provider: LlmProvider.Gemini,
      model: 'gemini-3.8-flash',
      usage: { inputTokens: 1200, outputTokens: 90 },
    };

    const { fetchMock } = setupAuthenticatedApp((init) => {
      expect(init?.credentials).toBe('include');
      return createStreamResponse(
        encodeSse([
          'event: chunk\ndata: {"text":"**Răspuns direct** – Termenul "}\n\n',
          'event: chunk\ndata: {"text":"este data de 15.\\n\\n- Art. 319 alin. (16)\\n- Emitere obligatorie"}\n\n',
          `event: done\ndata: ${JSON.stringify(donePayload)}\n\n`,
        ]),
      );
    });

    const user = userEvent.setup();
    const launcher = await screen.findByRole('button', {
      name: /Deschide chatul cu Anuska/i,
    });
    expect(launcher).toHaveTextContent('Anuska');

    await user.click(launcher);

    const dialog = screen.getByRole('complementary', { name: 'Anuska' });
    const disclaimer = screen.getByText(
      'Răspunsurile au caracter informativ și nu înlocuiesc consultanța juridică sau fiscală oficială.',
    );
    expect(dialog.querySelector('.anuska-messages')).toContainElement(
      disclaimer,
    );
    expect(screen.getByLabelText('Număr de caractere')).toHaveTextContent(
      '0 / 200',
    );

    const input = screen.getByLabelText('Întrebare pentru Anuska');

    // Enforce minimum 5 characters
    await user.type(input, 'TVA{Enter}');
    expect(
      screen.getByText('Întrebarea trebuie să aibă cel puțin 5 caractere.'),
    ).toBeInTheDocument();

    // Enforce 200-character clamp
    await user.clear(input);
    await user.paste('a'.repeat(240));
    expect(input).toHaveValue('a'.repeat(200));
    expect(screen.getByLabelText('Număr de caractere')).toHaveTextContent(
      '200 / 200',
    );

    // Send question on Enter
    await user.clear(input);
    await user.type(input, 'Care este termenul de facturare art. 319?{Enter}');

    const userArticle = await screen.findByRole('article', {
      name: 'Întrebarea dvs.',
    });
    expect(userArticle).toHaveTextContent(
      'Care este termenul de facturare art. 319?',
    );
    expect(userArticle.querySelector('time')).not.toBeNull();

    const advisorArticle = await screen.findByRole('article', {
      name: 'Răspuns Anuska',
    });
    await waitFor(() =>
      expect(advisorArticle).toHaveTextContent('Emitere obligatorie'),
    );
    expect(within(advisorArticle).getByText('Răspuns direct').tagName).toBe(
      'STRONG',
    );
    expect(
      within(advisorArticle).getByRole('link', {
        name: 'Codul Fiscal — Art. 319 alin. (16)',
      }),
    ).toHaveAttribute(
      'href',
      'https://static.anaf.ro/static/10/Anaf/legislatie/Cod_fiscal_norme_2023.htm',
    );
    expect(advisorArticle).toHaveTextContent(
      /Tokeni:\s*1\.290 total \(1\.200 intrare · 90 ieșire\)/,
    );

    const copyBtn = within(advisorArticle).getByRole('button', {
      name: 'Copiază',
    });
    await user.click(copyBtn);
    expect(await navigator.clipboard.readText()).toBe(donePayload.answer);
    expect(
      within(advisorArticle).getByRole('button', { name: 'Copiat' }),
    ).toBeInTheDocument();

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/accountants/1/law-advisor/ask/stream',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
      }),
    );

    // Close drawer via close button
    await user.click(
      screen.getByRole('button', { name: 'Închide panoul Anuska' }),
    );
    expect(screen.queryByRole('dialog', { name: 'Anuska' })).toBeNull();
  });

  it('cancels an in-flight stream via the Stop button and disables input while streaming', async () => {
    let streamController: ReadableStreamDefaultController<Uint8Array> | null =
      null;
    let capturedSignal: AbortSignal | null | undefined;

    setupAuthenticatedApp((init) => {
      capturedSignal = init?.signal;
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          streamController = controller;
          controller.enqueue(
            encoder.encode(
              'event: chunk\ndata: {"text":"Fragment parțial…"}\n\n',
            ),
          );
          init?.signal?.addEventListener('abort', () => {
            try {
              controller.error(new DOMException('Aborted', 'AbortError'));
            } catch {
              // already closed
            }
          });
        },
      });
      return createStreamResponse(stream);
    });

    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: /Deschide chatul cu Anuska/i }),
    );

    const input = screen.getByLabelText('Întrebare pentru Anuska');
    await user.type(input, 'Care sunt cotele de TVA?{Enter}');

    await waitFor(() =>
      expect(screen.getByText('Fragment parțial…')).toBeInTheDocument(),
    );
    expect(input).toBeDisabled();
    expect(streamController).not.toBeNull();

    const stopButton = screen.getByRole('button', { name: 'Oprește' });
    await user.click(stopButton);

    await waitFor(() => expect(capturedSignal?.aborted).toBe(true));
    await waitFor(() => expect(input).not.toBeDisabled());
    expect(screen.getByText('Răspuns oprit la cerere.')).toBeInTheDocument();
    expect(
      screen.queryByText('Răspunsul nu a putut fi generat'),
    ).not.toBeInTheDocument();
  });

  it('displays clear Romanian error messages for rate limiting (429) and server errors (503)', async () => {
    let statusToReturn = 429;
    setupAuthenticatedApp(() =>
      new Response(
        JSON.stringify({
          statusCode: statusToReturn,
          message:
            statusToReturn === 503
              ? 'Asistentul legislativ nu este configurat pe server.'
              : 'ThrottlerException',
        }),
        {
          status: statusToReturn,
          headers: { 'content-type': 'application/json' },
        },
      ),
    );

    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: /Deschide chatul cu Anuska/i }),
    );

    const input = screen.getByLabelText('Întrebare pentru Anuska');
    await user.type(input, 'Care sunt cotele de TVA?{Enter}');

    expect(
      await screen.findByText(
        'Ați trimis prea multe întrebări într-un timp scurt. Așteptați un minut și reîncercați.',
      ),
    ).toBeInTheDocument();

    statusToReturn = 503;
    await user.type(input, 'Care este plafonul micro?{Enter}');
    expect(
      await screen.findByText(
        'Asistentul legislativ nu este configurat pe server.',
      ),
    ).toBeInTheDocument();
  });

  it('shows the Romanian topic-change guidance notice, loads previous conversations with citations and token counts, sends sessionId on follow-ups, starts a new conversation, and renames or deletes sessions', async () => {
    const savedSession: LawAdvisorSessionSummary = {
      id: 11,
      title: 'Plafon microîntreprinderi art. 52',
      createdAt: '2026-12-15T08:00:00.000Z',
      updatedAt: '2026-12-15T08:05:00.000Z',
    };
    const savedMessages: LawAdvisorMessageView[] = [
      {
        id: 501,
        sessionId: 11,
        role: LawAdvisorMessageRole.User,
        content: 'Care este plafonul microîntreprinderilor?',
        citations: [],
        webSources: [],
        warnings: [],
        usage: null,
        createdAt: '2026-12-15T08:00:00.000Z',
      },
      {
        id: 502,
        sessionId: 11,
        role: LawAdvisorMessageRole.Advisor,
        content: '**Răspuns direct** – Plafonul este 100.000 euro.',
        citations: [
          {
            article: 'Art. 52',
            paragraph: 'alin. (1)',
            heading: 'TITLUL III',
            isMethodologicalNorm: false,
            isTransitional: false,
            excerpt: 'Plafonul este 100.000 euro.',
            sourceUrl:
              'https://static.anaf.ro/static/10/Anaf/legislatie/Cod_fiscal_norme_2023.htm',
            documentTitle: 'Codul Fiscal',
          },
        ],
        webSources: [],
        warnings: [],
        usage: { inputTokens: 910, outputTokens: 64 },
        createdAt: '2026-12-15T08:00:03.000Z',
      },
    ];

    const streamPayloads: { question: string; sessionId?: number }[] = [];
    let harnessRef: ReturnType<typeof setupAuthenticatedApp> | null = null;

    const harness = setupAuthenticatedApp(
      (init) => {
        const parsed = JSON.parse(String(init?.body ?? '{}')) as {
          question: string;
          sessionId?: number;
        };
        streamPayloads.push(parsed);
        const resolvedId = parsed.sessionId ?? 22;

        if (parsed.sessionId) {
          harnessRef?.setServerSession(savedSession, [
            ...savedMessages,
            {
              id: 503,
              sessionId: 11,
              role: LawAdvisorMessageRole.User,
              content: parsed.question,
              citations: [],
              webSources: [],
              warnings: [],
              usage: null,
              createdAt: '2026-12-15T08:10:00.000Z',
            },
            {
              id: 504,
              sessionId: 11,
              role: LawAdvisorMessageRole.Advisor,
              content: 'Pentru consultanță limita este 20%.',
              citations: [],
              webSources: [],
              warnings: [],
              usage: { inputTokens: 1150, outputTokens: 48 },
              createdAt: '2026-12-15T08:10:02.000Z',
            },
          ]);
        } else {
          harnessRef?.setServerSession(
            {
              id: 22,
              title: parsed.question,
              createdAt: '2026-12-15T09:00:00.000Z',
              updatedAt: '2026-12-15T09:00:01.000Z',
            },
            [
              {
                id: 601,
                sessionId: 22,
                role: LawAdvisorMessageRole.User,
                content: parsed.question,
                citations: [],
                webSources: [],
                warnings: [],
                usage: null,
                createdAt: '2026-12-15T09:00:00.000Z',
              },
              {
                id: 602,
                sessionId: 22,
                role: LawAdvisorMessageRole.Advisor,
                content: 'Cota standard este 19%.',
                citations: [],
                webSources: [],
                warnings: [],
                usage: { inputTokens: 420, outputTokens: 30 },
                createdAt: '2026-12-15T09:00:01.000Z',
              },
            ],
          );
        }

        const answerText = parsed.sessionId
          ? 'Pentru consultanță limita este 20%.'
          : 'Cota standard este 19%.';
        return createStreamResponse(
          encodeSse([
            `event: chunk\ndata: ${JSON.stringify({ text: answerText })}\n\n`,
            `event: done\ndata: ${JSON.stringify({
              answer: answerText,
              citations: [],
              webSources: [],
              warnings: [],
              corpus: {
                lawEdition: 'LEGEA nr. 204/2026',
                normsEdition: null,
                asOfYear: 2026,
                fetchedAt: '2026-12-11T10:00:00.000Z',
              },
              disclaimer: 'Orientativ.',
              provider: LlmProvider.Gemini,
              model: 'gemini-3.8-flash',
              usage: parsed.sessionId
                ? { inputTokens: 1150, outputTokens: 48 }
                : { inputTokens: 420, outputTokens: 30 },
              sessionId: resolvedId,
            })}\n\n`,
          ]),
        );
      },
      [savedSession],
      { 11: savedMessages },
    );
    harnessRef = harness;

    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: /Deschide chatul cu Anuska/i }),
    );

    // Romanian topic-change guidance notice is displayed inside the chat window
    expect(
      screen.getByText(
        /Sfat: Deschide o conversație nouă de fiecare dată când schimbi subiectul/i,
      ),
    ).toBeInTheDocument();

    // Select previous conversation from switcher
    const switcher = await screen.findByLabelText('Conversație');
    await waitFor(() =>
      expect(
        within(switcher).getByRole('option', {
          name: 'Plafon microîntreprinderi art. 52',
        }),
      ).toBeInTheDocument(),
    );
    await user.selectOptions(switcher, '11');

    // Full message history, citations, and token counts load
    expect(
      await screen.findByText('Care este plafonul microîntreprinderilor?'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Plafonul este 100\.000 euro/)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Codul Fiscal — Art. 52 alin. (1)' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Tokeni:\s*974 total \(910 intrare · 64 ieșire\)/),
    ).toBeInTheDocument();

    // Follow-up in loaded session sends sessionId: 11
    const input = screen.getByLabelText('Întrebare pentru Anuska');
    await user.type(input, 'Dar pentru consultanță?{Enter}');
    expect(
      await screen.findByText('Pentru consultanță limita este 20%.'),
    ).toBeInTheDocument();
    expect(streamPayloads[0]).toEqual({
      question: 'Dar pentru consultanță?',
      sessionId: 11,
    });

    // Rename active session
    await user.click(
      screen.getByRole('button', { name: 'Redenumește conversația' }),
    );
    const renameInput = screen.getByLabelText('Titlu conversație');
    await user.clear(renameInput);
    await user.type(renameInput, 'Micro și consultanță 2026');
    await user.click(screen.getByRole('button', { name: 'Salvează' }));
    await waitFor(() =>
      expect(
        within(switcher).getByRole('option', {
          name: 'Micro și consultanță 2026',
        }),
      ).toBeInTheDocument(),
    );

    // Start a „Conversație nouă”
    await user.click(
      screen.getByRole('button', { name: 'Conversație nouă' }),
    );
    expect(screen.getByText('Bună! Sunt Anuska.')).toBeInTheDocument();

    // Ask in new conversation -> omits sessionId and auto-selects returned session 22
    await user.type(input, 'Care este cota standard de TVA?{Enter}');
    expect(
      await screen.findByText('Cota standard este 19%.'),
    ).toBeInTheDocument();
    expect(streamPayloads[1]).toEqual({
      question: 'Care este cota standard de TVA?',
    });
    await waitFor(() => expect(switcher).toHaveValue('22'));

    // Delete session 22 -> returns to Conversație nouă
    await user.click(
      screen.getByRole('button', { name: 'Șterge conversația' }),
    );
    await waitFor(() => expect(switcher).toHaveValue(''));
    expect(screen.getByText('Bună! Sunt Anuska.')).toBeInTheDocument();
  });
});
