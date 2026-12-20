import { useId } from 'react';

/** Radda mark: a mint voice bubble with a sound wave, on graphite. Original artwork. */
export function Logo({ size = 36 }: { size?: number }) {
  const id = 'rl' + useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1d2522" />
          <stop offset="1" stopColor="#0a0e0c" />
        </linearGradient>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6ff0c0" />
          <stop offset="1" stopColor="#2fd497" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${id}b)`} />
      <path d="M22 13h20a10 10 0 0 1 10 10v12a10 10 0 0 1-10 10H28l-9 7.5V44.4A10 10 0 0 1 12 35V23a10 10 0 0 1 10-10z" fill={`url(#${id}f)`} />
      <g fill="none" stroke="#06120d" strokeWidth="3.6" strokeLinecap="round">
        <path d="M23 26v6" />
        <path d="M29 21.5v15" />
        <path d="M35 24.5v9" />
        <path d="M41 27.5v3" />
      </g>
    </svg>
  );
}
