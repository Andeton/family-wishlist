"use client";

import { type CSSProperties, type ReactNode, useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { ui } from "@/lib/i18n";
import { fmtDate, fmtShort, money, relDays } from "@/lib/format";
import { type ActionResult, CARD_COLORS, type GuestLink, isHex, type Member, THEME_BAR, THEMES, type Theme, type Wish } from "@/lib/types";
import * as act from "./actions";
import Board from "./board";
import Pet from "./pet";
import Cloud from "./cloud";
import { LangContext, useT } from "./lang";

type View = "board" | "cloud" | "list";
type Sort = "due" | "added" | "price";
type Who = { name: string; color: string };

/** Какой питомец в теме «Кьюткор»: рисованный или трёхмерный. Выбор хранится на устройстве: 3D тянет не каждый телефон. */
type PetKind = "flat" | "3d";
const petSubs = new Set<() => void>();
const readPetKind = (): PetKind => { try { return localStorage.getItem("petKind") === "3d" ? "3d" : "flat"; } catch { return "flat"; } };
const setPetKind = (k: PetKind) => { try { localStorage.setItem("petKind", k); } catch { /* закрытое хранилище: выбор до перезагрузки не сохранится */ } petSubs.forEach((f) => f()); };
const subPetKind = (f: () => void) => { petSubs.add(f); return () => { petSubs.delete(f); }; };

/** Образец каждой темы в выборе оформления: фон и акцент. */
const SWATCH: Record<Theme, [string, string]> = { cork: ["#b98a5a", "#f2b861"], cutout: ["#efe8d9", "#c2311d"], galaxy: ["#060914", "#9db8ff"], aurora: ["#16304a", "#7ee0c3"], arcade: ["#0a0613", "#ffd23f"], cute: ["#fbe2ec", "#e2789c"] };
const FAM_COLOR = "#f0c66a";
const VIEWS: View[] = ["board", "cloud", "list"];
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
  const lang = me.lang, T = ui(lang);
  const [theme, setThemeState] = useState<Theme>(me.theme);
  const petKind = useSyncExternalStore(subPetKind, readPetKind, () => "flat" as PetKind);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    // полоса браузера и шапка окна Telegram — в цвет темы, иначе над светлой темой остаётся тёмная полоса
    const css = getComputedStyle(document.documentElement);
    const panel = css.getPropertyValue("--panel").trim(), bg = css.getPropertyValue("--bg").trim();
    type Tg = { setHeaderColor?: (c: string) => void; setBackgroundColor?: (c: string) => void; setBottomBarColor?: (c: string) => void; expand?: () => void; disableVerticalSwipes?: () => void };
    const w = window as Window & { Telegram?: { WebApp?: Tg }; TelegramWebviewProxy?: unknown };
    const paint = () => {
      const tg = w.Telegram?.WebApp;
      try { tg?.setHeaderColor?.(panel); tg?.setBackgroundColor?.(bg); tg?.setBottomBarColor?.(panel); } catch { /* старый клиент Telegram не знает этих методов */ }
      // иначе движение пальцем вниз (перетаскивание карточки, питомца) сворачивает окно приложения
      try { tg?.expand?.(); tg?.disableVerticalSwipes?.(); } catch { /* Telegram старше 7.7: жеста отключить нельзя */ }
    };
    if (w.Telegram?.WebApp) return paint();
    // вошедшему по сохранённой сессии скрипт Telegram ещё не загружен; вне Telegram он не нужен
    if (!w.TelegramWebviewProxy && !location.hash.includes("tgWebApp")) return;
    let el = document.querySelector<HTMLScriptElement>("script[data-tg]");
    if (!el) { el = document.createElement("script"); el.src = "https://telegram.org/js/telegram-web-app.js"; el.dataset.tg = "1"; document.head.append(el); }
    el.addEventListener("load", paint);
    return () => el.removeEventListener("load", paint);
  }, [theme]);
  const FAM: Who = { name: T.wholeFamily, color: FAM_COLOR };
  // язык выбирают в боте; страница собрана заранее, поэтому язык документа ставим здесь
  useEffect(() => { document.documentElement.lang = lang; document.title = T.brand; }, [lang, T.brand]);

  // режим живёт в адресе (#cloud), чтобы работали «назад» и ссылка на нужный вид
  useEffect(() => {
    const read = () => { const v = location.hash.slice(1) as View; if (VIEWS.includes(v)) setView(v); };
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
      const r = await fn().catch(() => ({ ok: false, error: T.failed }) as const);
      if (!r.ok) setError(r.error);
    });

  // атрибут меняем сразу в обработчике: облако при пересоздании читает цвета уже новой темы
  const pickTheme = (t: Theme) => { document.documentElement.dataset.theme = t; setThemeState(t); run(() => act.setTheme(t)); };

  function status(w: Wish) {
    if (w.done) return { l: T.st.done, c: "free" };
    if (w.goal) return { l: T.st.goal(w.goal.current, w.goal.target, w.goal.unit), c: "goal" };
    if (w.secret) return { l: T.st.want, c: "free" };
    if (w.pool && w.price) return { l: T.st.pool(Math.round((w.pool / w.price) * 100)), c: "taken" };
    if (w.reservedBy === me.id) return { l: T.st.mine, c: "mine" };
    if (w.reserved) return { l: w.reservedBy ? T.st.gives(byId.get(w.reservedBy)?.name ?? T.someone) : T.st.guestGives, c: "taken" };
    return { l: w.ownerId ? T.st.free : T.st.shared, c: "free" };
  }
  const taken = (w: Wish) => ["taken", "mine"].includes(status(w).c);

  const go = (v: View) => { setView(v); history.replaceState(null, "", "#" + v); };
  const viewBtn = (k: View) => <button key={k} onClick={() => go(k)} aria-pressed={view === k}>{T.views[k]}</button>;
  const avatars = (
    <>
      <button className="av all" onClick={() => setFm("all")} aria-pressed={fm === "all"}>{T.all}</button>
      {members.map((m) => (
        <button key={m.id} className="av" onClick={() => setFm(m.id)} aria-pressed={fm === m.id} style={cvar(m.color)} title={m.name} aria-label={m.name}>{m.name[0]}</button>
      ))}
      <button className="av" onClick={() => setFm("fam")} aria-pressed={fm === "fam"} style={cvar(FAM.color)} title={FAM.name} aria-label={FAM.name}>★</button>
    </>
  );
  const heading = fm === "all" ? T.headAll : fm === "fam" ? T.headShared : T.headOf(byId.get(fm)?.name ?? "");

  return (
    <LangContext value={lang}>
      <meta name="theme-color" content={THEME_BAR[theme]} />
    <div className={"app" + (selected ? " has-detail" : "")}>
      <header className="bar">
        <div className="brand">{T.brand}</div>
        <div className="views" role="group" aria-label={T.viewAria}>{VIEWS.map(viewBtn)}</div>
        <div className="who" role="group" aria-label={T.whoseAria}>{avatars}</div>
        <div className="mwho">{avatars}</div>
        <button className="btn" onClick={() => setModal("family")}>{T.family}</button>
        <button className="btn solid" onClick={() => setModal("add")}>{T.addWish}</button>
      </header>
      <div className="sub">
        <h1>{heading}</h1>
        <span className="cnt">{T.count(shown.length, me.name)}</span>
        <div className="tabs-t">
          {(["all", "thing", "experience", "goal"] as const).map((k) => (
            <button key={k} className="tab" onClick={() => setFk(k)} aria-pressed={fk === k}>{T.kindTabs[k]}</button>
          ))}
        </div>
      </div>

      <section className="stage">
        {view === "cloud" && (
          <>
            <Cloud
              key={theme}
              sel={selected?.id ?? null}
              onSelect={setSel}
              nodes={active.map((w) => ({
                id: w.id, title: w.title, color: owner(w).color, img: w.image, pr: w.priority, on: match(w), taken: taken(w),
                sub: [owner(w).name, w.price ? money(w.price) : "", w.due ? T.by + fmtShort(w.due, lang) : ""].filter(Boolean).join(" · "),
              }))}
            />
            <div className="hint">{T.cloudHint}</div>
          </>
        )}
        {view === "board" && (
          <Board
            wishes={shown}
            color={(w) => w.color ?? owner(w).color}
            onOpen={setSel}
            run={run}
            pet={theme === "cute" && petKind === "flat" ? () => setModal("add") : undefined}
            card={(w) => (
              <>
                <i className={w.kind === "experience" && w.image ? "washi" : "head"} />
                <Paper w={w} color={w.color ?? owner(w).color} foot={<><span>{owner(w).name}{w.due ? " · " + T.by + fmtShort(w.due, lang) : ""}</span><span>{w.price ? money(w.price) : ""}</span></>} />
                {taken(w) && <span className="stamp">{status(w).c === "mine" ? T.stampMine : T.stampTaken}</span>}
              </>
            )}
          />
        )}
        {view === "list" && (
          <div className="listwrap">
            <div className="sortbar">
              {T.sortLabel}
              {(["due", "added", "price"] as Sort[]).map((k) => (
                <button key={k} className="tab" onClick={() => setSort(k)} aria-pressed={sort === k}>{T.sort[k]}</button>
              ))}
            </div>
            <div className="rhead"><span /><span>{T.col.wish}</span><span className="c-kind">{T.col.kind}</span><span className="c-add">{T.col.added}</span><span>{T.col.wantBy}</span><span className="r">{T.col.price}</span><span>{T.col.status}</span></div>
            {wishes.filter(match).sort((a, b) => +a.done - +b.done || compare(sort, a, b)).map((w) => {
              const st = status(w);
              return (
                <button key={w.id} className={"row" + (w.done ? " done" : "")} onClick={() => setSel(w.id)} aria-current={sel === w.id} style={cvar(owner(w).color)}>
                  {w.image ? <img className="th" src={w.image} alt="" loading="lazy" /> : <span className="th note">{w.title[0]}</span>}
                  <span className="c-ttl"><span className="ttl">{w.title}</span><span className="small"><span className="dot" />{owner(w).name}{w.site ? " · " + w.site : ""}</span></span>
                  <span className="c-kind small">{T.kind[w.kind]}</span>
                  <span className="c-add num">{fmtDate(w.added, lang)}</span>
                  <span className="c-due num"><span className="lbl">{T.by}</span>{fmtDate(w.due, lang)}<small>{w.done ? "" : relDays(w.due, today, lang)}</small></span>
                  <span className="c-price num r">{w.price ? money(w.price) : "—"}</span>
                  <span className={"c-st st " + st.c}>{st.l}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {selected && <Detail key={selected.id} w={selected} me={me} owner={owner(selected)} byId={byId} today={today} pending={pending} run={run} close={() => setSel(null)} />}

      <nav className="mtabs" aria-label={T.viewAria}>
        {VIEWS.slice(0, 2).map(viewBtn)}
        <button className="plus" onClick={() => setModal("add")} aria-label={T.addWish}>+</button>
        {viewBtn(VIEWS[2])}
        <button onClick={() => setModal("family")}>{T.family}</button>
      </nav>

      {theme === "cute" && petKind === "3d" && <Pet onAdd={() => setModal("add")} />}
      {modal === "add" && <AddModal close={() => setModal(null)} />}
      {modal === "family" && <FamilyModal me={me} members={members} links={links} theme={theme} pickTheme={pickTheme} petKind={petKind} counts={(id) => active.filter((w) => (id ? w.ownerId === id : !w.ownerId)).length} run={run} close={() => setModal(null)} />}
      {error && <div className="toast" role="alert">{error}</div>}
    </div>
    </LangContext>
  );
}

function compare(sort: Sort, a: Wish, b: Wish) {
  if (sort === "added") return b.added.localeCompare(a.added);
  if (sort === "price") return (b.price ?? 0) - (a.price ?? 0);
  return (a.due ?? "9999").localeCompare(b.due ?? "9999");
}

/** Бумажная карточка: полароид, если есть фото, иначе стикер цвета владельца. */
/**
 * Цвет карточки: базовая палитра, свои сохранённые оттенки и системный выбор любого цвета
 * (на телефоне это круг и ползунки). Пока цвет не выбран, карточка красится в цвет владельца.
 */
function CardColor({ value, fallback, saved, preview, pick, save }: {
  value: string | null; fallback: string; saved: string[];
  preview: (c: string | null) => void; pick: (c: string | null) => void; save: (list: string[]) => void;
}) {
  const { T } = useT();
  const [cur, setCur] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const choose = (c: string | null, wait = 0) => {
    setCur(c); preview(c);
    if (timer.current) clearTimeout(timer.current);
    // системный выбор цвета шлёт значение на каждое движение: сохраняем, когда рука остановилась
    timer.current = setTimeout(() => pick(c), wait);
  };
  const known = cur === null || CARD_COLORS.includes(cur) || saved.includes(cur);
  const dot = (c: string) => (
    <button key={c} type="button" role="radio" aria-checked={cur === c} aria-label={c} style={{ background: c }} onClick={() => choose(c)} />
  );
  return (
    <div className="sec">
      <h3>{T.cardColor}</h3>
      <div className="swatches" role="radiogroup" aria-label={T.cardColor}>
        {CARD_COLORS.map(dot)}
        <label className="any" title={T.anyShade} style={cur && !known ? { background: cur } : undefined} data-on={cur && !known ? "1" : undefined}>
          <input type="color" aria-label={T.anyShade} value={isHex(cur) ? cur : isHex(fallback) ? fallback : "#f2b861"} onChange={(e) => choose(e.target.value.toLowerCase(), 450)} />
        </label>
      </div>
      {saved.length > 0 && <><span className="small">{T.myShades}</span><div className="swatches" role="radiogroup" aria-label={T.myShades}>{saved.map(dot)}</div></>}
      <div className="btns">
        {cur && !known && <button className="btn" onClick={() => save([cur, ...saved].slice(0, 12))}>{T.saveShade}</button>}
        {cur && saved.includes(cur) && <button className="btn" onClick={() => save(saved.filter((c) => c !== cur))}>{T.dropShade}</button>}
        {cur !== null && <button className="btn" onClick={() => choose(null)}>{T.ownerColor}</button>}
      </div>
    </div>
  );
}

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
  const { lang, T } = useT();
  const name = (id: string) => byId.get(id)?.name ?? T.Someone;
  const fam = !w.ownerId;
  const canEdit = w.isMine || fam;
  const send = () => { const t = note.trim(); if (t) { run(() => act.addComment(w.id, t)); setNote(""); } };
  const [tint, setTint] = useState<string | null>(null); // цвет, который выбирают прямо сейчас

  return (
    <aside className="detail">
      <div className="dhead" style={cvar(owner.color)}>
        <span><span className="dot" />{owner.name} · {T.kind[w.kind]}</span>
        <button className="x" onClick={close} aria-label={T.close}>×</button>
      </div>
      <Paper w={w} color={tint ?? w.color ?? owner.color} />
      {w.description && <p>{w.description}</p>}
      <dl className="facts">
        <dt>{T.col.added}</dt><dd>{fmtDate(w.added, lang)}</dd>
        <dt>{T.col.wantBy}</dt><dd>{fmtDate(w.due, lang)}{w.due && !w.done && <small>{relDays(w.due, today, lang)}</small>}</dd>
        {w.price !== null && <><dt>{T.col.price}</dt><dd>{money(w.price)}</dd></>}
        {w.url && <><dt>{T.from}</dt><dd><a href={w.url} target="_blank" rel="noopener noreferrer nofollow">{w.site ?? T.link}</a></dd></>}
      </dl>

      {!w.done && <CardColor key={w.id} value={w.color} fallback={owner.color} saved={me.palette ?? []} preview={setTint} pick={(c) => run(() => act.setWishColor(w.id, c))} save={(list) => run(() => act.savePalette(list))} />}

      {w.done && <div className="sec"><h3>{T.st.done}</h3><span className="small">{T.doneText}</span></div>}

      {!w.done && w.goal && (
        <div className="sec" style={cvar(owner.color)}>
          <h3>{T.goalProgress(w.goal.current, w.goal.target, w.goal.unit)}</h3>
          <div className="meter" style={{ "--w": (w.goal.current / w.goal.target) * 100 + "%" } as CSSProperties}><i /></div>
          <span className="small">{w.cheers ? T.cheers(w.cheers) : T.noCheers}</span>
          <div className="btns">
            {canEdit && <button className="btn solid" disabled={pending} onClick={() => run(() => act.advanceGoal(w.id))}>{T.step}</button>}
            {!w.isMine && <button className="btn" disabled={pending} onClick={() => run(() => act.toggleCheer(w.id))}>{w.iCheer ? T.cheering : T.cheer}</button>}
          </div>
        </div>
      )}

      {w.secret && (
        <div className="sec">
          <h3>{T.secretTitle}</h3>
          <span className="small">{T.secretText}</span>
        </div>
      )}

      {!w.done && !w.goal && !w.secret && (
        <>
          {!fam && (
            <div className="sec">
              <h3>{T.reserveTitle}</h3>
              {w.reservedBy === me.id ? (
                <><span className="small">{T.reservedByMe(owner.name)}</span>
                  <div className="btns"><button className="btn" disabled={pending} onClick={() => run(() => act.unreserveWish(w.id))}>{T.unreserve}</button></div></>
              ) : w.reserved ? (
                <span className="small">{T.alreadyGiving(w.reservedBy ? name(w.reservedBy) : T.guestWho(w.reservedGuest), owner.name)}</span>
              ) : w.pool ? (
                <span className="small">{T.poolBlocks}</span>
              ) : (
                <><span className="small">{T.reserveHint(owner.name)}</span>
                  <div className="btns"><button className="btn solid" disabled={pending} onClick={() => run(() => act.reserveWish(w.id))}>{T.iGive}</button></div></>
              )}
            </div>
          )}
          {w.price !== null && !w.reserved && (w.price >= 200 || !!w.pool || fam) && (
            <div className="sec">
              <h3>{fam ? T.poolFamily : T.poolGift}: {money(w.pool ?? 0)} {T.of} {money(w.price)}</h3>
              <div className="meter" style={{ "--w": Math.min(100, ((w.pool ?? 0) / w.price) * 100) + "%" } as CSSProperties}><i /></div>
              <span className="small">{w.contributions?.length ? w.contributions.map((c) => `${name(c.memberId)} ${money(c.amount)}`).join(" · ") : T.noContrib}</span>
              <div className="btns">
                <button className="btn" disabled={pending} onClick={() => run(() => act.contribute(w.id, 20))}>{T.addAmount("$20")}</button>
                <button className="btn" disabled={pending} onClick={() => run(() => act.contribute(w.id, 100))}>{T.addAmount("$100")}</button>
              </div>
            </div>
          )}
          <div className="sec">
            <h3>{fam ? T.discuss : T.discussSecret}</h3>
            {w.comments?.length ? w.comments.map((c) => (
              <div key={c.id} className="note" style={cvar(byId.get(c.authorId)?.color ?? FAM_COLOR)}><b>{name(c.authorId)}.</b> {c.body}</div>
            )) : <span className="small">{T.discussHint}</span>}
            <div className="inrow">
              <input className="field" value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} maxLength={1000} placeholder={T.writeFamily} aria-label={T.msgAria} />
              <button className="btn" disabled={pending} onClick={send}>{T.send}</button>
            </div>
          </div>
        </>
      )}

      {canEdit && !w.done && (
        <div className="btns">
          <button className="btn" disabled={pending} onClick={() => run(() => act.completeWish(w.id))}>{T.fulfilled}</button>
          <button className="btn" disabled={pending} onClick={() => { run(() => act.archiveWish(w.id)); close(); }}>{T.remove}</button>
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
  const { T } = useT();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = (form: FormData) =>
    start(async () => {
      const r = await act.addWish(form);
      if (r.ok) close(); else setError(r.error);
    });
  return (
    <Modal title={T.newWish} close={close}>
      <p>{T.addIntro}</p>
      <form className="form" action={submit}>
        <label>{T.fTitle}<input className="field" name="title" required maxLength={200} autoFocus /></label>
        <label>{T.fUrl}<input className="field" name="url" inputMode="url" maxLength={2000} placeholder="https://" /></label>
        <div className="two">
          <label>{T.fKind}<select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}><option value="thing">{T.kind.thing}</option><option value="experience">{T.kind.experience}</option><option value="goal">{T.kind.goal}</option></select></label>
          <label>{T.fWhose}<select name="for"><option value="me">{T.fMine}</option><option value="family">{T.fShared}</option></select></label>
        </div>
        <div className="two">
          <label>{T.col.wantBy}<input className="field" type="date" name="due" /></label>
          {kind === "goal" ? (
            <label>{T.fSteps}<input className="field" type="number" name="target" min={1} max={365} defaultValue={10} /></label>
          ) : (
            <label>{T.fPrice}<input className="field" name="price" inputMode="decimal" maxLength={12} /></label>
          )}
        </div>
        {kind === "goal" && <label>{T.fUnit}<input className="field" name="unit" maxLength={30} placeholder={T.unitPh} /></label>}
        {error && <div className="err" role="alert">{error}</div>}
        <div className="btns"><button className="btn solid" disabled={pending}>{T.save}</button><button type="button" className="btn" onClick={close}>{T.cancel}</button></div>
      </form>
    </Modal>
  );
}

function FamilyModal({ me, members, links, theme, pickTheme, petKind, counts, run, close }: {
  petKind: PetKind;
  me: Member; members: Member[]; links: GuestLink[]; theme: Theme; pickTheme: (t: Theme) => void; counts: (id: string | null) => number;
  run: (fn: () => Promise<ActionResult>) => void; close: () => void;
}) {
  const { lang, T } = useT();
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
    <Modal title={T.family} close={close}>
      <div>
        {members.map((m) => (
          <div key={m.id} className="mem"><span className="av" style={cvar(m.color)}>{m.name[0]}</span><b>{m.name}{m.id === me.id ? T.you : ""}<small>{T.role[m.role]}{m.birthday ? T.birthday + fmtShort(m.birthday.replace(/^\d{4}/, "2000"), lang) : ""}</small></b><span className="num">{counts(m.id)}</span></div>
        ))}
        <div className="mem"><span className="av" style={cvar(FAM_COLOR)}>★</span><b>{T.wholeFamily}<small>{T.sharedWishes}</small></b><span className="num">{counts(null)}</span></div>
      </div>

      <h2>{T.guestLink}</h2>
      <p>{T.guestIntro}</p>
      <div className="tabs-t">{[7, 30, 0].map((k) => <button key={k} className="tab" onClick={() => setDays(k)} aria-pressed={days === k}>{T.days(k)}</button>)}</div>
      <label className="check"><input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} /> {T.hidePrices}</label>
      <label className="check"><input type="checkbox" checked={reserve} onChange={(e) => setReserve(e.target.checked)} /> {T.guestsReserve}</label>
      {fresh && (
        <>
          <div className="url">{fresh}</div>
          <p>{T.saveLink}</p>
        </>
      )}
      <div className="btns">
        <button className="btn solid" disabled={pending} onClick={create}>{T.createLink}</button>
        {fresh && <button className="btn" onClick={() => navigator.clipboard?.writeText(fresh).then(() => setCopied(true), () => {})}>{copied ? T.copied : T.copy}</button>}
      </div>
      {links.map((l) => (
        <div key={l.id} className="linkrow">
          <span>{T.linkRow(fmtShort(l.created, lang), l.expires ? fmtShort(l.expires, lang) : null, l.hidePrices, l.allowReserve)}</span>
          <button className="btn small" onClick={() => run(() => act.revokeGuestLink(l.id))}>{T.revoke}</button>
        </div>
      ))}

      <p className="cap" id="thCap">{T.themeCap}</p>
      <div className="themes" role="radiogroup" aria-labelledby="thCap">
        {THEMES.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={theme === k} onClick={() => pickTheme(k)}>
            <i style={{ background: SWATCH[k][0], borderColor: SWATCH[k][1] }} />
            <span>{T.themes[k]}</span>
          </button>
        ))}
      </div>
      {theme === "cute" && (
        <>
          <p className="cap" id="pkCap">{T.pet.kind}</p>
          <div className="themes petkind" role="radiogroup" aria-labelledby="pkCap">
            {(["flat", "3d"] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={petKind === k} onClick={() => setPetKind(k)}><span>{k === "flat" ? T.pet.flat : T.pet.d3}</span></button>
            ))}
          </div>
        </>
      )}
      <p className="cap">{T.langNote}</p>
      <div className="btns"><form action={act.logout} style={{ flex: 1, display: "flex" }}><button className="btn" style={{ flex: 1 }}>{T.logout}</button></form><button className="btn" onClick={close}>{T.close}</button></div>
    </Modal>
  );
}
