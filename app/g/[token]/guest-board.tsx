"use client";

import { type CSSProperties, useEffect, useState, useTransition } from "react";
import { guestReserve } from "@/app/actions";
import { fmtShort, hash, money } from "@/lib/format";
import { type Lang, ui } from "@/lib/i18n";
import { type GuestWish, THEME_BAR, type Theme } from "@/lib/types";

export default function GuestBoard({ token, wishes, color, allowReserve, lang, theme }: { token: string; wishes: GuestWish[]; color: string; allowReserve: boolean; lang: Lang; theme: Theme }) {
  const T = ui(lang);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // страница гостя прокручивается целиком, в отличие от основного приложения
  useEffect(() => { document.body.classList.add("scroll"); return () => document.body.classList.remove("scroll"); }, []);
  // гость видит список в оформлении владельца
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  const reserve = (id: string) =>
    start(async () => {
      const r = await guestReserve(token, id, name);
      setError(r.ok ? null : r.error);
    });

  return (
    <>
      <meta name="theme-color" content={THEME_BAR[theme]} />
      {error && <p className="err" role="alert">{error}</p>}
      <div className="frame">
        <div className="cork">
          {wishes.map((w) => (
            <div key={w.id} className="pin" style={{ "--c": color, "--r": ((hash(w.id) % 50) / 10 - 2.5).toFixed(1) + "deg" } as CSSProperties}>
              <i className="head" />
              <div className={w.image ? "pola" : "sticky"}>
                {w.image && <img src={w.image} alt="" loading="lazy" />}
                <div className="hand">{w.title}</div>
                <div className="foot">
                  <span>{w.due ? T.by + fmtShort(w.due, lang) : ""}</span>
                  <span>{w.price !== null ? money(w.price) : ""}</span>
                </div>
                {w.url && <div className="gnote"><a href={w.url} target="_blank" rel="noopener noreferrer nofollow" style={{ color: "inherit" }}>{w.site ?? T.link}</a></div>}
                {w.reservedHere ? (
                  <div className="gnote">{T.guest.marked}</div>
                ) : !w.reserved && allowReserve ? (
                  <form className="gform" action={() => reserve(w.id)}>
                    <input value={name} onChange={(e) => setName(e.target.value)} placeholder={T.guest.yourName} aria-label={T.guest.yourName} maxLength={60} required />
                    <button disabled={pending}>{T.guest.give}</button>
                  </form>
                ) : null}
              </div>
              {w.reserved && <span className="stamp">{T.stampTaken}</span>}
            </div>
          ))}
          {!wishes.length && <p className="hand empty">{T.guest.empty}</p>}
        </div>
      </div>
    </>
  );
}
