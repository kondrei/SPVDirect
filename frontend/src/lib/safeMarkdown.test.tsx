import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SafeMarkdown } from './safeMarkdown';

describe('SafeMarkdown', () => {
  it('renders paragraphs, bold text, inline code, bullet lists, and ordered lists', () => {
    const markdown = [
      '### Regimul fiscal',
      '',
      '**Răspuns direct** – Factura se emite până la `15` a lunii următoare.',
      'A doua linie din același paragraf.',
      '',
      '- Condiția **unu**',
      '- Condiția doi',
      '',
      '1. Primul pas',
      '2. Al doilea pas',
    ].join('\n');

    const { container } = render(<SafeMarkdown content={markdown} />);

    expect(screen.getByText('Regimul fiscal').tagName).toBe('STRONG');
    expect(screen.getByText('Răspuns direct').tagName).toBe('STRONG');
    expect(screen.getByText('15').tagName).toBe('CODE');
    expect(container.querySelectorAll('ul li')).toHaveLength(2);
    expect(container.querySelectorAll('ol li')).toHaveLength(2);
    expect(container.querySelectorAll('br')).toHaveLength(1);
  });

  it('escapes raw HTML tags as text and never injects executable elements', () => {
    const malicious =
      'Text <script>window.__xss = true</script> și <img src=x onerror=alert(1)>';
    const { container } = render(<SafeMarkdown content={malicious} />);

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<script>window.__xss = true</script>');
  });
});
