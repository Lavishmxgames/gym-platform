// Small decorative icons for messages and notices. They are always hidden from assistive tech: the word next to them says the same thing.

const common = { width: 20, height: 20, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, focusable: false } as const;

/** A circle with an exclamation mark: a problem the person can fix */
export function AlertIcon({ className = "" }: { className?: string }) {
  return (
    <svg {...common} className={`shrink-0 ${className}`}>
      <circle cx="10" cy="10" r="8" />
      <path d="M10 5.5v5.5M10 14.2v.1" />
    </svg>
  );
}

/** A check inside a circle: something was saved */
export function CheckIcon({ className = "" }: { className?: string }) {
  return (
    <svg {...common} className={`shrink-0 ${className}`}>
      <circle cx="10" cy="10" r="8" />
      <path d="M6.5 10.3l2.4 2.4 4.6-5" />
    </svg>
  );
}

/** A circle with an i: a calm note */
export function InfoIcon({ className = "" }: { className?: string }) {
  return (
    <svg {...common} className={`shrink-0 ${className}`}>
      <circle cx="10" cy="10" r="8" />
      <path d="M10 9v5.2M10 6v.1" />
    </svg>
  );
}

/** A bin: remove something for good. Always next to the word */
export function TrashIcon({ className = "" }: { className?: string }) {
  return (
    <svg {...common} className={`shrink-0 ${className}`}>
      <path d="M3.5 5.5h13M8 5.5V3.5h4v2M5.5 5.5l.8 11h7.4l.8-11M8.5 9v4.5M11.5 9v4.5" />
    </svg>
  );
}

/** A chevron that points down, and up while its `details` is open (the parent has the class `group`) */
export function ChevronIcon({ className = "" }: { className?: string }) {
  return (
    <svg {...common} className={`shrink-0 group-open:rotate-180 ${className}`}>
      <path d="M5 8l5 5 5-5" />
    </svg>
  );
}
