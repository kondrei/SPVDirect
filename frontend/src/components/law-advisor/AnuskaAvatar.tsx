import { cx } from '../ui/cx';

export interface AnuskaAvatarProps {
  size?: 'sm' | 'md';
  className?: string;
}

export function AnuskaAvatar({
  size = 'md',
  className,
}: Readonly<AnuskaAvatarProps>) {
  return (
    <span
      className={cx(
        'anuska-avatar',
        size === 'sm' ? 'anuska-avatar-sm' : 'anuska-avatar-md',
        className,
      )}
      aria-hidden="true"
    >
      <svg viewBox="0 0 64 64" fill="none" className="anuska-avatar-svg">
        <circle
          cx="32"
          cy="32"
          r="30"
          fill="var(--brand-soft)"
          stroke="var(--brand)"
          strokeWidth="2.5"
        />
        <path
          d="M16 55c2.2-8.5 8.5-13 16-13s13.8 4.5 16 13"
          fill="var(--brand)"
        />
        <path d="M27.5 42l4.5 5.5 4.5-5.5" fill="var(--surface-raised)" />
        <circle
          cx="32"
          cy="26"
          r="10.5"
          fill="var(--surface-raised)"
          stroke="var(--brand)"
          strokeWidth="2"
        />
        <path
          d="M21.5 25c0-7.2 4.6-12.5 10.5-12.5S42.5 17.8 42.5 25c-2.4-2.8-6-4.2-10.5-4.2S23.9 22.2 21.5 25z"
          fill="var(--brand-strong)"
        />
        <rect
          x="24.2"
          y="24"
          width="6.3"
          height="4.4"
          rx="1.4"
          stroke="var(--brand)"
          strokeWidth="1.7"
        />
        <rect
          x="33.5"
          y="24"
          width="6.3"
          height="4.4"
          rx="1.4"
          stroke="var(--brand)"
          strokeWidth="1.7"
        />
        <path d="M30.5 26h3" stroke="var(--brand)" strokeWidth="1.7" />
        <path
          d="M29.2 32c1.7 1.3 3.9 1.3 5.6 0"
          stroke="var(--brand)"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}
