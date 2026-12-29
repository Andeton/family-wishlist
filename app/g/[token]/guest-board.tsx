"use client";

import { type CSSProperties, useEffect, useState, useTransition } from "react";
import { guestReserve } from "@/app/actions";
import { fmtShort, hash, money } from "@/lib/format";
import type { GuestWish } from "@/lib/types";

export default function GuestBoard({ token, wishes, color, allowReserve }: { token: string; wishes: GuestWish[]; color: string; allowReserve: boolean }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // страница гостя прокручивается целиком, в отличие от основного приложения
  useEffect(() => { document.body.classList.add("scroll"); return () => document.body.classList.remove("scroll"); }, []);

  const reserve = (id: string) =>
    start(async () => {
      const r = await guestReserve(token, id, name);
      setError(r.ok ? null : r.error);
    });

  return (
    <>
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
                  <span>{w.due ? "к " + fmtShort(w.due) : ""}</span>
                  <span>{w.price !== null ? money(w.price) : ""}</span>
                </div>
                {w.url && <div className="gnote"><a href={w.url} target="_blank" rel="noopener noreferrer nofollow" style={{ color: "inherit" }}>{w.site ?? "ссылка"}</a></div>}
                {w.reservedHere ? (
                  <div className="gnote">Отмечено по этой ссылке</div>
                ) : !w.reserved && allowReserve ? (
                  <form className="gform" action={() => reserve(w.id)}>
                    <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ваше имя" aria-label="Ваше имя" maxLength={60} required />
                    <button disabled={pending}>Подарю</button>
                  </form>
                ) : null}
              </div>
              {w.reserved && <span className="stamp">занято</span>}
            </div>
          ))}
          {!wishes.length && <p className="hand" style={{ color: "#3a2a17" }}>Список пока пуст.</p>}
        </div>
      </div>
    </>
  );
}
