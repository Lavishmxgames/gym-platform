import type { ReactNode } from "react";
import { AlertIcon } from "./icons";
import { TextLink } from "./text-link";

/**
 * The error state of one block of a page: an icon, plain words and a link that loads the page again. A block that fails
 * says so, it never turns into an empty box that would pass an outage for "you have nothing yet", and the rest of the
 * page keeps working. The texts come from the caller (i18n). Danger on surface 8.6 to 1, ink for the words.
 */
export function BlockError({ message, retry, href }: { message: ReactNode; retry: ReactNode; href: string }) {
  return (
    <div className="flex flex-col items-start gap-1 text-ink">
      <p className="flex items-start gap-2 text-base">
        <AlertIcon className="mt-0.5 text-danger" />
        <span>{message}</span>
      </p>
      <TextLink href={href}>{retry}</TextLink>
    </div>
  );
}
