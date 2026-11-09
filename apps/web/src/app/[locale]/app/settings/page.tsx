import { redirect } from "@/i18n/navigation";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ saved?: string }>;
};

/**
 * The old settings screen. Settings now live in the Preferences card of My account (issue 136), so an old bookmark, a link or the
 * redirect of an older save lands there, in the same language. Only the "saved" flag travels with it: nothing else is read from the
 * address, and nothing is read from the database here. The account page asks for the session itself.
 */
export default async function SettingsPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { saved } = await searchParams;
  redirect({ href: saved === "1" ? "/app/account?saved=1" : "/app/account", locale });
}
