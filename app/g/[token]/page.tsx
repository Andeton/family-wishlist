import type { Metadata } from "next";
import { Suspense } from "react";
import { getGuestView } from "@/lib/data";
import { hashToken } from "@/lib/tokens";
import GuestBoard from "./guest-board";

export const metadata: Metadata = { title: "Список желаний", robots: { index: false, follow: false }, referrer: "no-referrer" };

async function Guest({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await getGuestView(hashToken(token));
  if (!view) {
    return (
      <main className="gate">
        <h1>Ссылка не работает</h1>
        <p>Её отозвали, или у неё закончился срок. Попросите новую.</p>
      </main>
    );
  }
  return (
    <main className="guest">
      <h1>Желания: {view.owner.name}</h1>
      <p>
        {view.allowReserve
          ? "Выберите подарок и отметьте, что дарите его: остальные гости увидят, что он занят. Владелец списка этого не узнает."
          : "Список только для просмотра."}
      </p>
      <GuestBoard token={token} wishes={view.wishes} color={view.owner.color} allowReserve={view.allowReserve} />
    </main>
  );
}

export default function Page(props: PageProps<"/g/[token]">) {
  return (
    <Suspense fallback={<main className="gate"><p>Загружаем список…</p></main>}>
      <Guest params={props.params} />
    </Suspense>
  );
}
