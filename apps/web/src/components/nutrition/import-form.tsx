"use client";

import { NUTRITION_IMPORT_LIMITS } from "@gym/shared";
import { useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { previewNutritionImportAction, type ImportPreviewState } from "@/app/actions/nutrition-import";
import { useGuardedSubmit } from "@/components/use-guarded-submit";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, helpClass, inputClass, textareaClass } from "@/components/ui/field";
import { Panel, panelTitleClass } from "@/components/ui/panel";
import { ImportIssues, ImportPreview } from "./import-preview";
import { useImportErrorText } from "./use-import-error-text";

const MAX_KB = Math.floor(NUTRITION_IMPORT_LIMITS.maxBytes / 1000);

type Props = { today: string; lastDay: string };

/**
 * The import of targets and a menu from a file (issue 211, ADR 0030). Pick a file or paste the text, check it, read the preview, and only then save. The
 * file is read here as plain text, sent to the server, parsed again there and never stored. There is no prompt for a third party assistant: health data
 * is not pasted anywhere else. One filled button per screen: Check the file until there is a preview, then the save of the menu.
 */
export function NutritionImport({ today, lastDay }: Props) {
  const t = useTranslations("Nutrition.import");
  const sentence = useImportErrorText();
  // The previous preview is left out of the request: the action does not read it and it can weigh more than the file
  const [state, formAction, pending] = useActionState<ImportPreviewState, FormData>((_previous, data) => previewNutritionImportAction({}, data), {});
  const [text, setText] = useState("");
  const [checked, setChecked] = useState<{ text: string; round: number } | null>(null);
  const [notice, setNotice] = useState<{ error: boolean; message: string } | null>(null);
  const noticeId = useId();
  const statusId = useId();
  const heading = useRef<HTMLHeadingElement>(null);

  const guard = useGuardedSubmit((data) => {
    setChecked((current) => ({ text: String(data.get("file") ?? ""), round: (current?.round ?? 0) + 1 }));
    formAction(data);
  });

  // After a check the person lands on the result, with its heading focused so a screen reader says what happened
  useEffect(() => {
    if (state.preview || state.issues) heading.current?.focus();
  }, [state]);

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    // The size is checked before the file is read, so a huge file never reaches memory
    if (file.size > NUTRITION_IMPORT_LIMITS.maxBytes) {
      setNotice({ error: true, message: t("fileTooLarge", { max: MAX_KB }) });
      return;
    }
    try {
      setText(await file.text());
      setNotice({ error: false, message: t("fileLoaded") });
    } catch {
      setNotice({ error: true, message: t("fileReadError") });
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    if (text.trim() === "") {
      event.preventDefault();
      setNotice({ error: true, message: t("checkEmpty") });
      return;
    }
    // The size in BYTES is checked here too (a paste has no file size), so a text above the limit never goes to the server and a body above the limit of the framework cannot make an unhandled error
    if (text.length > NUTRITION_IMPORT_LIMITS.maxBytes || new TextEncoder().encode(text).length > NUTRITION_IMPORT_LIMITS.maxBytes) {
      event.preventDefault();
      setNotice({ error: true, message: t("fileTooLarge", { max: MAX_KB }) });
      return;
    }
    setNotice(null);
    guard.onSubmit(event);
  }

  const preview = state.preview && checked ? state.preview : null;
  const failed = state.error && !state.issues;

  return (
    <div className="flex flex-col gap-6">
      <form method="post" onSubmit={onSubmit} noValidate className="contents">
        <Panel aria-labelledby="import-file-title">
          <h2 id="import-file-title" className={panelTitleClass}>
            {t("fileTitle")}
          </h2>
          <p className={helpClass}>{t("privacyNote")}</p>
          <Field label={t("fileLabel")} help={t("fileHelp", { max: MAX_KB })} describedBy={noticeId}>
            {(control) => <input {...control} type="file" accept=".json,.md,.markdown,application/json,text/markdown,text/plain" autoComplete="off" onChange={onFile} className={inputClass} />}
          </Field>
          <Field label={t("pasteLabel")} help={t("pasteHelp")}>
            {(control) => <textarea {...control} name="file" rows={10} value={text} autoComplete="off" spellCheck={false} onChange={(event) => setText(event.target.value)} className={`${textareaClass} font-mono text-sm`} />}
          </Field>
          <div id={noticeId} aria-live="polite" className="empty:hidden">
            {notice ? <FormMessage tone={notice.error ? "error" : "neutral"}>{notice.message}</FormMessage> : null}
          </div>
          <div id={statusId} aria-live="polite" className="empty:hidden">
            {failed && state.error ? <FormMessage tone="error">{sentence(state.error)}</FormMessage> : null}
          </div>
          <Button type="submit" variant={preview ? "secondary" : "primary"} disabled={pending || !guard.ready} aria-describedby={statusId} className="disabled:opacity-60 max-sm:w-full sm:self-start">
            {t("check")}
          </Button>
        </Panel>
      </form>

      {state.issues && state.issues.length > 0 ? (
        <Panel aria-labelledby="import-errors-title">
          <h2 id="import-errors-title" ref={heading} tabIndex={-1} className={panelTitleClass}>
            {t("errorsTitle")}
          </h2>
          <p className={helpClass}>{t("errorsIntro")}</p>
          <ImportIssues issues={state.issues} truncated={state.truncated ?? 0} />
        </Panel>
      ) : null}

      {preview && checked ? <ImportPreview key={checked.round} preview={preview} text={checked.text} today={today} lastDay={lastDay} headingRef={heading} /> : null}
    </div>
  );
}
