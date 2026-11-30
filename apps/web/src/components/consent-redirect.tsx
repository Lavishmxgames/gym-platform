"use client";

import { useEffect } from "react";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";

/**
 * Opens the consent screen with a new document (ADR 0021, issue 231). The layout of /app shows it instead of `redirect()` when its answer is
 * read by the router of the app and not as a full page: a redirect there is kept by the browser as the content of the layout, so every
 * request for the consent screen redirects to it again, without end. A new document starts clean. `replace` leaves no history entry.
 * It draws nothing of the app. The link is for a browser that did not move.
 */
export function ConsentRedirect({ href, title, label }: { href: string; title: string; label: string }) {
  useEffect(() => {
    window.location.replace(href);
  }, [href]);
  return (
    <Page>
      <PageHeader title={title} />
      <p>
        <a href={href} className="inline-flex min-h-11 items-center underline">
          {label}
        </a>
      </p>
    </Page>
  );
}
