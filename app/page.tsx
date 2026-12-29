import { Suspense } from "react";
import { getFamilyMembers, getGuestLinks, getMember, getWishes } from "@/lib/data";
import { sessionMemberId } from "@/lib/session";
import Login from "./login";
import WishApp from "./wish-app";

async function Home() {
  const id = await sessionMemberId();
  const me = id ? await getMember(id) : null;
  if (!me) return <Login />;

  const [members, wishes, links] = await Promise.all([getFamilyMembers(me.familyId), getWishes(me.id), getGuestLinks(me.id)]);
  const today = new Date().toISOString().slice(0, 10);
  // оформление ставим сразу, до загрузки скриптов, чтобы страница не мигала темой по умолчанию
  const setTheme = `document.documentElement.dataset.theme=${JSON.stringify(me.theme)}`;
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: setTheme }} />
      <WishApp me={me} members={members} wishes={wishes} links={links} today={today} />
    </>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<main className="gate"><p>…</p></main>}>
      <Home />
    </Suspense>
  );
}
