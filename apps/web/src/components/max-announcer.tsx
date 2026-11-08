"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

// After a correction the row that held the form is replaced, so its own message would unmount before it is read and
// the focus would fall to the page. A live region of the page, always there, says the result and takes the focus.
let message = "";
const listeners = new Set<() => void>();

export function announceMax(text: string) {
  message = text;
  for (const listener of listeners) listener();
}

export function currentAnnouncement() {
  return message;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function MaxAnnouncer() {
  const text = useSyncExternalStore(subscribe, currentAnnouncement, () => "");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (text) ref.current?.focus();
  }, [text]);
  return (
    <div ref={ref} tabIndex={-1} aria-live="polite" data-testid="max-announcer" className="min-h-6 text-base font-medium text-success">
      {text}
    </div>
  );
}
