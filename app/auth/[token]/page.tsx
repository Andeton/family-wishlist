import { Suspense } from "react";
import { loginWithToken } from "@/app/actions";
import { db } from "@/lib/db";
import { headers } from "next/headers";
import { asLang, guessLang, ui } from "@/lib/i18n";
import { hashToken } from "@/lib/tokens";

async function Login({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const rows = await db()`
    select m.name, m.lang from login_tokens t join members m on m.id = t.member_id
     where t.token_hash = ${hashToken(token)} and t.used_at is null and t.expires_at > now()`;
  // по рабочей ссылке язык известен; по мёртвой берём язык браузера
  const T = ui(rows[0] ? asLang(rows[0].lang) : guessLang((await headers()).get("accept-language"))).auth;
  if (!rows[0]) {
    return (
      <>
        <h1>{T.deadTitle}</h1>
        <p>{T.deadText}</p>
      </>
    );
  }
  return (
    <>
      <h1>{T.title}</h1>
      <p>{T.as(rows[0].name)}</p>
      <form action={loginWithToken.bind(null, token)}>
        <button className="btn solid">{T.enter}</button>
      </form>
    </>
  );
}

export default function Page(props: PageProps<"/auth/[token]">) {
  return (
    <main className="gate">
      <Suspense>
        <Login params={props.params} />
      </Suspense>
    </main>
  );
}
