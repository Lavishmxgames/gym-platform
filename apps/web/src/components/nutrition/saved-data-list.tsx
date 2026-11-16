"use client";

import { InlineRemove } from "./inline-remove";

export type SavedRow = {
  id: string;
  /** The name or the sentence of the row. Never a value */
  title: string;
  /** A date or a state in words, or null */
  detail: string | null;
  /** The name of the first step for a screen reader, for example "Delete Oatmeal" */
  label: string;
};

type Props = {
  /** The name of the list for a screen reader */
  listLabel: string;
  rows: SavedRow[];
  /** A server action that removes by the hidden field and redirects */
  action: (formData: FormData) => void | Promise<void>;
  /** The name of the hidden field that holds the id, for example foodId */
  field: string;
  question: string;
};

/**
 * One list of the page of saved data (issue 226): a name and a date on the left, a delete with an inline second step on the right. It holds no
 * value, no total and no link to a screen that edits (nutrition is off, nothing here is created or changed). The second step is the shared InlineRemove,
 * with its 44 px targets and the focus on No
 */
export function SavedDataList({ listLabel, rows, action, field, question }: Props) {
  return (
    <ul aria-label={listLabel} className="flex flex-col">
      {rows.map((row) => (
        <li key={row.id} className="flex flex-col gap-2 border-b border-gray/25 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-base font-semibold break-words text-ink">{row.title}</p>
            {row.detail ? <p className="text-sm text-gray">{row.detail}</p> : null}
          </div>
          <div className="shrink-0">
            <InlineRemove action={action} fields={{ [field]: row.id }} question={question} label={row.label} />
          </div>
        </li>
      ))}
    </ul>
  );
}
