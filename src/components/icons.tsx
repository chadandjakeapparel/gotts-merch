type IconProps = {
  size?: number;
  className?: string;
};

export function ShirtIcon({ size = 26, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path
        d="M8.5 4 12 5.6 15.5 4 20 6.8l-2.3 3-1.7-1v10.7a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V8.8l-1.7 1L4 6.8 8.5 4Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
    </svg>
  );
}

export function MenuCardIcon({ size = 26, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <rect
        height="17"
        rx="1.4"
        stroke="currentColor"
        strokeWidth="1.6"
        width="13"
        x="5.5"
        y="3.5"
      />
      <path
        d="M8.5 8h7M8.5 11.5h7M8.5 15h4.5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.6"
      />
    </svg>
  );
}

export function CupIcon({ size = 26, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path
        d="M6 8h12l-1.2 10.2a1.5 1.5 0 0 1-1.5 1.3H8.7a1.5 1.5 0 0 1-1.5-1.3L6 8Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
      <path
        d="M5 8h14l.6-2.4a1 1 0 0 0-1-1.6H5.4a1 1 0 0 0-1 1.6L5 8Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
      <path d="M9.5 11v5M14.5 11v5" stroke="currentColor" strokeLinecap="round" strokeWidth="1.4" />
    </svg>
  );
}

export function PenIcon({ size = 26, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path
        d="m14.5 4.5 5 5-9.8 9.8-5.7 1 1-5.7 9.5-9.5Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
      <path
        d="m13 6 5 5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.6"
      />
    </svg>
  );
}

export function ChevronDownIcon({ size = 14, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path
        d="m6 9 6 6 6-6"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

export function CheckIcon({ size = 18, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path
        d="m5 12.5 4.5 4.5L19 7"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

export function GolfBallIcon({ size = 26, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="9" cy="9" fill="currentColor" r="0.9" />
      <circle cx="13.5" cy="8.2" fill="currentColor" r="0.9" />
      <circle cx="16" cy="11.5" fill="currentColor" r="0.9" />
      <circle cx="9" cy="13.5" fill="currentColor" r="0.9" />
      <circle cx="13" cy="15.5" fill="currentColor" r="0.9" />
    </svg>
  );
}

export function BagIcon({ size = 26, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path
        d="M7.5 9V6.6a4.5 4.5 0 0 1 9 0V9"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.6"
      />
      <path
        d="M5.6 9h12.8l-1.1 10.4a1.4 1.4 0 0 1-1.4 1.3H8.1a1.4 1.4 0 0 1-1.4-1.3L5.6 9Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
    </svg>
  );
}

export function GiftIcon({ size = 26, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <rect height="10" rx="1.2" stroke="currentColor" strokeWidth="1.6" width="15" x="4.5" y="9.5" />
      <path d="M4.5 13h15M12 9.5v10" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M12 9.5c-1.4 0-3.3-.7-3.3-2.5a1.9 1.9 0 0 1 1.9-1.9c1.4 0 1.4 2.6 1.4 4.4ZM12 9.5c1.4 0 3.3-.7 3.3-2.5a1.9 1.9 0 0 0-1.9-1.9c-1.4 0-1.4 2.6-1.4 4.4Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.5"
      />
    </svg>
  );
}

export function TowelIcon({ size = 26, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <rect height="16.5" rx="2" stroke="currentColor" strokeWidth="1.6" width="13.5" x="5.25" y="3.75" />
      <path d="M5.25 9h13.5M5.25 15h13.5" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export function FlagIcon({ size = 26, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path d="M7 20V4" stroke="currentColor" strokeLinecap="round" strokeWidth="1.6" />
      <path
        d="M7 4.5 17.5 8 7 11.5Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
      <circle cx="7" cy="20.5" fill="currentColor" r="1" />
    </svg>
  );
}

export function VestIcon({ size = 26, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path
        d="M8.5 4h2.3L12 6.2 13.2 4h2.3l2.8 3.2-2.1 1.9v9.9a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V9.1L5.9 7.2 8.5 4Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
      <path d="M7.5 11.5h9M7.5 14.5h9" stroke="currentColor" strokeLinecap="round" strokeWidth="1.4" />
    </svg>
  );
}

export function LinkedInIcon({ size = 20, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <rect height="17" rx="2.5" stroke="currentColor" strokeWidth="1.6" width="17" x="3.5" y="3.5" />
      <circle cx="8" cy="8.3" fill="currentColor" r="1.1" />
      <path d="M8 11.3v5.4" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
      <path d="M12 16.7v-3.6a2 2 0 0 1 4 0v3.6" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
      <path d="M12 11.3v1.2" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
    </svg>
  );
}

export function FacebookIcon({ size = 20, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <circle cx="12" cy="12" r="8.25" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M13.4 19.5v-6.4h2.1l.3-2.5h-2.4V9c0-.72.3-1.25 1.2-1.25h1.3V5.6c-.22-.03-1-.1-1.9-.1-1.95 0-3.2 1.17-3.2 3.3v1.8H9v2.5h1.8v6.4"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
    </svg>
  );
}

export function TwitterIcon({ size = 20, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <circle cx="12" cy="12" r="8.25" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8.3 8.3 15.7 15.7M15.7 8.3 8.3 15.7" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
    </svg>
  );
}

export function BeanieIcon({ size = 26, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path
        d="M4.75 14.5a7.25 7.25 0 0 1 14.5 0"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.6"
      />
      <path
        d="M4.25 14.5h15.5v2.3a1.2 1.2 0 0 1-1.2 1.2H5.45a1.2 1.2 0 0 1-1.2-1.2v-2.3Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
      <circle cx="12" cy="4.5" fill="currentColor" r="1.1" />
    </svg>
  );
}
