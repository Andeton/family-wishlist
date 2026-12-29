"use client";

import { type CSSProperties, type PointerEvent as RPointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { hash } from "@/lib/format";
import type { ActionResult, Layout, Place, Wish } from "@/lib/types";
import * as act from "./actions";
import { useT } from "./lang";
import Pet, { type PetRect } from "./pet-flat";

type Box = { x: number; y: number; w: number }; // пиксели
type Drag = { id: string; mode: "move" | "size"; px: number; py: number; box: Box; moved: boolean };

const NARROW = 700; // уже этого доска считается телефонной и хранит свою раскладку

/**
 * Пробковая доска со свободной раскладкой. Пока карточку не трогали, она стоит в авторасстановке
 * колонками; перетащенная запоминает место и ширину в долях ширины доски.
 * Мышью карточки двигаются всегда, пальцем только в режиме «Расставить», чтобы не мешать прокрутке.
 */
export default function Board({ wishes, color, card, onOpen, run, pet }: {
  wishes: Wish[];
  color: (w: Wish) => string;
  card: (w: Wish) => ReactNode;
  onOpen: (id: string) => void;
  run: (fn: () => Promise<ActionResult>) => void;
  /** Питомец доски (в теме «Кьюткор»): что делать по его кнопке «добавить желание». */
  pet?: () => void;
}) {
  const { T } = useT();
  const cork = useRef<HTMLDivElement>(null);
  const pins = useRef(new Map<string, HTMLElement>());
  const drag = useRef<Drag | null>(null);
  const skipClick = useRef(false);
  const [W, setW] = useState(0);
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [local, setLocal] = useState<Record<string, Place>>({}); // ключ: раскладка + id
  const [active, setActive] = useState<string | null>(null);
  const [arrange, setArrange] = useState(false);
  const rects = useRef<PetRect[]>([]);

  // размеры доски и карточек: от них зависят колонки и высота доски
  useLayoutEffect(() => {
    const measure = () => {
      if (cork.current) setW(cork.current.clientWidth);
      setHeights((old) => {
        const next: Record<string, number> = {};
        let changed = false;
        for (const [id, el] of pins.current) {
          next[id] = el.offsetHeight;
          if (Math.abs((old[id] ?? 0) - next[id]) > 0.5) changed = true;
        }
        return changed || Object.keys(old).length !== pins.current.size ? next : old;
      });
    };
    const ro = new ResizeObserver(measure);
    if (cork.current) ro.observe(cork.current);
    for (const el of pins.current.values()) ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [wishes]);

  const layout: Layout = W < NARROW ? "narrow" : "wide";
  const pad = layout === "narrow" ? 12 : 34, gap = layout === "narrow" ? 16 : 34, top = layout === "narrow" ? 30 : 40;
  const cols = Math.max(2, Math.floor((W - 2 * pad + gap) / (200 + gap)));
  const colW = (W - 2 * pad - (cols - 1) * gap) / cols;
  const minW = layout === "narrow" ? 0.22 : 0.07, maxW = layout === "narrow" ? 0.96 : 0.7;

  const placeOf = (w: Wish) => local[layout + w.id] ?? w.board[layout] ?? null;

  // Авторасстановка: каждая карточка получает ячейку в самой короткой колонке. Ячейка остаётся
  // за карточкой и после перетаскивания, поэтому остальные не съезжают.
  const boxes = new Map<string, Box>();
  if (W) {
    const bottoms: number[] = Array.from({ length: cols }, () => top);
    for (const w of wishes) {
      const p = placeOf(w);
      const h = heights[w.id];
      const autoH = h ? (p ? (h * colW) / (p.w * W) : h) : colW * 1.25;
      const c = bottoms.indexOf(Math.min(...bottoms));
      boxes.set(w.id, p ? { x: p.x * W, y: p.y * W, w: p.w * W } : { x: pad + c * (colW + gap), y: bottoms[c], w: colW });
      bottoms[c] += autoH + (layout === "narrow" ? 28 : 38);
    }
  }
  let height = 0;
  for (const w of wishes) {
    const b = boxes.get(w.id);
    if (b) height = Math.max(height, b.y + (heights[w.id] ?? b.w * 1.25) + 30);
  }
  const shelf = { x: pad + 8, y: layout === "narrow" ? 170 : 190, w: Math.max(0, Math.min(W - 2 * pad - 16, 420)) };
  // питомец читает положения карточек на каждом кадре
  useLayoutEffect(() => {
    rects.current = wishes.flatMap((w) => { const b = boxes.get(w.id); return b ? [{ id: w.id, x: b.x, y: b.y, w: b.w, h: heights[w.id] ?? b.w * 1.25 }] : []; });
    // на пустой доске питомец гуляет по полочке
    if (!wishes.length && W) rects.current = [{ id: "shelf", x: shelf.x, y: shelf.y, w: shelf.w, h: 0 }];
  });

  // порядок наложения: кого трогали позже, тот выше
  const order = wishes.filter((w) => placeOf(w)).sort((a, b) => placeOf(a)!.t - placeOf(b)!.t).map((w) => w.id);

  const down = (e: RPointerEvent<HTMLElement>, w: Wish, mode: Drag["mode"]) => {
    if (e.pointerType === "mouse" ? e.button !== 0 : !arrange) return;
    const box = boxes.get(w.id);
    if (!box) return;
    e.stopPropagation();
    drag.current = { id: w.id, mode, px: e.clientX, py: e.clientY, box, moved: false };
    pins.current.get(w.id)?.setPointerCapture(e.pointerId);
  };
  const move = (e: RPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || !W) return;
    const dx = e.clientX - d.px, dy = e.clientY - d.py;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    d.moved = true;
    const w = d.mode === "size" ? Math.min(maxW, Math.max(minW, (d.box.w + dx) / W)) : d.box.w / W;
    const x = d.mode === "size" ? d.box.x / W : (d.box.x + dx) / W;
    const y = d.mode === "size" ? d.box.y / W : (d.box.y + dy) / W;
    setActive(d.id);
    setLocal((l) => ({ ...l, [layout + d.id]: { x: Math.min(1 - w, Math.max(0, x)), y: Math.min(40, Math.max(0, y)), w, t: Date.now() / 1000 } }));
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    setActive(null);
    if (!d?.moved) return;
    skipClick.current = true;
    setTimeout(() => { skipClick.current = false; }, 0);
    const p = local[layout + d.id];
    if (p) run(() => act.placeWish(d.id, layout, p.x, p.y, p.w));
  };

  // Размер двумя пальцами: щипок по карточке меняет её ширину вокруг центра. Работает и без режима
  // «Расставить»; слушатели не пассивные, иначе страница начала бы прокручиваться или приближаться.
  const live = useRef({ W, layout, minW, maxW, boxes, heights, run });
  useLayoutEffect(() => { live.current = { W, layout, minW, maxW, boxes, heights, run }; });
  useEffect(() => {
    const el = cork.current;
    if (!el) return;
    let pinch: { id: string; d0: number; box: Box; h: number; place: Place | null } | null = null;
    const dist = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      const a = (e.touches[0].target as Element).closest?.(".pin"), b = (e.touches[1].target as Element).closest?.(".pin");
      const id = a && a === b ? (a as HTMLElement).dataset.id : undefined;
      const box = id ? live.current.boxes.get(id) : undefined;
      if (!id || !box) return;
      e.preventDefault();
      drag.current = null; // первый палец мог начать перетаскивание
      pinch = { id, d0: Math.max(10, dist(e)), box, h: live.current.heights[id] ?? box.w * 1.25, place: null };
      setActive(id);
    };
    const moveT = (e: TouchEvent) => {
      if (!pinch || e.touches.length < 2) return;
      e.preventDefault();
      const { W: bw, layout: lay, minW: lo, maxW: hi } = live.current;
      if (!bw) return;
      const w = Math.min(hi, Math.max(lo, (pinch.box.w * dist(e)) / pinch.d0 / bw)), k = (w * bw) / pinch.box.w;
      const x = (pinch.box.x + pinch.box.w / 2) / bw - w / 2, y = (pinch.box.y + (pinch.h * (1 - k)) / 2) / bw;
      const place = { x: Math.min(1 - w, Math.max(0, x)), y: Math.min(40, Math.max(0, y)), w, t: Date.now() / 1000 };
      pinch.place = place;
      const key = lay + pinch.id;
      setLocal((l) => ({ ...l, [key]: place }));
    };
    const end = (e: TouchEvent) => {
      if (!pinch || e.touches.length >= 2) return;
      const { id, place } = pinch, lay = live.current.layout;
      pinch = null;
      setActive(null);
      skipClick.current = true;
      setTimeout(() => { skipClick.current = false; }, 350); // отпускание второго пальца не должно открыть карточку
      if (place) live.current.run(() => act.placeWish(id, lay, place.x, place.y, place.w));
    };
    el.addEventListener("touchstart", start, { passive: false });
    el.addEventListener("touchmove", moveT, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => { el.removeEventListener("touchstart", start); el.removeEventListener("touchmove", moveT); el.removeEventListener("touchend", end); el.removeEventListener("touchcancel", end); };
  }, []);

  // после сброса сервер присылает пустую раскладку: локальные правки больше не нужны
  const reset = () => { setLocal({}); run(() => act.resetBoard(layout)); };
  const anyPlaced = wishes.some((w) => placeOf(w));

  return (
    <div className="boardwrap">
      <div className="frame">
        <div ref={cork} className={"cork free" + (arrange ? " arrange" : "")} style={{ height: height || undefined }}>
          {wishes.map((w) => {
            const b = boxes.get(w.id);
            const z = active === w.id ? 999 : order.indexOf(w.id) + 1;
            return (
              <button
                key={w.id}
                ref={(el) => { if (el) pins.current.set(w.id, el); else pins.current.delete(w.id); }}
                data-id={w.id}
                className={"pin" + (active === w.id ? " drag" : "")}
                style={{ "--c": color(w), "--r": ((hash(w.id) % 50) / 10 - 2.5).toFixed(1) + "deg", left: b?.x ?? 0, top: b?.y ?? 0, width: b?.w ?? 200, zIndex: z || undefined, visibility: b ? undefined : "hidden" } as CSSProperties}
                onClick={() => { if (!skipClick.current) onOpen(w.id); }}
                onPointerDown={(e) => down(e, w, "move")}
                onPointerMove={move}
                onPointerUp={up}
                onPointerCancel={up}
                onDragStart={(e) => e.preventDefault()}
              >
                {card(w)}
                <span className="grip" aria-hidden onPointerDown={(e) => down(e, w, "size")} />
              </button>
            );
          })}
          {!wishes.length && <p className="hand empty">{T.boardEmpty}</p>}
          {pet && W > 0 && <Pet rects={rects} onAdd={pet} />}
        </div>
      </div>
      {wishes.length > 0 && (
        <div className="boardtools">
          <button className="btn" aria-pressed={arrange} onClick={() => setArrange(!arrange)}>{arrange ? T.arrangeDone : T.arrange}</button>
          {anyPlaced && <button className="btn" onClick={reset}>{T.resetBoard}</button>}
        </div>
      )}
    </div>
  );
}
