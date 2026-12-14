// 작은 아이콘 (인라인 SVG). 아이콘만 있는 버튼에는 항상 글자를 함께 둠
type P = { size?: number };
const base = (size = 20) => ({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true });

export const IconHome = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />
  </svg>
);
export const IconWall = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M4 21V5l7-2 9 4v14" />
    <circle cx="9" cy="10" r="1.4" />
    <circle cx="14" cy="13" r="1.4" />
    <circle cx="10" cy="16" r="1.4" />
  </svg>
);
export const IconPlus = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const IconTraining = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12" />
  </svg>
);
export const IconUser = ({ size }: P) => (
  <svg {...base(size)}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
  </svg>
);
export const IconCube = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M12 2 3 7v10l9 5 9-5V7z" />
    <path d="M3 7l9 5 9-5M12 12v10" />
  </svg>
);
export const IconClose = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);
export const IconShare = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M12 3v13M7 8l5-5 5 5" />
  </svg>
);
export const IconBack = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M15 18 9 12l6-6" />
  </svg>
);
export const IconVideo = ({ size }: P) => (
  <svg {...base(size)}>
    <rect x="3" y="6" width="13" height="12" rx="2" />
    <path d="m16 10 5-3v10l-5-3" />
  </svg>
);
