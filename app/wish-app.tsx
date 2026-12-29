"use client";

import { type CSSProperties, type ReactNode, useEffect, useState, useTransition } from "react";
import { fmtDate, fmtShort, hash, money, relDays } from "@/lib/format";
import type { ActionResult, GuestLink, Member, Wish } from "@/lib/types";
import * as act from "./actions";
import Cloud from "./cloud";

type View = "board" | "cloud" | "list";
type Sort = "due" | "added" | "price";
type Who = { name: string; color: string };

const FAM: Who = { name: "Вся семья", color: "#f0c66a" };
const KIND = { thing: "Вещь", experience: "Впечатление", goal: "Цель" } as const;
const ROLE = { admin: "взрослый", adult: "взрослый", child: "ребёнок" } as const;
const VIEWS: [View, string][] = [["board", "Доска"], ["cloud", "Облако"], ["list", "Список"]];
const THEMES = [["cork", "Пробковая доска", true], ["cutout", "Вырезки из журналов", false], ["galaxy", "Фото-галактика", false], ["aurora", "Аврора и стекло", false], ["arcade", "Аркада", false]] as const;
const cvar = (c: string) => ({ "--c": c }) as CSSProperties;

export default function WishApp({ me, members, wishes, links, today }: { me: Member; members: Member[]; wishes: Wish[]; links: GuestLink[]; today: string }) {
  const [view, setView] = useState<View>("board");
  const [fm, setFm] = useState("all"); // all | fam | id члена семьи
  const [fk, setFk] = useState("all");
  const [sort, setSort] = useState<Sort>("due");
  const [sel, setSel] = useState<string | null>(null);
  const [modal, setModal] = useState<"add" | "family" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // режим живёт в адресе (#cloud), чтобы работали «назад» и ссылка на нужный вид
  useEffect(() => {
    const read = () => { const v = location.hash.slice(1) as View; if (VIEWS.some((x) => x[0] === v)) setView(v); };
    read();
    addEventListener("hashchange", read);
    return () => removeEventListener("hashchange", read);
  }, []);
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(t);
  }, [error]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { if (modal) setModal(null); else setSel(null); } };
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [modal]);

  const byId = new Map(members.map((m) => [m.id, m]));
  const owner = (w: Wish): Who => (w.ownerId && byId.get(w.ownerId)) || FAM;
  const match = (w: Wish) => (fm === "all" || (fm === "fam" ? !w.ownerId : w.ownerId === fm)) && (fk === "all" || w.kind === fk);
  const active = wishes.filter((w) => !w.done);
  const shown = active.filter(match);
  const selected = wishes.find((w) => w.id === sel && match(w)) ?? null;

  /** Запускает серверное действие и показывает ошибку, если оно не прошло. */
  const run = (fn: () => Promise<ActionResult>) =>
    start(async () => {
      const r = await fn().catch(() => ({ ok: false, error: "Не получилось. Попробуйте ещё раз." }) as const);
      if (!r.ok) setError(r.error);
    });

  function status(w: Wish) {
    if (w.done) return { l: "Исполнено", c: "free" };
    if (w.goal) return { l: `${w.goal.current} из ${w.goal.target} ${w.goal.unit}`, c: "goal" };
    if (w.secret) return { l: "Хочу", c: "free" };
    if (w.pool && w.price) return { l: `Сбор ${Math.round((w.pool / w.price) * 100)}%`, c: "taken" };
    if (w.reservedBy === me.id) return { l: "Дарю я", c: "mine" };
    if (w.reserved) return { l: w.reservedBy ? "Дарит " + (byId.get(w.reservedBy)?.name ?? "кто-то") : "Дарит гость", c: "taken" };
    return { l: w.ownerId ? "Свободно" : "Общее", c: "free" };
  }
  const taken = (w: Wish) => ["taken", "mine"].includes(status(w).c);

  const go = (v: View) => { setView(v); history.replaceState(null, "", "#" + v); };
  const viewBtn = ([k, l]: [View, string]) => <button key={k} onClick={() => go(k)} aria-pressed={view === k}>{l}</button>;
  const avatars = (
    <>
      <button className="av all" onClick={() => setFm("all")} aria-pressed={fm === "all"}>Все</button>
      {members.map((m) => (
        <button key={m.id} className="av" onClick={() => setFm(m.id)} aria-pressed={fm === m.id} style={cvar(m.color)} title={m.name} aria-label={m.name}>{m.name[0]}</button>
      ))}
      <button className="av" onClick={() => setFm("fam")} aria-pressed={fm === "fam"} style={cvar(FAM.color)} title={FAM.name} aria-label={FAM.name}>★</button>
    </>
  );
  const heading = fm === "all" ? "Желания семьи" : fm === "fam" ? "Общие желания" : "Желания: " + (byId.get(fm)?.name ?? "");

  return (
    <div className={"app" + (selected ? " has-detail" : "")}>
      <header className="bar">
        <div className="brand">Наши желания</div>
        <div className="views" role="group" aria-label="Режим">{VIEWS.map(viewBtn)}</div>
        <div className="who" role="group" aria-label="Чьи желания">{avatars}</div>
        <div className="mwho">{avatars}</div>
        <button className="btn" onClick={() => setModal("family")}>Семья</button>
        <button className="btn solid" onClick={() => setModal("add")}>Добавить желание</button>
      </header>
      <div className="sub">
        <h1>{heading}</h1>
        <span className="cnt">{shown.length} активных · {me.name}</span>
        <div className="tabs-t">
          {[["all", "Все"], ["thing", "Вещи"], ["experience", "Впечатления"], ["goal", "Цели"]].map(([k, l]) => (
            <button key={k} className="tab" onClick={() => setFk(k)} aria-pressed={fk === k}>{l}</button>
          ))}
        </div>
      </div>

      <section className="stage">
        {view === "cloud" && (
          <>
            <Cloud
              sel={selected?.id ?? null}
              onSelect={setSel}
              nodes={active.map((w) => ({
                id: w.id, title: w.title, color: owner(w).color, img: w.image, pr: w.priority, on: match(w), taken: taken(w),
                sub: [owner(w).name, w.price ? money(w.price) : "", w.due ? "к " + fmtShort(w.due) : ""].filter(Boolean).join(" · "),
              }))}
            />
            <div className="hint">Потяни, чтобы повернуть. Нажми на фото, чтобы открыть желание.</div>
          </>
        )}
        {view === "board" && (
          <div className="boardwrap">
            <div className="frame">
              <div className="cork">
                {shown.map((w) => {
                  const st = status(w), c = owner(w).color;
                  return (
                    <button key={w.id} className="pin" onClick={() => setSel(w.id)} style={{ "--c": c, "--r": ((hash(w.id) % 50) / 10 - 2.5).toFixed(1) + "deg" } as CSSProperties}>
                      <i className={w.kind === "experience" && w.image ? "washi" : "head"} />
                      <Paper w={w} color={c} foot={<><span>{owner(w).name}{w.due ? " · к " + fmtShort(w.due) : ""}</span><span>{w.price ? money(w.price) : ""}</span></>} />
                      {taken(w) && <span className="stamp">{st.c === "mine" ? "дарю я" : "занято"}</span>}
                    </button>
                  );
                })}
                {!shown.length && <p className="hand" style={{ color: "#3a2a17" }}>Пока пусто. Добавьте первое желание.</p>}
              </div>
            </div>
          </div>
        )}
        {view === "list" && (
          <div className="listwrap">
            <div className="sortbar">
              Порядок:
              {([["due", "по желаемой дате"], ["added", "сначала новые"], ["price", "по цене"]] as [Sort, string][]).map(([k, l]) => (
                <button key={k} className="tab" onClick={() => setSort(k)} aria-pressed={sort === k}>{l}</button>
              ))}
            </div>
            <div className="rhead"><span /><span>Желание</span><span className="c-kind">Вид</span><span className="c-add">Добавлено</span><span>Хочу к</span><span className="r">Цена</span><span>Статус</span></div>
            {wishes.filter(match).sort((a, b) => +a.done - +b.done || compare(sort, a, b)).map((w) => {
              const st = status(w);
              return (
                <button key={w.id} className={"row" + (w.done ? " done" : "")} onClick={() => setSel(w.id)} aria-current={sel === w.id} style={cvar(owner(w).color)}>
                  {w.image ? <img className="th" src={w.image} alt="" loading="lazy" /> : <span className="th note">{w.title[0]}</span>}
                  <span className="c-ttl"><span className="ttl">{w.title}</span><span className="small"><span className="dot" />{owner(w).name}{w.site ? " · " + w.site : ""}</span></span>
                  <span className="c-kind small">{KIND[w.kind]}</span>
                  <span className="c-add num">{fmtDate(w.added)}</span>
                  <span className="c-due num"><span className="lbl">к </span>{fmtDate(w.due)}<small>{w.done ? "" : relDays(w.due, today)}</small></span>
                  <span className="c-price num r">{w.price ? money(w.price) : "—"}</span>
                  <span className={"c-st st " + st.c}>{st.l}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {selected && <Detail w={selected} me={me} owner={owner(selected)} byId={byId} today={today} pending={pending} run={run} close={() => setSel(null)} />}

      <nav className="mtabs" aria-label="Режимы">
        {VIEWS.slice(0, 2).map(viewBtn)}
        <button className="plus" onClick={() => setModal("add")} aria-label="Добавить желание">+</button>
        {viewBtn(VIEWS[2])}
        <button onClick={() => setModal("family")}>Семья</button>
      </nav>

      {modal === "add" && <AddModal close={() => setModal(null)} />}
      {modal === "family" && <FamilyModal me={me} members={members} links={links} counts={(id) => active.filter((w) => (id ? w.ownerId === id : !w.ownerId)).length} run={run} close={() => setModal(null)} />}
      {error && <div className="toast" role="alert">{error}</div>}
    </div>
  );
}

function compare(sort: Sort, a: Wish, b: Wish) {
  if (sort === "added") return b.added.localeCompare(a.added);
  if (sort === "price") return (b.price ?? 0) - (a.price ?? 0);
  return (a.due ?? "9999").localeCompare(b.due ?? "9999");
}

/** Бумажная карточка: полароид, если есть фото, иначе стикер цвета владельца. */
function Paper({ w, color, foot }: { w: Wish; color: string; foot?: ReactNode }) {
  const boxes = w.goal && !w.done && foot ? (
    <div className="boxes">{Array.from({ length: w.goal.target }, (_, i) => <i key={i} className={i < w.goal!.current ? "on" : ""} />)}</div>
  ) : null;
  const footer = foot ? <div className="foot">{foot}</div> : null;
  return w.image ? (
    <div className="pola"><img src={w.image} alt="" loading="lazy" /><div className="hand">{w.title}</div>{boxes}{footer}</div>
  ) : (
    <div className="sticky" style={cvar(color)}><div className="hand">{w.title}</div>{boxes}{footer}</div>
  );
}

function Detail({ w, me, owner, byId, today, pending, run, close }: {
  w: Wish; me: Member; owner: Who; byId: Map<string, Member>; today: string; pending: boolean;
  run: (fn: () => Promise<ActionResult>) => void; close: () => void;
}) {
  const [note, setNote] = useState("");
  const name = (id: string) => byId.get(id)?.name ?? "Кто-то";
  const fam = !w.ownerId;
  const canEdit = w.isMine || fam;
  const send = () => { const t = note.trim(); if (t) { run(() => act.addComment(w.id, t)); setNote(""); } };

  return (
    <aside className="detail">
      <div className="dhead" style={cvar(owner.color)}>
        <span><span className="dot" />{owner.name} · {KIND[w.kind]}</span>
        <button className="x" onClick={close} aria-label="Закрыть">×</button>
      </div>
      <Paper w={w} color={owner.color} />
      {w.description && <p>{w.description}</p>}
      <dl className="facts">
        <dt>Добавлено</dt><dd>{fmtDate(w.added)}</dd>
        <dt>Хочу к</dt><dd>{fmtDate(w.due)}{w.due && !w.done && <small>{relDays(w.due, today)}</small>}</dd>
        {w.price !== null && <><dt>Цена</dt><dd>{money(w.price)}</dd></>}
        {w.url && <><dt>Откуда</dt><dd><a href={w.url} target="_blank" rel="noopener noreferrer nofollow">{w.site ?? "ссылка"}</a></dd></>}
      </dl>

      {w.done && <div className="sec"><h3>Исполнено</h3><span className="small">Желание сбылось и лежит в архиве.</span></div>}

      {!w.done && w.goal && (
        <div className="sec" style={cvar(owner.color)}>
          <h3>Пройдено {w.goal.current} из {w.goal.target} {w.goal.unit}</h3>
          <div className="meter" style={{ "--w": (w.goal.current / w.goal.target) * 100 + "%" } as CSSProperties}><i /></div>
          <span className="small">{w.cheers ? `Болеют: ${w.cheers}` : "Пока никто не поддержал"}</span>
          <div className="btns">
            {canEdit && <button className="btn solid" disabled={pending} onClick={() => run(() => act.advanceGoal(w.id))}>Отметить ещё один шаг</button>}
            {!w.isMine && <button className="btn" disabled={pending} onClick={() => run(() => act.toggleCheer(w.id))}>{w.iCheer ? "Ты болеешь" : "Поддержать"}</button>}
          </div>
        </div>
      )}

      {w.secret && (
        <div className="sec">
          <h3>Сюрприз под защитой</h3>
          <span className="small">Семья может бронировать этот подарок, скидываться и обсуждать его. Тебе это не показывается, пока желание не исполнится.</span>
        </div>
      )}

      {!w.done && !w.goal && !w.secret && (
        <>
          {!fam && (
            <div className="sec">
              <h3>Тайная бронь</h3>
              {w.reservedBy === me.id ? (
                <><span className="small">Подарок за тобой. {owner.name} этого не видит.</span>
                  <div className="btns"><button className="btn" disabled={pending} onClick={() => run(() => act.unreserveWish(w.id))}>Снять бронь</button></div></>
              ) : w.reserved ? (
                <span className="small">Уже дарит {w.reservedBy ? name(w.reservedBy) : `гость (${w.reservedGuest})`}. {owner.name} этого не видит.</span>
              ) : w.pool ? (
                <span className="small">На подарок уже скидываются, бронь недоступна.</span>
              ) : (
                <><span className="small">Остальные увидят, что подарок занят. {owner.name} не увидит.</span>
                  <div className="btns"><button className="btn solid" disabled={pending} onClick={() => run(() => act.reserveWish(w.id))}>Подарю я</button></div></>
              )}
            </div>
          )}
          {w.price !== null && !w.reserved && (w.price >= 20000 || !!w.pool || fam) && (
            <div className="sec">
              <h3>{fam ? "Копилка" : "Складчина"}: {money(w.pool ?? 0)} из {money(w.price)}</h3>
              <div className="meter" style={{ "--w": Math.min(100, ((w.pool ?? 0) / w.price) * 100) + "%" } as CSSProperties}><i /></div>
              <span className="small">{w.contributions?.length ? w.contributions.map((c) => `${name(c.memberId)} ${money(c.amount)}`).join(" · ") : "Пока никто не скинулся"}</span>
              <div className="btns">
                <button className="btn" disabled={pending} onClick={() => run(() => act.contribute(w.id, 1000))}>Добавить 1 000 ₽</button>
                <button className="btn" disabled={pending} onClick={() => run(() => act.contribute(w.id, 5000))}>Добавить 5 000 ₽</button>
              </div>
            </div>
          )}
          <div className="sec">
            <h3>{fam ? "Обсуждение" : `Обсуждение втайне от владельца`}</h3>
            {w.comments?.length ? w.comments.map((c) => (
              <div key={c.id} className="note" style={cvar(byId.get(c.authorId)?.color ?? FAM.color)}><b>{name(c.authorId)}.</b> {c.body}</div>
            )) : <span className="small">Здесь можно договориться, кто что дарит.</span>}
            <div className="inrow">
              <input className="field" value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} maxLength={1000} placeholder="Написать семье" aria-label="Сообщение семье" />
              <button className="btn" disabled={pending} onClick={send}>Отправить</button>
            </div>
          </div>
        </>
      )}

      {canEdit && !w.done && (
        <div className="btns">
          <button className="btn" disabled={pending} onClick={() => run(() => act.completeWish(w.id))}>Уже исполнилось</button>
          <button className="btn" disabled={pending} onClick={() => { run(() => act.archiveWish(w.id)); close(); }}>Убрать желание</button>
        </div>
      )}
    </aside>
  );
}

function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  return (
    <div className="shade" onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}><h2>{title}</h2>{children}</div>
    </div>
  );
}

function AddModal({ close }: { close: () => void }) {
  const [kind, setKind] = useState("thing");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = (form: FormData) =>
    start(async () => {
      const r = await act.addWish(form);
      if (r.ok) close(); else setError(r.error);
    });
  return (
    <Modal title="Новое желание" close={close}>
      <p>Проще всего прислать ссылку или текст боту в Telegram. Здесь то же самое можно сделать вручную.</p>
      <form className="form" action={submit}>
        <label>Чего хочется<input className="field" name="title" required maxLength={200} autoFocus /></label>
        <label>Ссылка, если есть<input className="field" name="url" inputMode="url" maxLength={2000} placeholder="https://" /></label>
        <div className="two">
          <label>Вид<select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}><option value="thing">Вещь</option><option value="experience">Впечатление</option><option value="goal">Цель</option></select></label>
          <label>Чьё<select name="for"><option value="me">Моё</option><option value="family">Общее для семьи</option></select></label>
        </div>
        <div className="two">
          <label>Хочу к<input className="field" type="date" name="due" /></label>
          {kind === "goal" ? (
            <label>Сколько шагов<input className="field" type="number" name="target" min={1} max={365} defaultValue={10} /></label>
          ) : (
            <label>Цена, ₽<input className="field" name="price" inputMode="decimal" maxLength={12} /></label>
          )}
        </div>
        {kind === "goal" && <label>Что считаем<input className="field" name="unit" maxLength={30} placeholder="занятий, тренировок, уроков" /></label>}
        {error && <div className="err" role="alert">{error}</div>}
        <div className="btns"><button className="btn solid" disabled={pending}>Сохранить</button><button type="button" className="btn" onClick={close}>Отмена</button></div>
      </form>
    </Modal>
  );
}

function FamilyModal({ me, members, links, counts, run, close }: {
  me: Member; members: Member[]; links: GuestLink[]; counts: (id: string | null) => number;
  run: (fn: () => Promise<ActionResult>) => void; close: () => void;
}) {
  const [days, setDays] = useState(30);
  const [hide, setHide] = useState(true);
  const [reserve, setReserve] = useState(true);
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const create = () =>
    start(async () => {
      const r = await act.createGuestLink(days, hide, reserve);
      if (r.ok && "path" in r) { setFresh(location.origin + r.path); setCopied(false); }
    });
  return (
    <Modal title="Семья" close={close}>
      <div>
        {members.map((m) => (
          <div key={m.id} className="mem"><span className="av" style={cvar(m.color)}>{m.name[0]}</span><b>{m.name}{m.id === me.id ? " (ты)" : ""}<small>{ROLE[m.role]}{m.birthday ? " · день рождения " + fmtShort(m.birthday.replace(/^\d{4}/, "2000")) : ""}</small></b><span className="num">{counts(m.id)}</span></div>
        ))}
        <div className="mem"><span className="av" style={cvar(FAM.color)}>★</span><b>{FAM.name}<small>общие желания</small></b><span className="num">{counts(null)}</span></div>
      </div>

      <h2>Гостевая ссылка</h2>
      <p>Бабушке или друзьям, без входа. Гости видят только твой список, без имён дарителей. Ссылку можно отозвать.</p>
      <div className="tabs-t">{[[7, "7 дней"], [30, "30 дней"], [0, "Без срока"]].map(([k, l]) => <button key={k} className="tab" onClick={() => setDays(k as number)} aria-pressed={days === k}>{l}</button>)}</div>
      <label className="check"><input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} /> Скрыть цены</label>
      <label className="check"><input type="checkbox" checked={reserve} onChange={(e) => setReserve(e.target.checked)} /> Гости могут бронировать подарки</label>
      {fresh && (
        <>
          <div className="url">{fresh}</div>
          <p>Сохраните ссылку сейчас: позже её нельзя будет посмотреть, только отозвать.</p>
        </>
      )}
      <div className="btns">
        <button className="btn solid" disabled={pending} onClick={create}>Создать ссылку</button>
        {fresh && <button className="btn" onClick={() => navigator.clipboard?.writeText(fresh).then(() => setCopied(true), () => {})}>{copied ? "Скопировано" : "Скопировать"}</button>}
      </div>
      {links.map((l) => (
        <div key={l.id} className="linkrow">
          <span>от {fmtShort(l.created)} · {l.expires ? "до " + fmtShort(l.expires) : "без срока"}{l.hidePrices ? " · без цен" : ""}{l.allowReserve ? " · с бронью" : ""}</span>
          <button className="btn small" onClick={() => run(() => act.revokeGuestLink(l.id))}>Отозвать</button>
        </div>
      ))}

      <label className="cap" htmlFor="thSel">Оформление. Пока готово одно, остальные появятся позже.</label>
      <select id="thSel" defaultValue="cork">{THEMES.map(([k, n, ready]) => <option key={k} value={k} disabled={!ready}>{n}{ready ? "" : " (скоро)"}</option>)}</select>
      <div className="btns"><form action={act.logout} style={{ flex: 1, display: "flex" }}><button className="btn" style={{ flex: 1 }}>Выйти</button></form><button className="btn" onClick={close}>Закрыть</button></div>
    </Modal>
  );
}
