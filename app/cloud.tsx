"use client";

import { useEffect, useRef } from "react";
import { useT } from "./lang";
import { hash } from "@/lib/format";

export type CloudNode = {
  id: string;
  title: string;
  sub: string;
  color: string;
  img: string | null;
  pr: number;
  on: boolean; // проходит ли текущие фильтры
  taken: boolean;
};

type Vec = [number, number, number];
type Proj = { n: CloudNode; z: number; x: number; y: number; r: number };

const mul = (a: number[], b: number[]) =>
  [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]));
const ap = (m: number[], v: Vec): Vec => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
function axis(x: number, y: number, z: number, t: number) {
  const c = Math.cos(t), s = Math.sin(t), k = 1 - c;
  return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k];
}
/** Точка на сфере для i-го желания из n: равномерная спираль с небольшим разбросом по радиусу. */
function spot(i: number, count: number): Vec {
  const n = [29, 53, 97, 199, 397].find((p) => p >= count) ?? 797;
  const s = (i * 11) % n, y = 1 - (2 * (s + 0.5)) / n, r = Math.sqrt(1 - y * y), a = s * 2.399963, k = 0.72 + ((i * 37) % 10) / 36;
  return [Math.cos(a) * r * k, y * k * 0.92, Math.sin(a) * r * k];
}
function wrap(t: string, max: number) {
  const out: string[] = [];
  let l = "";
  for (const w of t.split(" ")) {
    if ((l + " " + w).trim().length > max && l) { out.push(l); l = w; } else l = (l + " " + w).trim();
  }
  out.push(l);
  return out.slice(0, 3);
}

/** Вращаемое облако желаний на canvas. Тянем — крутится, нажимаем на фото — выбирается и доворачивается к зрителю. */
export default function Cloud({ nodes, sel, onSelect }: { nodes: CloudNode[]; sel: string | null; onSelect: (id: string | null) => void }) {
  const { T } = useT();
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef({ nodes, sel, onSelect, focus: null as string | null });

  useEffect(() => {
    const focus = sel !== live.current.sel ? sel : live.current.focus;
    live.current = { nodes, sel, onSelect, focus };
  });

  useEffect(() => {
    const cv = ref.current!;
    const cx = cv.getContext("2d")!;
    const css = getComputedStyle(cv);
    const fHand = css.getPropertyValue("--f-hand") || "cursive";
    const fUi = css.getPropertyValue("--f-ui") || "sans-serif";
    const fMono = css.getPropertyValue("--f-mono") || "monospace";
    // цвета темы; облако пересоздаётся при её смене
    const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
    const INK = v("--ink", "#f3ebdd"), MUTE = v("--mute", "#a59a8c"), LAMP = v("--lamp", "#f2b861"), EMPTY = v("--panel-2", "#2a231b"), BG = v("--bg", "#14110e"), DUST = v("--dust", "#ffe6bd");
    const still = matchMedia("(prefers-reduced-motion:reduce)").matches;
    const SPIN = still ? 0 : 0.0022;
    const pics = new Map<string, HTMLImageElement>();
    const dust = Array.from({ length: 380 }, (_, i) => {
      const u = Math.random() * 2 - 1, a = Math.random() * 6.283, r = Math.sqrt(1 - u * u), k = 0.3 + Math.random() * 1.2;
      return { p: [Math.cos(a) * r * k, u * k, Math.sin(a) * r * k] as Vec, s: 0.6 + Math.random() * 1.3, c: i % 3 ? DUST : LAMP };
    });
    // В теме с сакурой облако — крона дерева: ветки, цветы, а при вращении осыпаются лепестки.
    const TREE = document.documentElement.dataset.theme === "cute";
    const sprite = (size: number, draw: (c: CanvasRenderingContext2D, r: number) => void) => {
      const c = document.createElement("canvas"); c.width = c.height = size * 2;
      const g = c.getContext("2d")!; g.translate(size, size); draw(g, size); return c;
    };
    const petalPath = (g: CanvasRenderingContext2D, r: number) => {
      g.beginPath(); g.moveTo(0, 0);
      g.bezierCurveTo(-r * 0.62, -r * 0.35, -r * 0.6, -r * 0.95, -r * 0.16, -r); g.lineTo(0, -r * 0.84); g.lineTo(r * 0.16, -r);
      g.bezierCurveTo(r * 0.6, -r * 0.95, r * 0.62, -r * 0.35, 0, 0); g.fill();
    };
    const PINK = ["#f8a8c6", "#fbc9dc", "#f592b8", "#fde0ea", "#f7b5cf"];
    const flowers = TREE ? PINK.map((col) => sprite(24, (g, r) => { g.fillStyle = col; for (let k = 0; k < 5; k++) { g.rotate((Math.PI * 2) / 5); petalPath(g, r * 0.96); } g.fillStyle = "#fff3c9"; g.beginPath(); g.arc(0, 0, r * 0.14, 0, 7); g.fill(); })) : [];
    const petals = TREE ? PINK.slice(0, 3).map((col) => sprite(12, (g, r) => { g.fillStyle = col; g.translate(0, r * 0.5); petalPath(g, r); })) : [];
    const puff = TREE ? sprite(64, (g, r) => { const gr = g.createRadialGradient(0, 0, 0, 0, 0, r); gr.addColorStop(0, "rgba(246,160,194,.95)"); gr.addColorStop(0.5, "rgba(249,186,211,.7)"); gr.addColorStop(1, "rgba(251,207,224,0)"); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); }) : null;
    const onSphere = (k: number): Vec => { const u = Math.random() * 2 - 1, a = Math.random() * 6.283, r = Math.sqrt(1 - u * u); return [Math.cos(a) * r * k, u * k * 0.92, Math.sin(a) * r * k]; };
    const few = innerWidth < 700;
    const puffs = TREE ? Array.from({ length: few ? 26 : 38 }, () => ({ p: onSphere(0.3 + Math.random() * 0.74), s: 0.46 + Math.random() * 0.26 })) : [];
    const blooms = TREE ? Array.from({ length: few ? 230 : 380 }, (_, i) => ({ p: onSphere(i % 4 ? 0.84 + Math.random() * 0.34 : 0.4 + Math.random() * 0.45), s: 8 + Math.random() * 10, a: Math.random() * 6.283, f: i % flowers.length })) : [];
    // ветки расходятся из низа кроны к её краю и вращаются вместе с ней
    const boughs = TREE ? Array.from({ length: 11 }, (_, i) => {
      const end = onSphere(0.95), a = i * 2.399963, mid: Vec = [end[0] * 0.45 + Math.cos(a) * 0.16, end[1] * 0.35 + 0.22, end[2] * 0.45 + Math.sin(a) * 0.16];
      return Array.from({ length: 9 }, (_, j) => { const t = j / 8, q = 1 - t; return [2 * q * t * mid[0] + t * t * end[0], q * q * 0.55 + 2 * q * t * mid[1] + t * t * end[1], 2 * q * t * mid[2] + t * t * end[2]] as Vec; });
    }) : [];
    type Fall = { x: number; y: number; dx: number; dy: number; a: number; da: number; ph: number; s: number; f: number };
    const fall: Fall[] = [];
    let shed = 0;

    let rot = [1, 0, 0, 0, 1, 0, 0, 0, 1], vy = SPIN, vx = 0, cw = 0, ch = 0, raf = 0;
    let dpr = 1;
    let drag: { x: number; y: number; m: number } | null = null;
    let target: Vec | null = null, hover: string | null = null, proj: Proj[] = [];

    const pic = (src: string) => {
      let p = pics.get(src);
      if (!p) { p = new Image(); p.src = src; pics.set(src, p); }
      return p.complete && p.naturalWidth ? p : null;
    };
    const fit = () => {
      const r = cv.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
      dpr = d;
      cw = r.width; ch = r.height; cv.width = cw * d; cv.height = ch * d; cx.setTransform(d, 0, 0, d, 0, 0);
    };
    const ro = new ResizeObserver(fit);
    ro.observe(cv);

    function frame() {
      raf = requestAnimationFrame(frame);
      if (!cw) return;
      const { nodes, sel } = live.current;
      const at = new Map(nodes.map((n, i) => [n.id, spot(i, nodes.length)]));
      if (live.current.focus) { target = at.get(live.current.focus) ?? null; live.current.focus = null; }
      if (!drag) {
        if (target) {
          const v = ap(rot, target), l = Math.hypot(...v), ang = Math.acos(Math.max(-1, Math.min(1, v[2] / l)));
          if (ang < 0.015) target = null;
          else { let ax = v[1], ay = -v[0], n = Math.hypot(ax, ay); if (n < 1e-4) { ax = 0; ay = 1; n = 1; } rot = mul(axis(ax / n, ay / n, 0, ang * 0.1), rot); }
        } else if (!sel) { rot = mul(axis(0, 1, 0, vy), mul(axis(1, 0, 0, vx), rot)); vx *= 0.95; vy += (SPIN - vy) * 0.03; }
      }
      const small = cw < 700, R = Math.min(cw, ch) * (small ? 0.44 : 0.4), X = cw / 2, Y = ch / 2, D = 3;
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cx.clearRect(0, 0, cw, ch);
      if (TREE && puff) {
        // ствол: стоит на месте, крона вращается над ним
        const base = ch + 20, topY = Y + R * 0.42, tw = R * 0.17;
        const tg = cx.createLinearGradient(X - tw, 0, X + tw, 0); tg.addColorStop(0, "#b98572"); tg.addColorStop(0.45, "#d6a48f"); tg.addColorStop(1, "#b07a68");
        cx.globalAlpha = 1; cx.fillStyle = tg; cx.beginPath();
        cx.moveTo(X - tw * 1.5, base); cx.bezierCurveTo(X - tw * 0.7, base - (base - topY) * 0.45, X - tw * 0.75, topY + R * 0.2, X - tw * 0.3, topY);
        cx.lineTo(X + tw * 0.35, topY); cx.bezierCurveTo(X + tw * 0.7, topY + R * 0.2, X + tw * 0.6, base - (base - topY) * 0.5, X + tw * 1.6, base); cx.fill();
        // опавшие лепестки у корней
        const gg = cx.createRadialGradient(X, ch, 0, X, ch, R * 1.1); gg.addColorStop(0, "rgba(249,189,212,.75)"); gg.addColorStop(1, "rgba(249,189,212,0)");
        cx.save(); cx.translate(0, ch); cx.scale(1, 0.16); cx.translate(0, -ch); cx.fillStyle = gg; cx.beginPath(); cx.arc(X, ch, R * 1.1, 0, 7); cx.fill(); cx.restore();
        for (const d of puffs) { const v = ap(rot, d.p), s = D / (D - v[2]), q = d.s * R * s; cx.globalAlpha = 0.62 + 0.22 * v[2]; cx.drawImage(puff, X + v[0] * R * s - q, Y + v[1] * R * s - q, q * 2, q * 2); }
        cx.lineCap = "round"; cx.lineJoin = "round"; cx.strokeStyle = "#c08c79";
        for (const b of boughs) {
          const pts = b.map((p) => { const v = ap(rot, p), s = D / (D - v[2]); return [X + v[0] * R * s, Y + v[1] * R * s, v[2]]; });
          for (let j = 1; j < pts.length; j++) { cx.globalAlpha = 0.5 + 0.2 * pts[j][2]; cx.lineWidth = Math.max(1.2, R * 0.05 * (1 - j / pts.length)); cx.beginPath(); cx.moveTo(pts[j - 1][0], pts[j - 1][1]); cx.lineTo(pts[j][0], pts[j][1]); cx.stroke(); }
        }
        // чем быстрее крутят крону, тем гуще летят лепестки
        const speed = Math.abs(vx) + Math.abs(vy);
        shed += still ? 0 : 0.03 + Math.max(0, speed - 0.004) * 16;
        let drop = -1;
        if (shed >= 1 && fall.length < 160) { shed -= 1; drop = Math.floor(Math.random() * blooms.length); } else if (shed > 3) shed = 3;
        for (let i = 0; i < blooms.length; i++) {
          const d = blooms[i], v = ap(rot, d.p), s = D / (D - v[2]), x = X + v[0] * R * s, y = Y + v[1] * R * s, q = d.s * s * (small ? 0.8 : 1.15);
          cx.globalAlpha = 0.55 + 0.45 * Math.min(1, (v[2] + 1.1) / 2);
          cx.setTransform(dpr, 0, 0, dpr, x * dpr, y * dpr); cx.rotate(d.a); cx.drawImage(flowers[d.f], -q, -q, q * 2, q * 2);
          if (i === drop) fall.push({ x, y, dx: (Math.random() - 0.5) * 0.8 + vy * 60, dy: 0.5 + Math.random() * 0.9 - Math.abs(vx) * 30, a: Math.random() * 6.283, da: (Math.random() - 0.5) * 0.12, ph: Math.random() * 6.283, s: 5 + Math.random() * 5, f: i % petals.length });
        }
        cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      for (const d of TREE ? [] : dust) {
        const v = ap(rot, d.p), s = D / (D - v[2]);
        cx.globalAlpha = 0.1 + (0.4 * (v[2] + 1.5)) / 3; cx.fillStyle = d.c;
        cx.beginPath(); cx.arc(X + v[0] * R * s, Y + v[1] * R * s, d.s * s * 0.6, 0, 7); cx.fill();
      }
      proj = nodes.map((n) => {
        const v = ap(rot, at.get(n.id)!), s = D / (D - v[2]);
        return { n, z: v[2], x: X + v[0] * R * s, y: Y + v[1] * R * s, r: (19 + n.pr * 7) * s * (small ? 0.78 : 1.12) };
      }).sort((a, b) => a.z - b.z);

      for (const p of proj) {
        const { n, x, y, r } = p, c = n.color, depth = 0.28 + 0.72 * Math.min(1, (p.z + 1.1) / 1.9);
        if (!n.on) { cx.globalAlpha = 0.18 * depth; cx.fillStyle = c; cx.beginPath(); cx.arc(x, y, r * 0.3, 0, 7); cx.fill(); continue; }
        if (!TREE) {
          const g = cx.createRadialGradient(x, y, r * 0.7, x, y, r * 1.9);
          g.addColorStop(0, c); g.addColorStop(1, "transparent");
          cx.globalAlpha = 0.34 * depth; cx.fillStyle = g; cx.beginPath(); cx.arc(x, y, r * 1.9, 0, 7); cx.fill();
        }
        cx.globalAlpha = TREE ? 0.55 + 0.45 * depth : depth;
        if (n.img) {
          const im = pic(n.img);
          cx.save(); cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.clip();
          if (im) {
            const q = Math.min(im.naturalWidth, im.naturalHeight);
            cx.drawImage(im, (im.naturalWidth - q) / 2, (im.naturalHeight - q) / 2, q, q, x - r, y - r, r * 2, r * 2);
          } else { cx.fillStyle = EMPTY; cx.fill(); }
          cx.restore();
          if (TREE) { cx.strokeStyle = "#dcc3ae"; cx.lineWidth = Math.max(4, r * 0.2); cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.stroke(); cx.strokeStyle = "#fff"; cx.lineWidth = Math.max(2.5, r * 0.14); }
          else { cx.strokeStyle = c; cx.lineWidth = Math.max(1.5, r * 0.09); }
          cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.stroke();
        } else {
          // желание без фото: стикер
          const a = (((hash(n.id) % 14) - 7) * Math.PI) / 180, q = r * 0.92;
          cx.save(); cx.translate(x, y); cx.rotate(a);
          if (TREE) {
            // записка-бирка: светлая, со скруглёнными углами
            const rr = q * 0.34;
            cx.beginPath(); cx.moveTo(-q + rr, -q); cx.arcTo(q, -q, q, q, rr); cx.arcTo(q, q, -q, q, rr); cx.arcTo(-q, q, -q, -q, rr); cx.arcTo(-q, -q, q, -q, rr); cx.closePath();
            cx.fillStyle = "#fffafc"; cx.fill(); cx.globalAlpha *= 0.3; cx.fillStyle = c; cx.fill(); cx.globalAlpha = 0.55 + 0.45 * depth;
            cx.strokeStyle = "#dcc3ae"; cx.lineWidth = 2; cx.stroke();
          } else {
            cx.fillStyle = "#fff1a3"; cx.fillRect(-q, -q, q * 2, q * 2);
            cx.globalAlpha = depth * 0.4; cx.fillStyle = c; cx.fillRect(-q, -q, q * 2, q * 2); cx.globalAlpha = depth;
          }
          if (q > 20) {
            cx.fillStyle = TREE ? INK : "#26211c"; cx.textAlign = "center";
            const fs = q * 0.36; cx.font = `700 ${fs}px ${fHand}`;
            const ls = wrap(n.title, 11);
            ls.forEach((l, i) => cx.fillText(l, 0, (i - (ls.length - 1) / 2) * fs * 0.95 + fs * 0.3, q * 1.8));
          }
          cx.restore();
        }
        if (n.taken && TREE) { const hs = Math.max(11, r * 0.5); cx.font = `400 ${hs}px system-ui,sans-serif`; cx.textAlign = "center"; cx.lineWidth = 3; cx.strokeStyle = "#fff"; cx.strokeText("♥", x + r * 0.72, y - r * 0.5); cx.fillStyle = "#e2789c"; cx.fillText("♥", x + r * 0.72, y - r * 0.5); }
        else if (n.taken) { cx.fillStyle = LAMP; cx.strokeStyle = BG; cx.lineWidth = 2; cx.beginPath(); cx.arc(x + r * 0.72, y - r * 0.72, Math.max(4, r * 0.17), 0, 7); cx.fill(); cx.stroke(); }
        if (sel === n.id || hover === n.id) { cx.globalAlpha = sel === n.id ? 1 : 0.6; cx.strokeStyle = INK; cx.lineWidth = 2; cx.beginPath(); cx.arc(x, y, r + 6, 0, 7); cx.stroke(); }
      }
      // летящие лепестки: поверх кроны и фотографий
      for (let i = fall.length - 1; i >= 0; i--) {
        const f = fall[i];
        f.ph += 0.05; f.x += f.dx + Math.sin(f.ph) * 0.7; f.y += f.dy; f.dy = Math.min(1.9, f.dy + 0.02); f.dx *= 0.985; f.a += f.da;
        if (f.y > ch + 20 || f.x < -30 || f.x > cw + 30) { fall.splice(i, 1); continue; }
        cx.globalAlpha = Math.min(0.95, (ch - f.y) / 60 + 0.25);
        cx.setTransform(dpr, 0, 0, dpr, f.x * dpr, f.y * dpr); cx.rotate(f.a); cx.scale(1, 0.55 + 0.45 * Math.cos(f.ph * 1.7)); cx.drawImage(petals[f.f], -f.s, -f.s, f.s * 2, f.s * 2);
      }
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // подписи: от ближних к дальним, без наложений
      const taken: number[][] = [];
      cx.textAlign = "center";
      const hot = (p: Proj) => p.n.id === sel || p.n.id === hover;
      const cand = proj.filter((p) => p.n.on && p.n.img).sort((a, b) => +(b.n.id === sel) - +(a.n.id === sel) || +hot(b) - +hot(a) || b.z - a.z);
      for (const p of cand) {
        const h = hot(p), la = h ? 1 : Math.min(1, (p.z - (small ? 0.45 : 0.2)) / 0.3);
        if (la <= 0) continue;
        const fs = small ? 12 : 13.5; cx.font = `500 ${fs}px ${fUi}`;
        const mx = small ? 20 : 28, t = p.n.title.length > mx ? p.n.title.slice(0, mx - 1) + "…" : p.n.title, tw = cx.measureText(t).width / 2 + 6;
        const x = Math.max(tw, Math.min(cw - tw, p.x)), y = p.y + p.r + fs + 7, b = [x - tw, y - fs, x + tw, y + (h ? fs + 6 : 4)];
        if (!h && taken.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue;
        taken.push(b); cx.globalAlpha = la;
        if (TREE) { cx.lineWidth = 4; cx.lineJoin = "round"; cx.strokeStyle = "rgba(255,250,252,.92)"; cx.strokeText(t, x, y); }
        cx.fillStyle = INK; cx.fillText(t, x, y);
        if (h) { cx.font = `400 11px ${fMono}`; cx.fillStyle = MUTE; cx.fillText(p.n.sub, x, y + fs + 3); }
      }
      cx.globalAlpha = 1;
    }

    const hit = (e: PointerEvent) => {
      const b = cv.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
      for (let i = proj.length - 1; i >= 0; i--) { const p = proj[i]; if (p.n.on && Math.hypot(p.x - x, p.y - y) < Math.max(p.r, 16)) return p.n; }
      return null;
    };
    const down = (e: PointerEvent) => { drag = { x: e.clientX, y: e.clientY, m: 0 }; target = null; vx = vy = 0; cv.setPointerCapture(e.pointerId); cv.classList.add("grabbing"); };
    const move = (e: PointerEvent) => {
      if (!drag) { const n = hit(e); hover = n && e.pointerType === "mouse" ? n.id : null; cv.style.cursor = n ? "pointer" : ""; return; }
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY; drag.m += Math.abs(dx) + Math.abs(dy);
      vy = dx * 0.006; vx = -dy * 0.006; rot = mul(axis(0, 1, 0, vy), mul(axis(1, 0, 0, vx), rot));
    };
    const up = (e: PointerEvent) => {
      if (!drag) return;
      const m = drag.m; drag = null; cv.classList.remove("grabbing");
      if (m < 6) { const n = hit(e); live.current.focus = n?.id ?? null; live.current.onSelect(n?.id ?? null); }
    };
    const cancel = () => { drag = null; hover = null; cv.classList.remove("grabbing"); };
    cv.addEventListener("pointerdown", down); cv.addEventListener("pointermove", move);
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", cancel);
    cv.addEventListener("pointerleave", () => { hover = null; });
    fit();
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); cv.removeEventListener("pointerdown", down); cv.removeEventListener("pointermove", move); cv.removeEventListener("pointerup", up); cv.removeEventListener("pointercancel", cancel); };
  }, []);

  return <canvas ref={ref} className="cloud" aria-label={T.cloudAria} />;
}
