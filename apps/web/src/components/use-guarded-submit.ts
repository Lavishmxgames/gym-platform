"use client";

import { startTransition, useSyncExternalStore, type FormEvent } from "react";

// False on the server and while React hydrates, true afterwards. Until then the form cannot be sent: without the
// handler a native submit would be a GET with the data in the address, and a disabled default button also stops
// the implicit submit of the Enter key. Same pattern as the check-in form.
const subscribeNothing = () => () => undefined;
/** True once the page has hydrated: until then a control that needs JavaScript stays disabled */
export const useHydrated = () => useSyncExternalStore(subscribeNothing, () => true, () => false);

/**
 * Sends a form to a server action by hand instead of through the `action` prop. React resets the fields of a form
 * after its action, and that puts a controlled select back to its first option while the state keeps the old value
 * (the unit and the exercise would lie, and the labels in the wrong unit). The form keeps method="post" so nothing
 * can submit as a GET before hydration.
 */
export function useGuardedSubmit(send: (data: FormData) => void) {
  const ready = useHydrated();
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready) return;
    const data = new FormData(event.currentTarget);
    startTransition(() => send(data));
  }
  return { ready, onSubmit };
}
