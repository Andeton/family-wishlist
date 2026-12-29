import type * as THREE_NS from "three";

export type PetPose = {
  mode: string;
  /** секунды с начала работы */ t: number;
  /** куда повёрнут: 0 — мордой к зрителю, +1.2 — вправо, π — спиной */ yaw: number;
  /** 0..1 внутри прыжка */ air: number;
  /** наклон от рывка при переноске, -1..1 */ swing: number;
  /** сплющивание при приземлении, 0..1 */ land: number;
  /** несёт косточку в зубах */ bone?: boolean;
  /** куда смотрит при сальто: 1 вправо, -1 влево */ dir?: number;
};

/**
 * Трёхмерный щенок из простых тел: шары и капсулы с мультяшной заливкой и бежевым контуром.
 * Скелета нет: у ног, ушей, головы и хвоста свои оси вращения, позу каждый кадр задаёт pose().
 */
export function buildPet(THREE: typeof THREE_NS) {
  const ramp = new THREE.DataTexture(new Uint8Array([214, 196, 204, 255, 246, 236, 240, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat);
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter; ramp.needsUpdate = true;
  const toon = (color: number) => new THREE.MeshToonMaterial({ color, gradientMap: ramp });
  const fur = toon(0xffffff), pink = toon(0xf7a6c0), blush = new THREE.MeshBasicMaterial({ color: 0xfbbfd0 }), dark = new THREE.MeshBasicMaterial({ color: 0x4a332b });
  const line = new THREE.MeshBasicMaterial({ color: 0xc9a488, side: THREE.BackSide });
  const ball = new THREE.SphereGeometry(1, 28, 20), cap = new THREE.CapsuleGeometry(1, 1, 6, 16);

  /** Тело с контуром: тот же объём чуть крупнее, вывернутый наизнанку. */
  const part = (geo: THREE_NS.BufferGeometry, mat: THREE_NS.Material, sx: number, sy: number, sz: number, edge = 0.022) => {
    const m = new THREE.Mesh(geo, mat); m.scale.set(sx, sy, sz);
    if (edge) { const o = new THREE.Mesh(geo, line); o.scale.set(1 + edge / sx, 1 + edge / sy, 1 + edge / sz); m.add(o); }
    return m;
  };
  const at = <T extends THREE_NS.Object3D>(o: T, x: number, y: number, z: number) => { o.position.set(x, y, z); return o; };

  const root = new THREE.Group(), torso = new THREE.Group(), head = new THREE.Group();
  root.add(torso);
  torso.add(at(part(ball, fur, 0.235, 0.215, 0.3), 0, 0.3, -0.06));
  const legs = [[-0.13, 0.13], [0.13, 0.13], [-0.13, -0.25], [0.13, -0.25]].map(([x, z]) => {
    const g = at(new THREE.Group(), x, 0.2, z); g.add(at(part(cap, fur, 0.074, 0.06, 0.08), 0, -0.105, 0)); torso.add(g); return g;
  });
  const tail = at(new THREE.Group(), 0, 0.36, -0.33); tail.add(at(part(ball, fur, 0.082, 0.082, 0.082), 0, 0.04, -0.05)); torso.add(tail);
  const collar = at(new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.03, 10, 28), pink), 0, 0.41, 0.1); collar.rotation.x = 1.15; torso.add(collar);
  torso.add(at(part(ball, pink, 0.045, 0.045, 0.03, 0), 0, 0.3, 0.27));

  // голова: ось вращения в шее
  at(head, 0, 0.42, 0.1); torso.add(head);
  head.add(at(part(ball, fur, 0.325, 0.285, 0.3), 0, 0.16, 0.1));
  head.add(at(part(ball, fur, 0.11, 0.075, 0.08, 0.012), 0, 0.085, 0.375));
  head.add(at(part(ball, dark, 0.03, 0.022, 0.02, 0), 0, 0.118, 0.452));
  const eyes = [-0.13, 0.13].map((x) => { const e = at(part(ball, dark, 0.036, 0.047, 0.02, 0), x, 0.185, 0.372); e.rotation.y = x * 2.2; head.add(e); return e; });
  for (const x of [-0.215, 0.215]) { const c = at(part(ball, blush, 0.06, 0.04, 0.02, 0), x, 0.085, 0.3); c.rotation.y = x * 3.4; head.add(c); }
  head.add(at(part(ball, fur, 0.05, 0.065, 0.05, 0.014), 0, 0.455, 0.1));
  const ears = [-1, 1].map((k) => { const g = at(new THREE.Group(), k * 0.275, 0.27, 0.07); g.add(at(part(ball, fur, 0.085, 0.2, 0.115), 0, -0.165, 0)); head.add(g); return g; });

  // пасть для лая и косточка в зубах
  const mouth = at(part(ball, new THREE.MeshBasicMaterial({ color: 0x8a4a52 }), 0.034, 0.034, 0.02, 0), 0, 0.045, 0.43); mouth.scale.y = 0.0001; head.add(mouth);
  const cream = toon(0xfff1d0), bone = at(new THREE.Group(), 0, 0.05, 0.47);
  const shaft = part(cap, cream, 0.022, 0.085, 0.022, 0.01); shaft.rotation.z = Math.PI / 2; bone.add(shaft);
  for (const x of [-0.115, 0.115]) for (const y of [-0.024, 0.024]) bone.add(at(part(ball, cream, 0.034, 0.034, 0.034, 0.01), x, y, 0));
  bone.visible = false; head.add(bone);
  root.rotation.order = "ZYX"; // сначала поворот корпуса, потом наклон и сальто в плоскости экрана

  let yaw = 0, spin = 0, lean = 0, was = "";
  const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

  function pose(p: PetPose, dt: number) {
    const { mode, t } = p, k = Math.min(1, dt * 10);
    const moving = mode === "walk" || mode === "run", cyc = t * (mode === "run" ? 19 : 11);
    let flip = 0, bark = 0;
    let leg = [0, 0, 0, 0], ty = 0, tx = 0, hx = 0, hy = 0, hz = 0, hh = 0, earZ = 0.22, earX = 0, eye = 1, wag = Math.sin(t * 5) * 0.35, rz = 0, sy = 1;
    if (mode === "idle" || mode === "peek" || mode === "wait") { ty = Math.sin(t * 2.2) * 0.006; hz = Math.sin(t * 0.9) * 0.07; hy = Math.sin(t * 0.55) * 0.28; earZ += Math.sin(t * 2.2) * 0.03; }
    if (mode === "peek") { hy = Math.sin(t * 2.4) * 0.5; hz = Math.sin(t * 1.3) * 0.16; eye = 1.15; earZ = 0.4; }
    if (moving) { const s = Math.sin(cyc) * 0.75; leg = [s, -s, -s, s]; ty = Math.abs(Math.sin(cyc)) * 0.03; hx = Math.sin(cyc * 2) * 0.05; earX = Math.sin(cyc) * 0.3; earZ += Math.abs(Math.sin(cyc)) * 0.18; wag = Math.sin(t * 14) * 0.6; rz = Math.sin(cyc) * 0.04; }
    if (mode === "jump" || mode === "fall") { const a = p.air; leg = [-0.9 + a * 1.5, -0.9 + a * 1.5, 0.9 - a * 0.6, 0.9 - a * 0.6]; tx = -0.5 + a * 0.9; earZ = 0.9 - a * 0.5; earX = -0.6; hx = -0.2 + a * 0.3; eye = 1.15; }
    if (mode === "up") { const s = Math.sin(t * 9) * 0.7; leg = [-1.1 + s, -1.1 - s, -0.5 - s, -0.5 + s]; tx = -0.55; hx = -0.25; ty = Math.abs(Math.sin(t * 9)) * 0.02; earX = Math.sin(t * 9) * 0.25; wag = Math.sin(t * 12) * 0.7; }
    if (mode === "down") { leg = [-1.25, -1.25, -1.0, -1.0]; tx = -0.3; hx = 0.1; earZ = 0.75; earX = -0.3; spin += dt * 3.2; hz = Math.sin(t * 3) * 0.1; }
    if (mode === "run") { earZ += 0.25; hx -= 0.08; }
    if (mode === "paw") { leg = [0.32, -1.75 + Math.sin(t * 9) * 0.4, -1.35, -1.35]; tx = -0.34; ty = -0.045; hx = 0.22; hz = 0.12; wag = Math.sin(t * 16) * 0.7; earZ = 0.35; }
    if (mode === "bark") { const y = Math.max(0, Math.sin(t * 12.5)); bark = y; ty = y * 0.05; hx = -0.3 * y; tx = -0.12 * y; earZ = 0.3 + y * 0.5; leg = [-0.25 * y, -0.25 * y, 0.15 * y, 0.15 * y]; wag = Math.sin(t * 18) * 0.7; eye = 1.1; }
    if (mode === "spin") { spin += dt * 9.5; earZ = 0.85; ty = Math.abs(Math.sin(t * 8)) * 0.03; wag = Math.sin(t * 16) * 0.6; }
    if (mode === "flip") { const a = p.air; flip = -(p.dir ?? 1) * Math.PI * 2 * a; leg = [-1.0, -1.0, 1.0, 1.0]; earZ = 0.9; tx = 0.15; eye = 1.15; }
    if (mode === "sit") { leg = [0.32, 0.32, -1.35, -1.35]; tx = -0.34; ty = -0.045; hx = 0.3; hy = Math.sin(t * 0.6) * 0.3; hz = Math.sin(t * 0.8) * 0.08; wag = Math.sin(t * 3) * 0.5; }
    if (mode === "sleep") { leg = [-1.45, -1.45, 1.45, 1.45]; ty = -0.115 + Math.sin(t * 1.6) * 0.006; hx = 0.42; hh = -0.07; hz = 0.22; eye = 0.1; earZ = 0.5; wag = 0; sy = 1 + Math.sin(t * 1.6) * 0.02; }
    if (mode === "happy") { const h = Math.abs(Math.sin(t * 7)); ty = h * 0.16; leg = [-0.5 * h, -0.5 * h, 0.5 * h, 0.5 * h]; earZ = 0.3 + h * 0.7; eye = 0.3; wag = Math.sin(t * 22) * 0.9; hz = Math.sin(t * 7) * 0.12; }
    if (mode === "eat") { hx = 0.25 + Math.abs(Math.sin(t * 13)) * 0.22; leg = [0.3, 0.3, -1.35, -1.35]; tx = -0.3; ty = -0.04; wag = Math.sin(t * 16) * 0.8; }
    if (mode === "held") { const d = Math.sin(t * 6) * 0.25; leg = [0.25 + d, 0.25 - d, -0.25 - d, -0.25 + d]; earZ = 1.0; ty = 0.02; rz = -p.swing * 0.5; hz = p.swing * 0.25; eye = 1.2; wag = Math.sin(t * 9) * 0.5; tx = -0.25; }
    if (p.land > 0) { sy *= 1 - p.land * 0.2; }
    // моргание
    if (eye >= 1 && (t % 4.3) < 0.12) eye = 0.1;

    // поворот корпуса: кратчайшей дугой к нужному углу; на верёвке кружится
    // вышли из вращения: лишние обороты отбрасываем, иначе он раскручивался бы обратно
    if ((was === "spin" || was === "down") && mode !== was) spin = Math.atan2(Math.sin(spin), Math.cos(spin));
    was = mode;
    if (mode !== "down" && mode !== "spin") spin = lerp(spin, 0, k * 0.5);
    let d = p.yaw - yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); yaw += d * Math.min(1, dt * 9);
    root.rotation.y = yaw + spin;
    lean = lerp(lean, rz, k);
    root.rotation.z = lean + flip;
    // сальто крутится вокруг середины тела, а не вокруг подошв
    root.position.set(0.35 * Math.sin(flip), 0.35 * (1 - Math.cos(flip)), 0);
    mouth.scale.y = lerp(mouth.scale.y, 0.0001 + 0.036 * bark, Math.min(1, dt * 30));
    bone.visible = !!p.bone;
    root.scale.set(1 + (1 - sy) * 0.6, sy, 1 + (1 - sy) * 0.6);
    torso.position.y = lerp(torso.position.y, ty, k);
    torso.rotation.x = lerp(torso.rotation.x, tx, k);
    legs.forEach((g, i) => { g.rotation.x = lerp(g.rotation.x, leg[i] - torso.rotation.x * (mode === "sit" || mode === "eat" || mode === "paw" ? 0 : 0.6), k * 1.6); });
    head.rotation.x = lerp(head.rotation.x, hx - torso.rotation.x * 0.8, k);
    head.rotation.y = lerp(head.rotation.y, hy, k * 0.6);
    head.rotation.z = lerp(head.rotation.z, hz, k);
    head.position.y = lerp(head.position.y, 0.42 + hh, k);
    ears.forEach((g, i) => { const s = i ? 1 : -1; g.rotation.z = lerp(g.rotation.z, s * earZ, k); g.rotation.x = lerp(g.rotation.x, earX, k * 0.7); });
    eyes.forEach((e) => { e.scale.y = lerp(e.scale.y, 0.047 * eye, Math.min(1, dt * 26)); });
    tail.rotation.y = wag; tail.rotation.x = mode === "sleep" ? 0.4 : -0.2;
  }
  /** Полный оборот на месте: радость. */
  const twirl = () => { spin += Math.PI * 2; };
  return { root, pose, twirl };
}
