import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GithubCollaborateInvite } from '../components/GithubCollaborateInvite';

describe('GithubCollaborateInvite', () => {
  it('renders default repository info, icon, and link', () => {
    const { container } = render(<GithubCollaborateInvite />);

    expect(screen.getByText(/Contribuie la SPVDirect pe/i)).toBeInTheDocument();

    const link = screen.getByRole('link', { name: 'GitHub' });
    expect(link).toHaveAttribute('href', 'https://github.com/kondrei/SPVDirect');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');

    const svg = container.querySelector('svg');
    expect(svg).toBeInTheDocument();
    expect(svg).toHaveAttribute('aria-hidden', 'true');
  });

  it('uses custom repoOwner, repoName, and className props', () => {
    const { container } = render(
      <GithubCollaborateInvite
        repoOwner="octocat"
        repoName="Hello-World"
        className="custom-invite-class"
      />,
    );

    expect(screen.getByText(/Contribuie la Hello-World pe/i)).toBeInTheDocument();

    const link = screen.getByRole('link', { name: 'GitHub' });
    expect(link).toHaveAttribute('href', 'https://github.com/octocat/Hello-World');

    const wrapper = container.firstElementChild;
    expect(wrapper).toHaveClass('custom-invite-class');
  });
});