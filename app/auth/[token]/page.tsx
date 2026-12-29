import { Suspense } from "react";
import { loginWithToken } from "@/app/actions";
import { db } from "@/lib/db";
import { hashToken } from "@/lib/tokens";

async function Login({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const rows = await db()`
    select m.name from login_tokens t join members m on m.id = t.member_id
     where t.token_hash = ${hashToken(token)} and t.used_at is null and t.expires_at > now()`;
  if (!rows[0]) {
    return (
      <>
        <h1>Ссылка уже не работает</h1>
        <p>Она одноразовая и живёт 10 минут. Попросите у бота новую командой /login.</p>
      </>
    );
  }
  return (
    <>
      <h1>Вход в «Наши желания»</h1>
      <p>Вы входите как {rows[0].name}.</p>
      <form action={loginWithToken.bind(null, token)}>
        <button className="btn solid">Войти</button>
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
