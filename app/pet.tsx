"use client";

import { type PointerEvent as RPointerEvent, useEffect, useRef, useState } from "react";
import { useT } from "./lang";

/** Опора: верхний край элемента страницы. Без элемента — пол, нижний край окна. */
type Plat = { el: Element | null; box: Element | null };
type R = { x: number; y: number; w: number };
type Pt = { x: number; y: number };
type Step =
  | { kind: "walk"; u: number; fast?: boolean }
  | { kind: "do"; run: () => void }
  | { kind: "paw" | "bark" | "spin" | "flip"; ms: number }
  | { kind: "jump" | "fall"; to: Plat; u: number }
  | { kind: "climb"; to: Plat; u: number; via: "ladder" | "rope"; from: Plat; fromU: number }
  | { kind: "idle" | "sit" | "sleep" | "happy" | "eat"; ms: number }
  | { kind: "hide"; ms: number; u2: number };
type Trick = "sit" | "paw" | "bark" | "spin" | "flip" | "fetch";
type Act = "pat" | "treat" | "sleep" | "wake" | Trick;
const TRICKS: Trick[] = ["sit", "paw", "bark", "spin", "flip", "fetch"];
type Menu = { x: number; y: number; below: boolean; asleep: boolean; tricks?: boolean };

const SIZE = 150; // холст питомца, пикселей
const FOOT = 107; // где на холсте подошвы
const M = 20; // отступ от краёв опоры
const SPEED = 52; // пикселей в секунду
const DUCK = 74; // на сколько опускается, прячась за карточкой

/**
 * Трёхмерный питомец. Окно приложения для него — сцена: он ходит по верхним краям карточек, кнопок
 * и окон и по нижнему краю экрана, перепрыгивает между ними, лазает по лесенке и верёвочке, прячется
 * за карточками и выглядывает. Его можно взять и пересадить: посидит, потом пойдёт гулять дальше.
 */
export default function Pet({ onAdd }: { onAdd: () => void }) {
  const { T } = useT();
  const el = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const prop = useRef<HTMLDivElement>(null);
  const boneEl = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [fx, setFx] = useState<{ key: number; kind: "hearts" | "cookie" | "bark" } | null>(null);
  const api = useRef<{ act: (a: Act) => void; down: (e: RPointerEvent) => void; move: (e: RPointerEvent) => void; up: (e: RPointerEvent) => void; resume: () => void } | null>(null);

  useEffect(() => {
    const node = el.current!, cv = canvas.current!;
    let dead = false, raf = 0, stop = () => {};

    const FLOOR: Plat = { el: null, box: null };
    const floorY = () => { const r = document.querySelector(".mtabs")?.getBoundingClientRect(); return r && r.height > 0 ? r.top : innerHeight; }; // нижняя панель на телефоне: ходим по её верхнему краю
    const rect = (p: Plat): R => {
      if (!p.el) return { x: 6, y: floorY(), w: innerWidth - 12 };
      const r = p.el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width };
    };
    const usable = (p: Plat) => {
      if (!p.el) return true;
      if (!p.el.isConnected) return false;
      const r = rect(p);
      if (r.w < 44 || r.y < 76 || r.y > floorY() - 34 || r.x + r.w < 30 || r.x > innerWidth - 30) return false;
      if (p.box) { const b = p.box.getBoundingClientRect(); if (r.y < b.top - 2 || r.y > b.bottom - 6) return false; } // верхний край виден в прокручиваемой области; верхний ряд карточек тоже годится
      return true;
    };
    /** Всё, на чём сейчас можно стоять. */
    const collect = (): Plat[] => {
      const out: Plat[] = [FLOOR];
      const add = (sel: string, box?: string) => document.querySelectorAll(sel).forEach((e) => out.push({ el: e, box: box ? e.closest(box) : null }));
      if (document.querySelector(".shade")) add(".modal"); // открыто окно: карточки под затемнением не в счёт
      else { add(".cork.free .pin", ".boardwrap"); add(".listwrap .row .th", ".listwrap"); add(".boardtools .btn"); if (innerWidth <= 860) add(".detail"); }
      return out.filter(usable);
    };
    const span = (r: R) => Math.max(0, r.w - 2 * M);
    const at = (r: R, u: number): Pt => ({ x: r.x + (span(r) ? M + u * span(r) : r.w / 2), y: r.y });
    const uAt = (r: R, x: number) => (span(r) ? Math.min(1, Math.max(0, (x - r.x - M) / span(r))) : 0.5);
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const same = (a: Plat, b: Plat) => a.el === b.el;

    const s = {
      plat: FLOOR, u: 0.5, dir: 1, pos: { x: innerWidth / 2, y: floorY() } as Pt, plan: [] as Step[], step: null as Step | null,
      t0: 0, until: 0, from: { x: 0, y: 0 } as Pt, held: false, paused: false, mode: "idle", sitUntil: 0, off: 0, clip: false, air: 0, land: 0, swing: 0, shifted: false, lift: 0, bone: false,
    };
    const drag = { on: false, px: 0, py: 0, moved: false, lx: 0 };

    const showProp = (via: "ladder" | "rope" | null, a?: Pt, b?: Pt) => {
      const p = prop.current;
      if (!p) return;
      if (!via || !a || !b) { p.dataset.on = ""; return; }
      p.className = "pet3prop " + via;
      p.style.left = (via === "rope" ? b.x : (a.x + b.x) / 2) + "px";
      p.style.top = Math.min(a.y, b.y) - 8 + "px";
      p.style.height = Math.abs(b.y - a.y) + 8 + "px";
      p.dataset.on = "1";
    };

    const travel = (b: Plat): Step[] => {
      const ra = rect(s.plat), rb = rect(b);
      const lo = Math.max(ra.x, rb.x) + M, hi = Math.min(ra.x + ra.w, rb.x + rb.w) - M;
      if (hi - lo >= 0 && Math.abs(rb.y - ra.y) > 30) {
        // пол широкий: чтобы не идти через весь экран, берём место поближе
        const x = Math.min(hi, Math.max(lo, s.pos.x + rnd(-90, 90)));
        return [{ kind: "walk", u: uAt(ra, x) }, { kind: "idle", ms: 350 }, { kind: "climb", to: b, u: uAt(rb, x), via: rb.y > ra.y ? "rope" : "ladder", from: s.plat, fromU: uAt(ra, x) }, { kind: "idle", ms: rnd(700, 1800) }];
      }
      const right = rb.x + rb.w / 2 > ra.x + ra.w / 2;
      return [{ kind: "walk", u: right ? 1 : 0 }, { kind: "idle", ms: 280 }, { kind: "jump", to: b, u: right ? rnd(0, 0.25) : rnd(0.75, 1) }, { kind: "idle", ms: rnd(700, 1800) }];
    };
    const nearest = (n: number) => {
      const c = s.pos;
      return collect().filter((p) => !same(p, s.plat)).map((p) => { const r = rect(p), x = Math.min(r.x + r.w - M, Math.max(r.x + M, c.x)); return { p, d: Math.hypot(x - c.x, r.y - c.y) }; }).sort((a, b) => a.d - b.d).slice(0, n);
    };
    const stroll = (r: R): Step[] => {
      // по полу гуляем недалеко, иначе уйдёт через весь экран
      const u = span(r) > 500 ? Math.min(1, Math.max(0, s.u + rnd(-260, 260) / span(r))) : Math.random();
      return [{ kind: "walk", u }, { kind: "idle", ms: rnd(900, 2600) }];
    };
    const decide = (r: R, now: number): Step[] => {
      if (s.sitUntil > now) return [{ kind: "sit", ms: s.sitUntil - now }];
      const k = Math.random();
      if (k < 0.28) return stroll(r);
      if (k < 0.7) { const near = nearest(5); if (near.length) return travel(near[Math.floor(Math.random() * near.length)].p); return stroll(r); }
      if (k < 0.82 && s.plat.el?.classList.contains("pin") && r.w >= 100) return [{ kind: "hide", ms: 5800, u2: Math.random() }, { kind: "happy", ms: 700 }];
      if (k < 0.9) return [{ kind: "sit", ms: rnd(3000, 6000) }];
      if (k < 0.95) return [{ kind: "sleep", ms: rnd(6000, 10000) }];
      return stroll(r);
    };
    const begin = (st: Step, now: number) => {
      if (st.kind === "do") { st.run(); s.step = null; return; }
      s.step = st; s.t0 = now; s.from = { ...s.pos }; s.shifted = false;
      if ("ms" in st) s.until = now + st.ms;
      if (st.kind === "jump" || st.kind === "fall" || st.kind === "climb") {
        if (!usable(st.to)) { s.step = null; s.plan = []; return; }
        const to = at(rect(st.to), st.u), d = Math.hypot(to.x - s.from.x, to.y - s.from.y);
        s.until = now + (st.kind === "climb" ? Math.max(800, (d / 62) * 1000) : st.kind === "fall" ? Math.min(650, 200 + d * 1.5) : Math.min(1100, 380 + d * 2.1));
        if (Math.abs(to.x - s.from.x) > 2) s.dir = to.x > s.from.x ? 1 : -1;
      }
    };
    const ease = (x: number) => { const v = Math.min(1, Math.max(0, x)); return v * v * (3 - 2 * v); };

    void (async () => {
      let THREE: typeof import("three"), build: typeof import("./pet-model").buildPet;
      try { [THREE, { buildPet: build }] = await Promise.all([import("three"), import("./pet-model")]); } catch { return; }
      if (dead) return;
      let renderer: import("three").WebGLRenderer;
      try { renderer = new THREE.WebGLRenderer({ canvas: cv, alpha: true, antialias: true }); } catch { node.style.display = "none"; return; } // нет WebGL: живём без питомца
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
      renderer.setSize(SIZE, SIZE, false);
      const scene = new THREE.Scene(), half = 1.17;
      const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, 20);
      cam.position.set(0, 1.2, 4.95); cam.lookAt(0, 0.5, 0);
      scene.add(new THREE.AmbientLight(0xfff1f5, 1.5));
      const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(-1.5, 3, 2.5); scene.add(sun);
      const pet = build(THREE); scene.add(pet.root);

      let last = performance.now();
      const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        const dt = Math.min(0.064, (now - last) / 1000); last = now;
        if (document.hidden) return;
        let mode = "idle", yaw = 0;
        s.land = Math.max(0, s.land - dt * 5); s.lift = 0;
        if (s.held) { mode = "held"; s.off = 0; s.clip = false; }
        else {
          // опора пропала или уехала за край: спрыгиваем на ближайшую видимую
          const moving = s.step && (s.step.kind === "jump" || s.step.kind === "fall" || s.step.kind === "climb");
          if (!moving && !usable(s.plat)) {
            const near = nearest(1)[0]?.p ?? FLOOR, r = rect(near);
            s.off = 0; s.clip = false; s.plan = []; showProp(null);
            begin({ kind: "jump", to: near, u: uAt(r, s.pos.x) }, now);
          }
          let r = rect(s.plat);
          if (!s.step && !s.paused) { if (!s.plan.length) s.plan = decide(r, now); const next = s.plan.shift(); if (next) begin(next, now); r = rect(s.plat); }
          const st = s.step;
          if (!st) { s.pos = at(r, s.u); mode = s.paused ? "wait" : "idle"; }
          else if (st.kind === "walk") {
            const w = span(r), goal = st.u;
            if (s.paused) { mode = "wait"; }
            else if (w < 2 || Math.abs(goal - s.u) * w < 1) { s.u = w < 2 ? s.u : goal; s.step = null; }
            else { s.dir = goal > s.u ? 1 : -1; s.u += (s.dir * SPEED * (st.fast ? 2.5 : 1) * dt) / w; if ((goal - s.u) * s.dir < 0) s.u = goal; mode = st.fast ? "run" : "walk"; yaw = s.dir * 1.15; }
            s.pos = at(r, s.u);
          } else if (st.kind === "jump" || st.kind === "fall" || st.kind === "climb") {
            if (!st.to.el?.isConnected && st.to.el) { s.step = null; s.plan = []; showProp(null); s.plat = FLOOR; s.u = uAt(rect(FLOOR), s.pos.x); }
            else {
              const to = at(rect(st.to), st.u), p = Math.min(1, (now - s.t0) / (s.until - s.t0));
              if (st.kind === "climb") {
                const a = st.from.el && !st.from.el.isConnected ? s.from : at(rect(st.from), st.fromU);
                s.pos = { x: a.x + (to.x - a.x) * p, y: a.y + (to.y - a.y) * p }; mode = st.via === "rope" ? "down" : "up"; yaw = st.via === "rope" ? 0 : Math.PI;
                showProp(st.via, a, to);
              } else if (st.kind === "fall") { s.pos = { x: s.from.x + (to.x - s.from.x) * p, y: s.from.y + (to.y - s.from.y) * p * p }; mode = "fall"; s.air = p; }
              else { const d = Math.hypot(to.x - s.from.x, to.y - s.from.y); s.pos = { x: s.from.x + (to.x - s.from.x) * p, y: s.from.y + (to.y - s.from.y) * p - Math.sin(Math.PI * p) * (36 + d * 0.22) }; mode = "jump"; s.air = p; yaw = s.dir * 0.95; }
              if (p >= 1) { s.plat = st.to; s.u = st.u; s.step = null; showProp(null); if (st.kind !== "climb") s.land = 1; }
            }
          } else if (st.kind === "hide") {
            // прячется за карточкой: опускается за её верхний край, выглядывает, перебегает и выглядывает снова
            const e = now - s.t0; s.clip = true;
            if (e < 500) { s.off = ease(e / 500) * DUCK; mode = "jump"; s.air = 0.5; yaw = Math.PI; }
            else if (e < 1300) { s.off = DUCK; mode = "idle"; }
            else if (e < 2900) { s.off = DUCK - ease((e - 1300) / 260) * DUCK * 0.56; mode = "peek"; }
            else if (e < 3500) { s.off = DUCK * 0.44 + ease((e - 2900) / 220) * DUCK * 0.56; mode = "idle"; if (e > 3150 && !s.shifted) { s.u = st.u2; s.shifted = true; } }
            else if (e < 5200) { s.off = DUCK - ease((e - 3500) / 260) * DUCK * 0.6; mode = "peek"; }
            else { s.off = DUCK * 0.4 * (1 - ease((e - 5200) / 600)); mode = "jump"; s.air = 0.3; }
            s.pos = at(r, s.u);
            if (now >= s.until) { s.step = null; s.off = 0; s.clip = false; s.land = 0.6; }
          } else if (st.kind !== "do") {
            s.pos = at(r, s.u); mode = st.kind;
            if (st.kind === "flip") { const p = Math.min(1, (now - s.t0) / (s.until - s.t0)); s.air = p; s.lift = Math.sin(Math.PI * p) * 46; yaw = s.dir * 1.15; }
            if (st.kind === "paw") yaw = 0.35;
            if (now >= s.until) { s.step = null; if (st.kind === "flip") s.land = 1; }
          }
        }
        s.mode = mode;
        s.swing *= 0.9;
        // положение на экране и обрезка: за краем карточки и за границей прокручиваемой области
        const left = s.pos.x - SIZE / 2, top = s.pos.y + s.off - s.lift - FOOT;
        node.style.transform = `translate3d(${left.toFixed(1)}px,${top.toFixed(1)}px,0)`;
        const ct = 0; let cb = 0;
        const riding = !s.held && s.plat.box && !(s.step && (s.step.kind === "jump" || s.step.kind === "fall" || s.step.kind === "climb"));
        if (riding) { const b = s.plat.box!.getBoundingClientRect(); cb = Math.max(0, top + SIZE - b.bottom); } // сверху не обрезаем: на верхнем ряду голова заходит на шапку доски
        if (s.clip) cb = Math.max(cb, SIZE - (FOOT - s.off) + 1);
        const clip = ct || cb ? `inset(${ct.toFixed(0)}px 0 ${cb.toFixed(0)}px 0)` : "";
        if (node.style.clipPath !== clip) node.style.clipPath = clip;
        if (node.dataset.mode !== mode) node.dataset.mode = mode;
        const on = s.plat.el ? (s.plat.el.classList.contains("pin") ? "card" : "ui") : "floor";
        if (node.dataset.on !== on) node.dataset.on = on;
        const ground = !s.held && !s.clip && mode !== "jump" && mode !== "fall" && mode !== "up" && mode !== "down" && mode !== "flip" ? "1" : "";
        if (node.dataset.ground !== ground) node.dataset.ground = ground;
        if (node.style.visibility) node.style.visibility = "";
        pet.pose({ mode, t: now / 1000, yaw, air: s.air, swing: s.swing, land: s.land, bone: s.bone, dir: s.dir }, dt);
        renderer.render(scene, cam);
      };
      raf = requestAnimationFrame(frame);

      api.current = {
        act(a) {
          s.paused = false; s.sitUntil = 0;
          if (a === "pat") { s.plan = [{ kind: "happy", ms: 1500 }]; pet.twirl(); setFx({ key: Date.now(), kind: "hearts" }); }
          if (a === "treat") { s.plan = [{ kind: "eat", ms: 1700 }, { kind: "happy", ms: 1000 }]; setFx({ key: Date.now(), kind: "cookie" }); }
          if (a === "sleep") s.plan = [{ kind: "sleep", ms: 20000 }];
          if (a === "wake") { s.plan = [{ kind: "happy", ms: 900 }]; pet.twirl(); }
          const bn = boneEl.current;
          s.bone = false; if (bn) bn.dataset.on = "";
          if (a === "sit") s.plan = [{ kind: "sit", ms: 3200 }, { kind: "happy", ms: 700 }];
          if (a === "paw") s.plan = [{ kind: "sit", ms: 500 }, { kind: "paw", ms: 2400 }, { kind: "happy", ms: 700 }];
          if (a === "bark") s.plan = [{ kind: "do", run: () => setFx({ key: Date.now(), kind: "bark" }) }, { kind: "bark", ms: 1500 }];
          if (a === "spin") s.plan = [{ kind: "spin", ms: 1500 }, { kind: "happy", ms: 700 }];
          if (a === "flip") s.plan = [{ kind: "sit", ms: 350 }, { kind: "flip", ms: 800 }, { kind: "happy", ms: 800 }];
          if (a === "fetch" && bn) {
            // косточка летит вдоль опоры; пёс бежит за ней, несёт в зубах обратно и кладёт
            const r = rect(s.plat), w = Math.max(1, span(r)), reach = Math.min(1, 230 / w);
            const home = s.u, far = home + reach <= 1 ? (home - reach >= 0 && Math.random() < 0.5 ? home - reach : home + reach) : Math.max(0, home - reach);
            const from = at(r, home), to = at(r, far);
            bn.style.transition = "none"; bn.style.left = from.x + "px"; bn.style.top = from.y - 62 + "px"; bn.dataset.on = "fly";
            void bn.offsetWidth; // стартовое место должно примениться до начала полёта
            bn.style.transition = ""; bn.style.left = to.x + "px"; bn.style.top = to.y - 10 + "px";
            s.plan = [
              { kind: "idle", ms: 650 }, { kind: "walk", u: far, fast: true },
              { kind: "do", run: () => { bn.dataset.on = ""; s.bone = true; } }, { kind: "idle", ms: 300 },
              { kind: "walk", u: home, fast: true },
              { kind: "do", run: () => { s.bone = false; const d = at(rect(s.plat), s.u); bn.style.transition = "none"; bn.style.left = d.x + s.dir * 34 + "px"; bn.style.top = d.y - 10 + "px"; bn.dataset.on = "lie"; setTimeout(() => { bn.dataset.on = ""; }, 2600); } },
              { kind: "happy", ms: 1400 },
            ];
          }
          if (s.step && (s.step.kind === "jump" || s.step.kind === "climb" || s.step.kind === "fall")) return; // сначала закончит движение
          s.step = null; s.off = 0; s.clip = false;
        },
        resume() { s.paused = false; },
        down(e) { drag.on = true; drag.moved = false; drag.px = drag.lx = e.clientX; drag.py = e.clientY; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); },
        move(e) {
          if (!drag.on) return;
          if (!drag.moved && Math.hypot(e.clientX - drag.px, e.clientY - drag.py) < 7) return;
          drag.moved = true; s.held = true; s.step = null; s.plan = []; showProp(null); setMenu(null);
          s.swing = Math.max(-1, Math.min(1, s.swing + (e.clientX - drag.lx) / 26)); drag.lx = e.clientX;
          s.pos = { x: e.clientX, y: e.clientY + 34 };
        },
        up(e) {
          if (!drag.on) return;
          drag.on = false;
          if (!drag.moved) {
            setMenu((m) => {
              if (m) { s.paused = false; return null; }
              s.paused = true;
              return { x: Math.min(innerWidth - 116, Math.max(116, s.pos.x)), y: s.pos.y + s.off, below: s.pos.y + s.off < 330, asleep: s.mode === "sleep" };
            });
            return;
          }
          // отпустили: садится на то, над чем или на чём его отпустили, и какое-то время сидит там
          s.held = false;
          const p = { x: e.clientX, y: e.clientY + 34 };
          let best: Plat = FLOOR, by = Infinity;
          for (const pl of collect()) {
            const r = rect(pl);
            if (p.x < r.x || p.x > r.x + r.w) continue;
            const inside = pl.el && pl !== FLOOR ? pl.el.getBoundingClientRect().bottom > p.y - 34 && r.y <= p.y : false;
            const y = inside ? -1 : r.y >= p.y - 24 ? r.y : Infinity; // на которую опустили — она; иначе первая поверхность ниже
            if (y < by) { by = y; best = pl; }
          }
          s.pos = p; s.sitUntil = performance.now() + rnd(14000, 20000);
          begin({ kind: "fall", to: best, u: uAt(rect(best), p.x) }, performance.now());
        },
      };
      stop = () => { renderer.dispose(); };
    })();

    return () => { dead = true; cancelAnimationFrame(raf); api.current = null; stop(); };
  }, []);

  // меню закрывается нажатием мимо
  useEffect(() => {
    if (!menu) return;
    const off = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest(".pet3menu,.pethit")) { setMenu(null); api.current?.resume(); } };
    document.addEventListener("pointerdown", off);
    return () => document.removeEventListener("pointerdown", off);
  }, [menu]);

  const close = () => { setMenu(null); api.current?.resume(); };
  const act = (a: Act) => { setMenu(null); api.current?.act(a); };

  return (
    <>
      <div ref={prop} className="pet3prop" aria-hidden />
      <div ref={boneEl} className="pet3bone" aria-hidden>🦴</div>
      <div ref={el} className="pet3" data-mode="idle" style={{ visibility: "hidden" }}>
        <i className="petshadow" aria-hidden />
        <canvas ref={canvas} width={SIZE} height={SIZE} aria-hidden />
        <button
          className="pethit"
          aria-label={T.pet.name}
          aria-haspopup="menu"
          aria-expanded={!!menu}
          onPointerDown={(e) => { e.stopPropagation(); api.current?.down(e); }}
          onPointerMove={(e) => api.current?.move(e)}
          onPointerUp={(e) => api.current?.up(e)}
          onPointerCancel={(e) => api.current?.up(e)}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => { if (e.key === "Escape") close(); }}
        />
        {fx && (
          <span key={fx.key} className={"pet3fx " + fx.kind} aria-hidden onAnimationEnd={(e) => { if (e.target === e.currentTarget) setFx(null); }}>
            {fx.kind === "hearts" ? <><i>♥</i><i>♥</i><i>♥</i></> : fx.kind === "bark" ? <><i>{T.pet.woof}</i><i>{T.pet.woof}</i><i>{T.pet.woof}</i></> : <i>🍪</i>}
          </span>
        )}
      </div>
      {menu && (
        <div className={"pet3menu" + (menu.below ? " below" : "")} role="menu" style={{ left: menu.x, top: menu.y }}>
          {menu.tricks ? (
            <>
              <button role="menuitem" className="back" onClick={() => setMenu({ ...menu, tricks: false })}>{T.pet.back}</button>
              <div className="tricks">{TRICKS.map((k) => <button key={k} role="menuitem" onClick={() => act(k)}>{T.pet.tricks[k]}</button>)}</div>
            </>
          ) : (
            <>
              <button role="menuitem" className="main" onClick={() => { close(); onAdd(); }}>{T.pet.add}</button>
              <button role="menuitem" onClick={() => setMenu({ ...menu, tricks: true })}>{T.pet.commands}</button>
              <button role="menuitem" onClick={() => act("pat")}>{T.pet.pat}</button>
              <button role="menuitem" onClick={() => act("treat")}>{T.pet.treat}</button>
              <button role="menuitem" onClick={() => act(menu.asleep ? "wake" : "sleep")}>{menu.asleep ? T.pet.wake : T.pet.sleep}</button>
            </>
          )}
        </div>
      )}
    </>
  );
}
