import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

const COOKIE = "wl_session";
const MAX_AGE = 60 * 60 * 24 * 30;

function key() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
  return new TextEncoder().encode(s);
}

export async function signSession(memberId: string, maxAge = MAX_AGE) {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(memberId)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + maxAge)
    .sign(key());
}

export async function verifySession(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    return payload.sub ?? null;
  } catch {
    return null;
  }
}

export async function startSession(memberId: string) {
  const prod = process.env.NODE_ENV === "production";
  (await cookies()).set(COOKIE, await signSession(memberId), {
    httpOnly: true,
    secure: prod,
    // В веб-версии Telegram приложение открывается во фрейме, там нужна SameSite=None.
    sameSite: prod ? "none" : "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

/** Идентификатор члена семьи из cookie или null. Существование записи проверяет запрос к базе. */
export async function sessionMemberId() {
  return verifySession((await cookies()).get(COOKIE)?.value);
}
