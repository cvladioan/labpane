import type { DeviceKind } from '../types';

// Simple, original line icons for network devices.
export function DeviceIcon({ kind, size = 44 }: { kind: DeviceKind; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 48 48', fill: 'none', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  switch (kind) {
    case 'router':
      return (
        <svg {...common} stroke="var(--c-router)">
          <ellipse cx="24" cy="18" rx="18" ry="7" fill="var(--c-router-bg)" />
          <path d="M6 18v12c0 3.9 8 7 18 7s18-3.1 18-7V18" fill="var(--c-router-bg)" />
          <path d="M16 15l4 3-4 3M32 15l-4 3 4 3M21 12h6M21 24h6" />
        </svg>
      );
    case 'switch':
    case 'l3switch':
      return (
        <svg {...common} stroke="var(--c-switch)">
          <rect x="4" y="13" width="40" height="22" rx="4" fill="var(--c-switch-bg)" />
          <path d="M12 21h20l-4-3M36 27H16l4 3" />
          {kind === 'l3switch' && <text x="38" y="20" fontSize="7" fill="var(--c-switch)" stroke="none" fontWeight="700">L3</text>}
        </svg>
      );
    case 'pc':
      return (
        <svg {...common} stroke="var(--c-host)">
          <rect x="7" y="8" width="34" height="23" rx="3" fill="var(--c-host-bg)" />
          <path d="M18 39h12M24 31v8" />
        </svg>
      );
    case 'server':
      return (
        <svg {...common} stroke="var(--c-host)">
          <rect x="12" y="5" width="24" height="38" rx="3" fill="var(--c-host-bg)" />
          <path d="M17 13h14M17 20h14M17 27h14" />
          <circle cx="24" cy="36" r="1.5" fill="var(--c-host)" />
        </svg>
      );
    case 'cloud':
      return (
        <svg {...common} stroke="var(--c-cloud)">
          <path d="M14 36h22a8 8 0 0 0 1-15.9A11 11 0 0 0 16 18a9 9 0 0 0-2 18z" fill="var(--c-cloud-bg)" />
        </svg>
      );
    case 'firewall':
      return (
        <svg {...common} stroke="var(--c-fw)">
          <rect x="6" y="8" width="36" height="32" rx="3" fill="var(--c-fw-bg)" />
          <path d="M6 19h36M6 30h36M18 8v11M30 19v11M18 30v10" />
        </svg>
      );
    case 'ap':
      return (
        <svg {...common} stroke="var(--c-host)">
          <rect x="10" y="28" width="28" height="10" rx="3" fill="var(--c-host-bg)" />
          <path d="M16 20a11 11 0 0 1 16 0M12 15a17 17 0 0 1 24 0M20 25a5 5 0 0 1 8 0" />
        </svg>
      );
    case 'phone':
      return (
        <svg {...common} stroke="var(--c-host)">
          <rect x="8" y="14" width="32" height="24" rx="4" fill="var(--c-host-bg)" />
          <path d="M14 14c0-4 4-6 10-6s10 2 10 6M17 24h2M23 24h2M29 24h2M17 30h2M23 30h2M29 30h2" />
        </svg>
      );
  }
}
