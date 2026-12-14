import {
  ReadableStream,
  type ReadableStreamDefaultController,
} from 'node:stream/web';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LlmProvider } from '../api/enums';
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
) {
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const path = input.replace(/^\/api/, '');
    const key = `${init?.method ?? 'GET'} ${path}`;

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

  return { fetchMock, router };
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
    expect(dialog).toHaveTextContent(
      'Răspunsurile au caracter informativ și nu înlocuiesc consultanța juridică sau fiscală oficială.',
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
});
