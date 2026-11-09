import type { ReactNode } from "react";

/**
 * The frame of a private page: the one `main` landmark (the skip link of the locale layout points at it), content up to
 * 1040 px and the vertical rhythm between the blocks of the page: 28 px on a phone, 32 px on a tablet, 40 px on a desktop.
 * The sections inside it, and the header, are separated by that gap and by nothing else. ADR 0014, "Page anatomy".
 */
export function Page({ children }: { children: ReactNode }) {
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex w-full max-w-260 flex-col gap-7 p-5 pb-8 sm:gap-8 sm:px-8 sm:pt-7 sm:pb-10 lg:gap-10 lg:px-12 lg:pt-11 lg:pb-16">
      {children}
    </main>
  );
}
