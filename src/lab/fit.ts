import { Quaternion, Vector3 } from 'three';
import { getPart, type PartDef } from '../data/parts';
import {
  addLink,
  blueprintBounds,
  commitPlacement,
  computeAttach,
  detach,
  findPart,
  liftOntoBench,
  partPose,
  placeFree,
  reattach,
  type Blueprint,
  type Placement,
} from '../sim/blueprint';
import { obbBounds, partOBBs, transformPoint, v3, type Pose } from '../sim/geom';
import { generateStuds } from '../game/studs';

/**
 * Where parts go, worked out so the kid never has to. For any part this finds
 * the good spots on the machine, which way round it wants to be there (wheels
 * upright, rockets and fans pushing down the lane, motors with the shaft out),
 * and its twin on the other side.
 */

/** A place a part can go. `part: null` is the build mat. */
export interface Seat {
  part: number | null;
  point: Vector3;
  normal: Vector3;
  special?: string;
}

export interface Spot {
  seat: Seat;
  pl: Placement;
  score: number;
}

export interface FitOptions {
  /** Half size of the mat, for loose parts. */
  mat: { x: number; z: number };
  /** Building upwards: planks stand on end instead of lying flat. */
  up?: boolean;
}

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);

/** Things that make sense to build on. Everything else is a gadget: it goes on, nothing goes on it. */
const FRAME = new Set(['plank', 'crate', 'skateboard', 'broom']);
/** Tower pieces go on top; anything else in a tower is ballast. */
const BUILDS_UP = new Set(['plank', 'crate']);
/** Things that make sense standing by themselves on the mat. */
const BASE = new Set(['plank', 'crate', 'skateboard', 'bucket', 'brick', 'trampoline', 'battery_car', 'pressure_plate', 'broom', 'winch', 'vacuum']);

const isWheel = (d: PartDef) => d.sockets[0]?.joint === 'axle';
const isMotor = (d: PartDef) => d.behaviors.some((b) => b.type === 'motor');
const onString = (d: PartDef) => d.sockets[0]?.joint === 'tether';
/** Parts that come in pairs, one each side. */
export const pairs = (defId: string) => isWheel(getPart(defId)) || isMotor(getPart(defId));

/** The way a part points: which local direction should face down the lane. */
function nose(d: PartDef): Vector3 | null {
  for (const b of d.behaviors) {
    if (b.type === 'thrust') return v3(b.axis);
    if (b.type === 'suction') return v3(b.axis);
    if (b.type === 'receiver') return new Vector3(0, 0, 1);
  }
  return null;
}
const isRocket = (d: PartDef) => d.behaviors.some((b) => b.type === 'thrust' && b.burn);

/** Longest direction of a part, if it is long and thin. */
function grain(d: PartDef): Vector3 | null {
  const b = obbBounds(partOBBs(d, { p: new Vector3(), q: new Quaternion() }));
  const s = b.max.clone().sub(b.min);
  const long = Math.max(s.x, s.y, s.z);
  const mid = s.x + s.y + s.z - long - Math.min(s.x, s.y, s.z);
  if (long < mid * 2.2) return null;
  return s.x === long ? X.clone() : s.y === long ? Y.clone() : new Vector3(0, 0, 1);
}

/** How natural this placement looks. Higher is better. */
function judge(bp: Blueprint, d: PartDef, seat: Seat, pl: Placement, socket: number, o: FitOptions): number {
  const q = pl.pose.q;
  const n = seat.normal;
  const side = Math.abs(n.y) < 0.5;
  let s = -socket * 0.4;
  if (pl.conn && pl.conn.kind !== 'weld') s += 6;
  if (isWheel(d) && pl.conn?.axis) s += Math.abs(pl.conn.axis.z) * 6;
  const dir = nose(d);
  if (dir) {
    const w = dir.clone().applyQuaternion(q);
    // A rocket by itself goes up. On anything, it pushes it down the lane.
    s += isRocket(d) && (seat.part === null || o.up) ? w.y * 5 : w.x * 5;
  }
  for (const t of d.targets ?? []) {
    const out = v3(t.normal).applyQuaternion(q);
    if (t.joint === 'driven') s += out.z * (seat.point.z < centreZ(bp) - 1e-3 ? -1 : 1) * 4 + (side ? out.dot(n) : 0);
    if (t.joint === 'hinge' && t.axis) s += Math.abs(v3(t.axis).applyQuaternion(q).z) * 3 + out.y;
  }
  const along = grain(d);
  if (along && !isRocket(d)) {
    const g = along.applyQuaternion(q);
    if (o.up) s += Math.abs(g.y) * 6;
    // Across the front like a bumper, otherwise in line with the lane.
    else s += Math.abs(n.x) > 0.7 ? Math.abs(g.z) * 3 : Math.abs(g.x) * 3;
  }
  // Snug: as little as possible sticking out of the surface.
  const rise = pl.pose.p.clone().sub(seat.point).dot(n);
  if (!o.up || !along) s -= rise * 6;
  // Right way up.
  s += new Vector3(0, 1, 0).applyQuaternion(q).y * (d.id === 'bucket' ? 6 : 0.6);
  return s;
}

/** Middle of the frame, for telling left from right. */
function centreZ(bp: Blueprint): number {
  const frame = bp.parts.filter((p) => FRAME.has(p.def));
  if (!frame.length) return 0;
  const b = blueprintBounds({ ...bp, parts: frame, links: [] });
  return (b.min.z + b.max.z) / 2;
}

/** What tells two placements apart to the eye: the space it takes up, and which way it points. */
function look(d: PartDef, pose: Pose): Vector3[] {
  const b = obbBounds(partOBBs(d, pose));
  const dirs = [nose(d), ...(d.targets ?? []).map((t) => v3(t.normal)), d.id === 'bucket' ? Y.clone() : null];
  return [b.min, b.max, ...dirs.filter((v) => !!v).map((v) => v!.applyQuaternion(pose.q).multiplyScalar(0.1))];
}
const same = (a: Vector3[], b: Vector3[]) => a.every((v, i) => v.distanceTo(b[i]) < 0.02);

/** Every way round a part can sit on one spot, most natural first. */
export function fitsAt(bp: Blueprint, defId: string, seat: Seat, o: FitOptions): { pl: Placement; score: number }[] {
  const d = getPart(defId);
  const out: { pl: Placement; score: number }[] = [];
  const seen: Vector3[][] = [];
  d.sockets.forEach((sk, i) => {
    for (const spin of onString(d) ? [0] : [0, 90, 180, 270]) {
      const pl =
        seat.part === null
          ? placeFree(bp, defId, seat.point.x, seat.point.z, spin, sk.id)
          : computeAttach(bp, defId, sk.id, { part: seat.part, point: seat.point, normal: onString(d) ? leanOf(bp, seat) : seat.normal }, spin);
      if (!pl.valid) continue;
      const l = look(d, pl.pose);
      if (seen.some((x) => same(x, l))) continue;
      seen.push(l);
      out.push({ pl, score: judge(bp, d, seat, pl, i, o) });
    }
  });
  return out.sort((a, b) => b.score - a.score);
}

/** Balloon strings fan out a little, so a bunch looks like a bunch. */
function leanOf(bp: Blueprint, seat: Seat): Vector3 {
  const i = bp.parts.filter((p) => onString(getPart(p.def))).length;
  const a = i * 2.4 + seat.point.x * 3;
  const k = 0.14 * Math.sqrt(i);
  return new Vector3(Math.sin(a) * k, 1, Math.cos(a) * k).normalize();
}

function seats(bp: Blueprint, defId: string, o: FitOptions): Seat[] {
  const d = getPart(defId);
  const all = generateStuds(bp, { forLink: false, bench: { x: 0, z: 0 } }).filter((s) => s.part !== null);
  const out: Seat[] = all.filter((s) => {
    const host = findPart(bp, s.part!)!;
    if (onString(getPart(host.def))) return false;
    if (s.special) return isWheel(d) || (s.special === 'swing' && FRAME.has(defId));
    if (onString(d)) return s.normal.y > 0.7 && !isWheel(getPart(host.def));
    if (s.normal.y < -0.5) return false;
    if (isWheel(d) || isMotor(d)) return FRAME.has(host.def) && Math.abs(s.normal.z) > 0.8;
    return FRAME.has(host.def) || (host.def === 'brick' && s.normal.y > 0.7);
  });
  if (!bp.parts.length) return [{ part: null, point: new Vector3(), normal: Y.clone() }];
  if (BASE.has(defId)) {
    const nx = Math.floor(o.mat.x / 0.3 + 1e-6);
    const nz = Math.floor(o.mat.z / 0.3 + 1e-6);
    for (let i = -nx; i <= nx; i++) for (let k = -nz; k <= nz; k++) out.push({ part: null, point: new Vector3(i * 0.3, 0, k * 0.3), normal: Y.clone() });
  }
  return out;
}

/** How good a home this seat is for this part, on top of how well it fits. */
function appeal(bp: Blueprint, d: PartDef, seat: Seat, o: FitOptions): number {
  if (seat.part === null) return -4;
  const host = findPart(bp, seat.part)!;
  const hp = partPose(host);
  const b = obbBounds(partOBBs(getPart(host.def), hp));
  const half = Math.max(1e-3, (b.max.x - b.min.x) / 2);
  const along = (seat.point.x - hp.p.x) / half;
  if (isWheel(d)) return (seat.special ? 8 : 0) + Math.abs(along) * 3 + (along > 0 ? 0.2 : 0);
  if (isMotor(d)) return Math.abs(along) * 3 + (along < 0 ? 0.5 : 0);
  if (d.behaviors.some((x) => x.type === 'sticky')) return along * 3 + seat.normal.x * 3;
  if (seat.special === 'swing') return 6;
  if (onString(d)) return seat.point.y * 4 - Math.abs(along) * 0.2;
  if (o.up && BUILDS_UP.has(d.id)) return seat.normal.y * 4 + seat.point.y - Math.abs(along) - Math.abs(seat.point.z - hp.p.z) * 3;
  if (d.id === 'plank' && seat.normal.x > 0.7) return 3;
  // Everything else rides on top, near the middle. Planks go side by side before they stack.
  const stacked = d.id === 'plank' && host.def === 'plank' ? 2.5 : 0;
  return -stacked - (o.up ? seat.point.y : 0) + seat.normal.y * 4 - Math.abs(along) - Math.abs(seat.point.z - hp.p.z) * 3;
}

/** The dots: up to `max` good, well separated places for this part, best first. */
export function spots(bp: Blueprint, defId: string, o: FitOptions, max = 14): Spot[] {
  const d = getPart(defId);
  if (d.link) return [];
  const all: Spot[] = [];
  for (const seat of seats(bp, defId, o)) {
    const best = fitsAt(bp, defId, seat, o)[0];
    if (best) all.push({ seat, pl: best.pl, score: best.score + appeal(bp, d, seat, o) });
  }
  all.sort((a, b) => b.score - a.score);
  const gap = isWheel(d) || isMotor(d) ? 0.2 : 0.14;
  const out: Spot[] = [];
  for (const s of all) {
    if (out.length >= max) break;
    if (out.some((x) => x.seat.point.distanceTo(s.seat.point) < gap)) continue;
    out.push(s);
  }
  return out;
}

export interface Placed {
  uids: number[];
  /** How far the machine was lifted so nothing hangs through the mat. */
  lifted: number;
}

/** Put a part down (and, if asked, its twin on the other side). */
export function place(bp: Blueprint, spot: Pick<Spot, 'seat' | 'pl'>, o: FitOptions, twin: boolean): Placed {
  const def = spot.pl.def;
  const uid = commitPlacement(bp, spot.pl);
  let lifted = liftOntoBench(bp, uid);
  const uids = [uid];
  if (twin) {
    const m = twinOf(bp, def, { ...spot.seat, point: spot.seat.point.clone().setY(spot.seat.point.y + lifted) }, o);
    if (m) {
      const u2 = commitPlacement(bp, m.pl);
      uids.push(u2);
      lifted += liftOntoBench(bp, u2);
    }
  }
  return { uids, lifted };
}

/** The matching spot on the other side of the machine, if it is free. */
export function twinOf(bp: Blueprint, defId: string, seat: Seat, o: FitOptions): Spot | null {
  if (!pairs(defId) || seat.part === null || Math.abs(seat.normal.z) < 0.8) return null;
  const z = centreZ(bp);
  const want = seat.point.clone().setZ(2 * z - seat.point.z);
  for (const s of seats(bp, defId, o)) {
    if (s.point.distanceTo(want) > 0.04 || s.normal.z * seat.normal.z > -0.5 || !!s.special !== !!seat.special) continue;
    const best = fitsAt(bp, defId, s, o)[0];
    if (best) return { seat: s, ...best };
  }
  return null;
}

/** The spot an already placed part is sitting on. */
export function seatOf(bp: Blueprint, uid: number): Seat | null {
  const part = findPart(bp, uid);
  if (!part) return null;
  const pose = partPose(part);
  const c = bp.connections.find((x) => x.b === uid);
  if (!c) return { part: null, point: new Vector3(pose.p.x, 0, pose.p.z), normal: Y.clone() };
  const host = findPart(bp, c.a)!;
  const hp = partPose(host);
  let at = v3(c.anchor);
  let special: string | undefined;
  for (const t of getPart(host.def).targets ?? []) {
    if (transformPoint(hp, v3(t.pivot ?? t.pos)).distanceTo(at) > 0.02 || c.kind === 'weld') continue;
    at = transformPoint(hp, v3(t.pos));
    special = t.id;
  }
  let best: { d: number; n: Vector3 } | null = null;
  for (const s of getPart(part.def).sockets) {
    const dist = transformPoint(pose, v3(s.pos)).distanceTo(at);
    if (!best || dist < best.d) best = { d: dist, n: v3(s.normal).applyQuaternion(pose.q).negate() };
  }
  if (!best) return null;
  // Tidy up rounding, so turning a part round and round never drifts.
  const n = best.n.normalize();
  for (const k of ['x', 'y', 'z'] as const) if (Math.abs(n[k]) < 1e-4) n[k] = 0;
  return { part: c.a, point: at, normal: n.normalize(), special };
}

/** Turn a placed part to the next way round it fits on its spot. False if there is only one way. */
export function turn(bp: Blueprint, uid: number, o: FitOptions): boolean {
  const seat = seatOf(bp, uid);
  const part = findPart(bp, uid);
  if (!seat || !part) return false;
  const d = getPart(part.def);
  const now = look(d, partPose(part));
  const before = { ...bp };
  const piece = detach(bp, uid)!;
  const ways = fitsAt(bp, part.def, seat, o);
  const i = ways.findIndex((w) => same(look(d, w.pl.pose), now));
  const next = ways[(i + 1) % ways.length];
  if (!next || (ways.length === 1 && i === 0)) {
    Object.assign(bp, before);
    return false;
  }
  reattach(bp, piece, next.pl);
  liftOntoBench(bp, uid);
  return true;
}

/** Can this part be turned where it is? */
export function turnable(bp: Blueprint, uid: number, o: FitOptions): boolean {
  const seat = seatOf(bp, uid);
  const part = findPart(bp, uid);
  if (!seat || !part || getPart(part.def).link) return false;
  const rest: Blueprint = { ...bp, parts: [...bp.parts], connections: [...bp.connections], links: [...bp.links] };
  detach(rest, uid);
  return fitsAt(rest, part.def, seat, o).length > 1;
}

export interface TiePoint {
  part: number;
  point: Vector3;
}

/** Where a rope, bungee or spring can be tied. With `from`, only the places it can reach. */
export function tiePoints(bp: Blueprint, defId: string, from: TiePoint | null, max = 18): TiePoint[] {
  const link = getPart(defId).link!;
  const studs = generateStuds(bp, { forLink: true, bench: { x: 0, z: 0 } }).filter((s) => s.part !== null && s.normal.y > -0.5 && !isWheel(getPart(findPart(bp, s.part!)!.def)));
  const want = from ? link.length * 1.8 : 0;
  const ok = studs
    .filter((s) => {
      if (!from) return true;
      if (s.part === from.part) return false;
      const len = s.point.distanceTo(from.point);
      return len <= link.maxSpan && len >= (link.minLength ?? 0) && addable(bp, defId, from, { part: s.part!, point: s.point });
    })
    // Nearest to a good stretch first; to start with, the ends of things.
    .map((s) => {
      const c = partPose(findPart(bp, s.part!)!).p;
      return { s, score: from ? -Math.abs(s.point.distanceTo(from.point) - want) : s.point.distanceTo(c) + (s.special ? 5 : 0) };
    })
    .sort((a, b) => b.score - a.score);
  const out: TiePoint[] = [];
  for (const { s } of ok) {
    if (out.length >= max) break;
    if (out.some((x) => x.point.distanceTo(s.point) < 0.16)) continue;
    out.push({ part: s.part!, point: s.point });
  }
  return out;
}

function addable(bp: Blueprint, defId: string, a: TiePoint, b: TiePoint): boolean {
  const copy: Blueprint = { ...bp, parts: [...bp.parts], links: [...bp.links] };
  return addLink(copy, defId, a, b).ok;
}

