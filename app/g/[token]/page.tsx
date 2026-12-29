import type { Metadata } from "next";
import { Suspense } from "react";
import { headers } from "next/headers";
import { getGuestView } from "@/lib/data";
import { guessLang, ui } from "@/lib/i18n";
import { hashToken } from "@/lib/tokens";
import GuestBoard from "./guest-board";

export const metadata: Metadata = { title: "Wishlist", robots: { index: false, follow: false }, referrer: "no-referrer" };

async function Guest({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await getGuestView(hashToken(token));
  // страница на языке владельца списка; по мёртвой ссылке — на языке браузера
  const lang = view ? view.owner.lang : guessLang((await headers()).get("accept-language"));
  const T = ui(lang).guest;
  if (!view) {
    return (
      <main className="gate">
        <h1>{T.deadTitle}</h1>
        <p>{T.deadText}</p>
      </main>
    );
  }
  return (
    <main className="guest">
      <h1>{T.heading(view.owner.name)}</h1>
      <p>
        {view.allowReserve ? T.canReserve : T.viewOnly}
      </p>
      <GuestBoard token={token} wishes={view.wishes} color={view.owner.color} allowReserve={view.allowReserve} lang={lang} theme={view.owner.theme} />
    </main>
  );
}

export default function Page(props: PageProps<"/g/[token]">) {
  return (
    <Suspense fallback={<main className="gate"><p>…</p></main>}>
      <Guest params={props.params} />
    </Suspense>
  );
}
