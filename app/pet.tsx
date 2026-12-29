"use client";

import { type PointerEvent as RPointerEvent, type RefObject, useEffect, useRef, useState } from "react";
import { useT } from "./lang";

export type PetRect = { id: string; x: number; y: number; w: number; h: number };
type Pt = { x: number; y: number };
type Step =
  | { kind: "walk"; u: number }
  | { kind: "jump" | "fall"; card: string; u: number }
  | { kind: "climb"; card: string; u: number; via: "ladder" | "rope" }
  | { kind: "idle" | "sleep" | "happy" | "eat"; ms: number };
type Act = "pat" | "treat" | "sleep" | "wake";

const M = 16; // отступ от краёв карточки, чтобы не стоять на самом углу
const SPEED = 46; // пикселей в секунду

/**
 * Питомец доски: гуляет по верхним краям карточек, перепрыгивает на соседние, поднимается по лесенке
 * и спускается по верёвочке. Его можно взять и пересадить; по нажатию открывается меню.
 * Положение привязано к карточке, поэтому при перетаскивании карточки он едет вместе с ней.
 */
export default function Pet({ rects, onAdd }: { rects: RefObject<PetRect[]>; onAdd: () => void }) {
  const { T } = useT();
  const el = useRef<HTMLDivElement>(null);
  const prop = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<null | { side: "l" | "c" | "r"; below: boolean; asleep: boolean }>(null);
  const [fx, setFx] = useState<{ key: number; kind: "hearts" | "cookie" } | null>(null);
  const api = useRef<{ act: (a: Act) => void; down: (e: RPointerEvent) => void; move: (e: RPointerEvent) => void; up: (e: RPointerEvent) => void; resume: () => void } | null>(null);

  useEffect(() => {
    const node = el.current!, cork = node.parentElement!, wrap = node.closest<HTMLElement>(".boardwrap");
    const still = matchMedia("(prefers-reduced-motion:reduce)").matches;
    const S = () => node.offsetWidth || 46;
    const s = { card: "", u: 0.5, dir: 1, pos: { x: 0, y: 0 } as Pt, plan: [] as Step[], step: null as Step | null, t0: 0, until: 0, from: { x: 0, y: 0 } as Pt, held: false, paused: false, mode: "idle" };
    const drag = { on: false, px: 0, py: 0, moved: false };

    const all = () => rects.current ?? [];
    const find = (id: string) => all().find((r) => r.id === id);
    const span = (r: PetRect) => Math.max(0, r.w - 2 * M);
    const at = (r: PetRect, u: number): Pt => ({ x: r.x + (span(r) ? M + u * span(r) : r.w / 2), y: r.y });
    const uAt = (r: PetRect, x: number) => (span(r) ? Math.min(1, Math.max(0, (x - r.x - M) / span(r))) : 0.5);
    // какая часть доски сейчас на экране
    const view = () => {
      if (!wrap) return { top: -1e9, bottom: 1e9 };
      const c = cork.getBoundingClientRect(), w = wrap.getBoundingClientRect();
      return { top: w.top - c.top, bottom: w.bottom - c.top - 70 };
    };
    const seen = () => { const v = view(); const list = all().filter((r) => r.y > v.top + 30 && r.y < v.bottom); return list.length ? list : all(); };
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);

    const showProp = (via: "ladder" | "rope" | null, a?: Pt, b?: Pt) => {
      const p = prop.current;
      if (!p) return;
      if (!via || !a || !b) { p.dataset.on = ""; return; }
      p.className = "petprop " + via;
      p.style.left = a.x + "px";
      p.style.top = Math.min(a.y, b.y) - 6 + "px";
      p.style.height = Math.abs(b.y - a.y) + 6 + "px";
      p.dataset.on = "1";
    };

    const relocate = () => {
      const list = seen();
      if (!list.length) return false;
      const r = list[Math.floor(Math.random() * list.length)];
      s.card = r.id; s.u = Math.random(); s.plan = [{ kind: "happy", ms: 700 }]; s.step = null;
      showProp(null);
      return true;
    };

    const travel = (a: PetRect, b: PetRect): Step[] => {
      const lo = Math.max(a.x, b.x) + M, hi = Math.min(a.x + a.w, b.x + b.w) - M;
      if (hi - lo >= 0 && Math.abs(b.y - a.y) > 24) {
        const x = rnd(lo, hi);
        return [{ kind: "walk", u: uAt(a, x) }, { kind: "idle", ms: 350 }, { kind: "climb", card: b.id, u: uAt(b, x), via: b.y > a.y ? "rope" : "ladder" }, { kind: "idle", ms: rnd(600, 1600) }];
      }
      const right = b.x + b.w / 2 > a.x + a.w / 2;
      return [{ kind: "walk", u: right ? 1 : 0 }, { kind: "idle", ms: 300 }, { kind: "jump", card: b.id, u: right ? rnd(0, 0.25) : rnd(0.75, 1) }, { kind: "idle", ms: rnd(600, 1600) }];
    };

    const decide = (r: PetRect): Step[] => {
      if (still) return [{ kind: "idle", ms: 4000 }];
      const v = view();
      if (r.y < v.top - 20 || r.y > v.bottom + 40) { relocate(); return s.plan; } // ушли со страницы прокруткой: перебираемся туда, где смотрят
      const k = Math.random();
      if (k < 0.38) return [{ kind: "walk", u: Math.random() }, { kind: "idle", ms: rnd(900, 2600) }];
      if (k < 0.84) {
        const c = at(r, s.u);
        const near = seen().filter((o) => o.id !== r.id).map((o) => ({ o, d: Math.hypot(o.x + o.w / 2 - c.x, o.y - c.y) })).sort((p, q) => p.d - q.d).slice(0, 4);
        if (near.length) return travel(r, near[Math.floor(Math.random() * near.length)].o);
        return [{ kind: "walk", u: Math.random() }, { kind: "idle", ms: rnd(900, 2600) }]; // идти некуда: гуляем по своей
      }
      if (k < 0.92) return [{ kind: "sleep", ms: rnd(6000, 11000) }];
      return [{ kind: "idle", ms: rnd(1500, 3500) }];
    };

    const begin = (st: Step, now: number) => {
      s.step = st; s.t0 = now; s.from = { ...s.pos };
      if (st.kind === "idle" || st.kind === "sleep" || st.kind === "happy" || st.kind === "eat") s.until = now + st.ms;
      if (st.kind === "jump" || st.kind === "fall" || st.kind === "climb") {
        const b = find(st.card);
        if (!b) { s.step = null; s.plan = []; return; }
        const to = at(b, st.u), d = Math.hypot(to.x - s.from.x, to.y - s.from.y);
        s.until = now + (st.kind === "climb" ? Math.max(700, (d / 58) * 1000) : st.kind === "fall" ? Math.min(700, 220 + d * 1.6) : Math.min(1100, 380 + d * 2.1));
        if (to.x !== s.from.x) s.dir = to.x > s.from.x ? 1 : -1;
        if (st.kind === "climb") showProp(st.via, s.from, to);
      }
    };

    let raf = 0, last = performance.now();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(64, now - last); last = now;
      if (document.hidden) return;
      let r = find(s.card);
      if (!r) { if (!relocate()) { node.style.visibility = "hidden"; return; } r = find(s.card)!; }
      node.style.visibility = "";
      let mode = "idle";
      if (s.held) mode = "held";
      else if (s.paused && (!s.step || s.step.kind === "idle" || s.step.kind === "walk")) { s.pos = at(r, s.u); mode = "idle"; }
      else {
        if (!s.step) { if (!s.plan.length) s.plan = decide(r); const next = s.plan.shift(); if (next) begin(next, now); r = find(s.card) ?? r; }
        const st = s.step;
        if (!st) s.pos = at(r, s.u);
        else if (st.kind === "walk") {
          const w = span(r), goal = st.u;
          if (w < 2 || Math.abs(goal - s.u) * w < 1) { s.u = w < 2 ? s.u : goal; s.step = null; }
          else { s.dir = goal > s.u ? 1 : -1; s.u += (s.dir * SPEED * dt) / 1000 / w; if ((goal - s.u) * s.dir < 0) s.u = goal; mode = "walk"; }
          s.pos = at(r, s.u);
        } else if (st.kind === "jump" || st.kind === "fall" || st.kind === "climb") {
          const b = find(st.card);
          if (!b) { s.step = null; s.plan = []; showProp(null); s.pos = at(r, s.u); }
          else {
            const to = at(b, st.u), p = Math.min(1, (now - s.t0) / (s.until - s.t0));
            if (st.kind === "climb") { s.pos = { x: s.from.x + (to.x - s.from.x) * p, y: s.from.y + (to.y - s.from.y) * p }; mode = st.via === "rope" ? "down" : "up"; }
            else if (st.kind === "fall") { s.pos = { x: s.from.x + (to.x - s.from.x) * p, y: s.from.y + (to.y - s.from.y) * p * p }; mode = "held"; }
            else { const d = Math.hypot(to.x - s.from.x, to.y - s.from.y); s.pos = { x: s.from.x + (to.x - s.from.x) * p, y: s.from.y + (to.y - s.from.y) * p - Math.sin(Math.PI * p) * (34 + d * 0.22) }; mode = "jump"; }
            if (p >= 1) { s.card = st.card; s.u = st.u; s.step = null; showProp(null); if (st.kind === "fall") s.plan.unshift({ kind: "happy", ms: 600 }); }
          }
        } else {
          s.pos = at(r, s.u); mode = st.kind;
          if (now >= s.until) s.step = null;
        }
      }
      s.mode = mode;
      const size = S();
      node.style.transform = `translate3d(${(s.pos.x - size / 2).toFixed(1)}px,${(s.pos.y - size + size * 0.1).toFixed(1)}px,0)`;
      if (node.dataset.mode !== mode) node.dataset.mode = mode;
      const dir = s.dir > 0 ? "r" : "l";
      if (node.dataset.dir !== dir) node.dataset.dir = dir;
    };
    raf = requestAnimationFrame(frame);

    const local = (e: RPointerEvent): Pt => { const c = cork.getBoundingClientRect(); return { x: e.clientX - c.left, y: e.clientY - c.top + S() * 0.45 }; };
    api.current = {
      act(a) {
        s.paused = false; showProp(null);
        if (a === "pat") { s.plan = [{ kind: "happy", ms: 1500 }]; setFx({ key: Date.now(), kind: "hearts" }); }
        if (a === "treat") { s.plan = [{ kind: "eat", ms: 1700 }, { kind: "happy", ms: 1000 }]; setFx({ key: Date.now(), kind: "cookie" }); }
        if (a === "sleep") s.plan = [{ kind: "sleep", ms: 20000 }];
        if (a === "wake") s.plan = [{ kind: "happy", ms: 900 }];
        if (s.step && (s.step.kind === "jump" || s.step.kind === "climb" || s.step.kind === "fall")) return; // закончит движение и займётся
        s.step = null;
      },
      resume() { s.paused = false; },
      down(e) { drag.on = true; drag.moved = false; drag.px = e.clientX; drag.py = e.clientY; node.setPointerCapture(e.pointerId); },
      move(e) {
        if (!drag.on) return;
        if (!drag.moved && Math.hypot(e.clientX - drag.px, e.clientY - drag.py) < 7) return;
        drag.moved = true; s.held = true; s.step = null; s.plan = []; showProp(null); setMenu(null);
        s.pos = local(e);
      },
      up(e) {
        if (!drag.on) return;
        drag.on = false;
        if (!drag.moved) {
          // нажатие: открыть или закрыть меню
          setMenu((m) => {
            if (m) { s.paused = false; return null; }
            s.paused = true;
            const W = cork.clientWidth, v = view();
            return { side: s.pos.x < 120 ? "l" : s.pos.x > W - 120 ? "r" : "c", below: s.pos.y - v.top < S() + 250, asleep: s.mode === "sleep" };
          });
          return;
        }
        // отпустили: падает на ближайшую карточку
        s.held = false;
        const p = local(e);
        let best: PetRect | null = null, bd = Infinity;
        for (const r of all()) { const x = Math.min(r.x + r.w - M, Math.max(r.x + M, p.x)); const d = Math.hypot(x - p.x, (r.y - p.y) * (r.y < p.y ? 1.6 : 1)); if (d < bd) { bd = d; best = r; } }
        if (!best) return;
        s.pos = p;
        begin({ kind: "fall", card: best.id, u: uAt(best, p.x) }, performance.now());
      },
    };
    return () => { cancelAnimationFrame(raf); api.current = null; };
  }, [rects]);

  const close = () => { setMenu(null); api.current?.resume(); };
  const act = (a: Act) => { setMenu(null); api.current?.act(a); };

  return (
    <>
      <div ref={prop} className="petprop" aria-hidden />
      <div
        ref={el}
        className="pet"
        data-mode="idle"
        data-dir="r"
        style={{ visibility: "hidden" }}
        onPointerDown={(e) => { e.stopPropagation(); if ((e.target as HTMLElement).closest(".petmenu")) return; api.current?.down(e); }}
        onPointerMove={(e) => api.current?.move(e)}
        onPointerUp={(e) => { if ((e.target as HTMLElement).closest(".petmenu")) return; api.current?.up(e); }}
        onPointerCancel={(e) => api.current?.up(e)}
        onClick={(e) => e.stopPropagation()}
      >
        <button className="petbody" aria-label={T.pet.name} aria-haspopup="menu" aria-expanded={!!menu} onKeyDown={(e) => { if (e.key === "Escape") close(); }}>
          <svg viewBox="0 0 48 48" aria-hidden>
            <g className="p-flip">
              <circle className="p-tail" cx="11.5" cy="38" r="3.8" />
              <ellipse className="p-leg p-leg1" cx="19" cy="43.6" rx="4.2" ry="3" />
              <ellipse className="p-leg p-leg2" cx="29" cy="43.6" rx="4.2" ry="3" />
              <g className="p-bob">
                <ellipse className="p-fur" cx="24" cy="37" rx="10.5" ry="7.6" />
                <ellipse className="p-arm p-arm1" cx="14.6" cy="36.6" rx="3" ry="3.8" />
                <ellipse className="p-arm p-arm2" cx="33.4" cy="36.6" rx="3" ry="3.8" />
                <path className="p-collar" d="M15.5 32.4q8.5 3.6 17 0" />
                <path className="p-tag" d="M24 37.6c-2.6-1.7-2.4-4 -.9-4 .5 0 .8.3.9.6.1-.3.4-.6.9-.6 1.5 0 1.7 2.3-.9 4z" />
                <ellipse className="p-ear p-ear1" cx="6.8" cy="24.5" rx="4.6" ry="8.2" transform="rotate(14 6.8 24.5)" />
                <ellipse className="p-ear p-ear2" cx="41.2" cy="24.5" rx="4.6" ry="8.2" transform="rotate(-14 41.2 24.5)" />
                <ellipse className="p-fur" cx="24" cy="20.5" rx="17.2" ry="14.2" />
                <path className="p-tuft" d="M21 7.2q3-3.4 5 .2" />
                <ellipse className="p-cheek" cx="12.8" cy="25.8" rx="3.4" ry="2.1" />
                <ellipse className="p-cheek" cx="35.2" cy="25.8" rx="3.4" ry="2.1" />
                <g className="p-open"><ellipse cx="17.6" cy="21.4" rx="1.8" ry="2.3" /><ellipse cx="30.4" cy="21.4" rx="1.8" ry="2.3" /></g>
                <g className="p-shut"><path d="M15.3 21.8q2.3 2 4.6 0" /><path d="M28.1 21.8q2.3 2 4.6 0" /></g>
                <path className="p-mouth" d="M21.7 24.8q1.150 1.5 2.3 0 1.150 1.5 2.3 0" />
              </g>
            </g>
          </svg>
        </button>
        {fx && (
          <span key={fx.key} className={"petfx " + fx.kind} aria-hidden onAnimationEnd={(e) => { if (e.target === e.currentTarget) setFx(null); }}>
            {fx.kind === "hearts" ? <><i>♥</i><i>♥</i><i>♥</i></> : <i>🍪</i>}
          </span>
        )}
        {menu && (
          <div className={"petmenu " + menu.side + (menu.below ? " below" : "")} role="menu">
            <button role="menuitem" className="main" onClick={() => { close(); onAdd(); }}>{T.pet.add}</button>
            <button role="menuitem" onClick={() => act("pat")}>{T.pet.pat}</button>
            <button role="menuitem" onClick={() => act("treat")}>{T.pet.treat}</button>
            <button role="menuitem" onClick={() => act(menu.asleep ? "wake" : "sleep")}>{menu.asleep ? T.pet.wake : T.pet.sleep}</button>
          </div>
        )}
      </div>
    </>
  );
}
