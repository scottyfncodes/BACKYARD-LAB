import { PART_MAP, PARTS } from '../data/parts';
import { CHAPTERS, type ChapterId } from '../data/physics101';
import { CHALLENGES } from '../data/challenges';
import { PROJECT_MAP, PROJECTS } from '../data/projects';
import { parseBlueprint, type Blueprint } from '../sim/blueprint';
import type { MachinePlacement } from '../sim/machine';

/** Everything that survives closing the tab. No account needed. */
export interface SaveData {
  v: 1;
  discovered: string[];
  unlocked: string[];
  completed: Record<string, { bestTime: number; bonuses: string[] }>;
  sandbox: boolean;
  creations: { name: string; bp: Blueprint; savedAt: number }[];
  settings: { sound: boolean; sensitivity: number; hints: boolean };
  /** How many hints the player has chosen to reveal, per project. */
  hintsSeen: Record<string, number>;
  /** The wagon the kid built in Mission 0 (null: the stock red one, for saves from before). */
  wagon: Blueprint | null;
  /** Mom's PHYSICS 101: found on the shelf yet, which chapters have come unstuck, and which have been opened. */
  book: { found: boolean; revealed: string[]; read: string[] };
  /** The first-play coach: finished (or skipped) for good. Replaying it from the menu clears this. */
  tutorial: { done: boolean };
  /** The cold open (the rocket cart) has been watched, so Play goes straight to the project. */
  seenOpening: boolean;
  /** The List. */
  lab: LabSave;
  session: SessionData | null;
}

export interface LabDone {
  extra: [boolean, boolean];
  best: number;
  photo?: string;
  /** When the photo was taken. */
  at?: number;
}

/** A photo the player took of something they built just because. */
export interface Snap {
  photo: string;
  name: string;
  note: string;
  at: number;
}

export interface LabSave {
  /** Finished challenges, latest finish last: which of the two extra stars are earned, the quickest finish, and a photo of the machine that did it. */
  done: Record<string, LabDone>;
  /** The latest build for each challenge (and for free build), picked up where it was left. */
  builds: Record<string, Blueprint>;
  last: string | null;
  /** Free build records. */
  records: { speed: number; far: number; height: number };
  /** Photos from free build, latest last. */
  snaps: Snap[];
}

/** Where a machine was last set down to test, and where the kid stood to watch. */
export interface TestSpot {
  placement: MachinePlacement;
  player: [number, number, number];
  yaw: number;
}

export interface SessionData {
  mode: 'project' | 'sandbox';
  project: string | null;
  bench: Blueprint | null;
  machines: { bp: Blueprint; placement: MachinePlacement }[];
  stash: Record<string, number>;
  /** Parts riding in the wagon. */
  wagon?: string[];
  /** Mission 0: the wagon has been rolled out of the lab (it starts the mission in pieces). */
  hasWagon?: boolean;
  /** The bench machine's last test spot, so "test again" puts it straight back. */
  spot?: TestSpot | null;
}

export const SAVE_KEY = 'backyardlab.save.v1';
const FIRST_PROJECT = PROJECTS[0].id;

export function defaultSave(): SaveData {
  return {
    v: 1,
    discovered: [],
    unlocked: [FIRST_PROJECT],
    completed: {},
    sandbox: false,
    creations: [],
    settings: { sound: true, sensitivity: 1, hints: true },
    hintsSeen: {},
    wagon: null,
    book: { found: false, revealed: [], read: [] },
    tutorial: { done: false },
    seenOpening: false,
    lab: { done: {}, builds: {}, last: null, records: { speed: 0, far: 0, height: 0 }, snaps: [] },
    session: null,
  };
}

interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

const strList = (x: unknown, valid: (s: string) => boolean): string[] =>
  Array.isArray(x) ? [...new Set(x.filter((s): s is string => typeof s === 'string' && valid(s)))] : [];

/** Validate anything that came out of storage; never trust it. */
export function parseSave(raw: string | null): SaveData {
  const d = defaultSave();
  if (!raw) return d;
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(raw);
  } catch {
    return d;
  }
  if (!j || typeof j !== 'object' || j.v !== 1) return d;
  d.discovered = strList(j.discovered, (s) => !!PART_MAP[s]);
  d.unlocked = strList(j.unlocked, (s) => !!PROJECT_MAP[s]);
  if (!d.unlocked.includes(FIRST_PROJECT)) d.unlocked.unshift(FIRST_PROJECT);
  if (j.completed && typeof j.completed === 'object') {
    for (const [k, v] of Object.entries(j.completed as Record<string, unknown>)) {
      if (!PROJECT_MAP[k] || !v || typeof v !== 'object') continue;
      const c = v as { bestTime?: unknown; bonuses?: unknown };
      d.completed[k] = {
        bestTime: typeof c.bestTime === 'number' && Number.isFinite(c.bestTime) ? c.bestTime : 0,
        bonuses: strList(c.bonuses, () => true),
      };
    }
  }
  // Saves from before Mission 0 existed: anyone who already solved a project has, in spirit, built the wagon.
  if (!d.completed[FIRST_PROJECT] && Object.keys(d.completed).length > 0) d.completed[FIRST_PROJECT] = { bestTime: 0, bonuses: [] };
  for (const id of Object.keys(d.completed)) for (const u of PROJECT_MAP[id].unlocks) if (!d.unlocked.includes(u)) d.unlocked.push(u);
  d.sandbox = j.sandbox === true || Object.keys(d.completed).some((id) => PROJECT_MAP[id].unlocksSandbox !== false);
  if (Array.isArray(j.creations)) {
    for (const c of j.creations.slice(0, 24)) {
      const bp = parseBlueprint(c?.bp);
      if (bp) d.creations.push({ name: typeof c.name === 'string' ? c.name.slice(0, 40) : bp.name, bp, savedAt: typeof c.savedAt === 'number' ? c.savedAt : 0 });
    }
  }
  const s = j.settings as Record<string, unknown> | undefined;
  if (s && typeof s === 'object') {
    if (typeof s.sound === 'boolean') d.settings.sound = s.sound;
    if (typeof s.sensitivity === 'number' && s.sensitivity >= 0.2 && s.sensitivity <= 3) d.settings.sensitivity = s.sensitivity;
    if (typeof s.hints === 'boolean') d.settings.hints = s.hints;
  }
  if (j.hintsSeen && typeof j.hintsSeen === 'object') {
    for (const [k, v] of Object.entries(j.hintsSeen as Record<string, unknown>)) {
      if (PROJECT_MAP[k] && typeof v === 'number' && v > 0) d.hintsSeen[k] = Math.min(4, Math.floor(v));
    }
  }
  d.wagon = j.wagon ? parseBlueprint(j.wagon) : null;
  if (d.wagon && !d.wagon.parts.length) d.wagon = null;
  const b = j.book as Record<string, unknown> | undefined;
  if (b && typeof b === 'object') {
    d.book.found = b.found === true;
    d.book.read = strList(b.read, (s) => CHAPTER_IDS.has(s));
    d.book.revealed = strList(b.revealed, (s) => CHAPTER_IDS.has(s));
    if (d.book.read.length) d.book.found = true;
    // Anything already read has obviously come unstuck, and a found book always opens at its first chapters.
    if (d.book.found) for (const id of [...CHAPTERS.filter((c) => c.unlock.withBook).map((c) => c.id), ...d.book.read]) if (!d.book.revealed.includes(id)) d.book.revealed.push(id);
  }
  // Anyone who already got past Mission 0 doesn't need walking through it again.
  const t = j.tutorial as Record<string, unknown> | undefined;
  // (Only for saves from before the tutorial existed: a replay in progress after Mission 0 must survive a reload.)
  d.tutorial.done = t && typeof t === 'object' ? t.done === true : !!d.completed[FIRST_PROJECT];
  // Anyone who has already played has, one way or another, met the rocket cart.
  d.seenOpening = j.seenOpening === true || Object.keys(d.completed).length > 0;
  d.lab = parseLab(j.lab);
  d.session = parseSession(j.session);
  return d;
}

const CHAPTER_IDS = new Set<string>(CHAPTERS.map((c) => c.id));

/** A small picture this game took itself: inline JPEG and nothing else, so nothing in storage can make the page fetch anything. */
export const MAX_PHOTO = 60_000;
/** As many free build photos as fit on the wall, and comfortably in the browser's storage. */
export const MAX_SNAPS = 24;
const isPhoto = (x: unknown): x is string => typeof x === 'string' && x.length <= MAX_PHOTO && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(x);

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const isV3 = (x: unknown): x is [number, number, number] => Array.isArray(x) && x.length === 3 && x.every(isNum);

export const FREE_BUILD = 'free';
const LAB_IDS = new Set([...CHALLENGES.map((c) => c.id), FREE_BUILD]);

function parseLab(x: unknown): LabSave {
  const out = defaultSave().lab;
  if (!x || typeof x !== 'object') return out;
  const l = x as Record<string, unknown>;
  for (const [id, v] of Object.entries((l.done ?? {}) as Record<string, unknown>)) {
    if (!LAB_IDS.has(id) || !v || typeof v !== 'object') continue;
    const e = v as { extra?: unknown; best?: unknown; photo?: unknown; at?: unknown };
    const extra = Array.isArray(e.extra) ? e.extra : [];
    out.done[id] = { extra: [extra[0] === true, extra[1] === true], best: isNum(e.best) && e.best > 0 ? e.best : 0 };
    if (isPhoto(e.photo)) out.done[id].photo = e.photo;
    if (isNum(e.at)) out.done[id].at = e.at;
  }
  for (const [id, v] of Object.entries((l.builds ?? {}) as Record<string, unknown>)) {
    const bp = LAB_IDS.has(id) ? parseBlueprint(v) : null;
    if (bp) out.builds[id] = bp;
  }
  if (typeof l.last === 'string' && LAB_IDS.has(l.last)) out.last = l.last;
  const r = l.records as Record<string, unknown> | undefined;
  if (r && typeof r === 'object') for (const k of ['speed', 'far', 'height'] as const) if (isNum(r[k]) && (r[k] as number) > 0) out.records[k] = r[k] as number;
  if (Array.isArray(l.snaps)) {
    const words = (w: unknown) => (typeof w === 'string' ? w.slice(0, 60) : '');
    for (const v of l.snaps as Partial<Snap>[]) if (isPhoto(v?.photo) && out.snaps.length < MAX_SNAPS) out.snaps.push({ photo: v.photo, name: words(v.name), note: words(v.note), at: isNum(v.at) ? v.at : 0 });
  }
  return out;
}

function parseSpot(x: unknown): TestSpot | null {
  if (!x || typeof x !== 'object') return null;
  const s = x as Record<string, unknown>;
  const pl = s.placement as Record<string, unknown> | undefined;
  if (!pl || !isV3(pl.pos) || !isV3(s.player)) return null;
  return { placement: { pos: [...pl.pos], yaw: isNum(pl.yaw) ? pl.yaw : 0 }, player: [...s.player], yaw: isNum(s.yaw) ? s.yaw : 0 };
}

function parseSession(x: unknown): SessionData | null {
  if (!x || typeof x !== 'object') return null;
  const s = x as Record<string, unknown>;
  const mode = s.mode === 'sandbox' ? 'sandbox' : s.mode === 'project' ? 'project' : null;
  if (!mode) return null;
  const project = typeof s.project === 'string' && PROJECT_MAP[s.project] ? s.project : null;
  if (mode === 'project' && !project) return null;
  const machines: SessionData['machines'] = [];
  if (Array.isArray(s.machines)) {
    for (const m of s.machines.slice(0, 12)) {
      const bp = parseBlueprint(m?.bp);
      const pl = m?.placement;
      if (!bp || !pl || !Array.isArray(pl.pos) || pl.pos.length !== 3 || !pl.pos.every((n: unknown) => typeof n === 'number' && Number.isFinite(n))) continue;
      machines.push({ bp, placement: { pos: [pl.pos[0], pl.pos[1], pl.pos[2]], yaw: typeof pl.yaw === 'number' ? pl.yaw : 0 } });
    }
  }
  const stash: Record<string, number> = {};
  if (s.stash && typeof s.stash === 'object') {
    for (const [k, v] of Object.entries(s.stash as Record<string, unknown>)) {
      if (PART_MAP[k] && typeof v === 'number' && v > 0 && v < 1000) stash[k] = Math.floor(v);
    }
  }
  const wagon = Array.isArray(s.wagon) ? s.wagon.filter((p): p is string => typeof p === 'string' && !!PART_MAP[p]).slice(0, 16) : [];
  return {
    mode,
    project,
    bench: s.bench ? parseBlueprint(s.bench) : null,
    machines,
    stash,
    spot: parseSpot(s.spot),
    ...(wagon.length ? { wagon } : {}),
    ...(s.hasWagon === true ? { hasWagon: true } : {}),
  };
}

export function loadSave(store: KV | null = typeof localStorage !== 'undefined' ? localStorage : null): SaveData {
  try {
    return parseSave(store?.getItem(SAVE_KEY) ?? null);
  } catch {
    return defaultSave();
  }
}

export function writeSave(data: SaveData, store: KV | null = typeof localStorage !== 'undefined' ? localStorage : null): boolean {
  try {
    store?.setItem(SAVE_KEY, JSON.stringify(data));
    return true;
  } catch {
    // Storage is full. Pictures are the only big thing in here, and stars matter more. Let them go
    // one at a time, oldest first: wins can be won again, so the ones the player took go last.
    const lab = { ...data.lab, done: { ...data.lab.done }, snaps: [...data.lab.snaps] };
    const wins = Object.keys(lab.done).filter((id) => lab.done[id].photo);
    while (wins.length || lab.snaps.length) {
      const id = wins.shift();
      if (id) lab.done[id] = { ...lab.done[id], photo: undefined };
      else lab.snaps.shift();
      try {
        store?.setItem(SAVE_KEY, JSON.stringify({ ...data, lab }));
        return true;
      } catch {
        // Still too big: one more.
      }
    }
    return false;
  }
}

// ------------------------------------------------------------- progression

/** Mark a part as found. Returns true the first time. */
export function discover(save: SaveData, partId: string): boolean {
  if (!PART_MAP[partId]?.buildable || save.discovered.includes(partId)) return false;
  save.discovered.push(partId);
  return true;
}

/** Record a solved project; returns ids of anything newly unlocked. */
export function completeProject(save: SaveData, projectId: string, time: number, bonuses: string[]): { projects: string[]; sandbox: boolean } {
  const p = PROJECT_MAP[projectId];
  const prev = save.completed[projectId];
  save.seenOpening = true;
  save.completed[projectId] = {
    bestTime: prev ? Math.min(prev.bestTime || time, time) : time,
    bonuses: [...new Set([...(prev?.bonuses ?? []), ...bonuses])],
  };
  const projects = p.unlocks.filter((id) => !save.unlocked.includes(id));
  save.unlocked.push(...projects);
  // Mission 0 done is the first-build tutorial done: build, test, change, use.
  if (p.deliverable === 'wagon') save.tutorial.done = true;
  const sandbox = !save.sandbox && p.unlocksSandbox !== false;
  if (sandbox) save.sandbox = true;
  return { projects, sandbox };
}

/** The kid has opened PHYSICS 101. Returns true the first time. The first chapters come unstuck with it. */
export function findBook(save: SaveData): boolean {
  if (save.book.found) return false;
  save.book.found = true;
  for (const c of CHAPTERS) if (c.unlock.withBook) revealChapter(save, c.id);
  return true;
}

/** Pages come unstuck: the kid has met this idea. Returns true the first time. */
export function revealChapter(save: SaveData, id: ChapterId): boolean {
  if (save.book.revealed.includes(id)) return false;
  save.book.revealed.push(id);
  return true;
}

export function chapterRevealed(save: SaveData, id: ChapterId): boolean {
  return save.book.revealed.includes(id);
}

/** The wagon rolled out of the lab: it is the kid's from now on, in every project. */
export function keepWagon(save: SaveData, bp: Blueprint) {
  save.wagon = JSON.parse(JSON.stringify(bp));
}

export function isUnlocked(save: SaveData, projectId: string): boolean {
  return save.unlocked.includes(projectId);
}

/** Sandbox: the whole library, unlimited. Go absolutely nuts. */
export function sandboxParts(): string[] {
  return PARTS.filter((p) => p.buildable).map((p) => p.id);
}

/** Reveal the next hint for a project (up to all four). Returns how many are now showing. */
export function revealHint(save: SaveData, projectId: string): number {
  const n = Math.min(4, (save.hintsSeen[projectId] ?? 0) + 1);
  save.hintsSeen[projectId] = n;
  return n;
}

export function totalBonuses(save: SaveData): { earned: number; possible: number } {
  let earned = 0;
  let possible = 0;
  for (const p of PROJECTS) {
    possible += p.bonuses.length;
    earned += save.completed[p.id]?.bonuses.length ?? 0;
  }
  return { earned, possible };
}

// ------------------------------------------------------------- the list

/** How many more challenges open number `i` (0 = open now). You can always leave a couple for later. */
export function labLock(save: SaveData, i: number): number {
  const solved = CHALLENGES.slice(0, i).filter((c) => save.lab.done[c.id]).length;
  return Math.max(0, i - 2 - solved);
}

/** What the big button should start: the first open one still to do. Null when the whole list is done. */
export function labNext(save: SaveData, after = -1): number | null {
  const todo = CHALLENGES.map((c, i) => i).filter((i) => !save.lab.done[CHALLENGES[i].id] && labLock(save, i) === 0);
  return todo.find((i) => i > after) ?? todo[0] ?? null;
}

export function labStars(save: SaveData, id: string): number {
  const d = save.lab.done[id];
  return d ? 1 + Number(d.extra[0]) + Number(d.extra[1]) : 0;
}

/** Every picture there is, latest first, whatever it was taken of. */
export function labPhotos(save: SaveData): string[] {
  const wins = Object.values(save.lab.done).flatMap((d) => (d.photo ? [{ photo: d.photo, at: d.at ?? 0 }] : []));
  return [...wins, ...save.lab.snaps].reverse().sort((a, b) => b.at - a.at).map((p) => p.photo);
}

/** Keep a free build photo. False when the wall is full: nothing already up there is ever thrown away to make room. */
export function keepSnap(save: SaveData, snap: Snap): boolean {
  if (save.lab.snaps.length >= MAX_SNAPS || !isPhoto(snap.photo)) return false;
  save.lab.snaps.push(snap);
  return true;
}

/** Record a finish. Stars add up over tries: nobody has to get them all in one go. */
export function labFinish(save: SaveData, id: string, extra: [boolean, boolean], time: number, photo: string | null = null): { first: boolean; gained: [boolean, boolean] } {
  const was = save.lab.done[id];
  const now: LabDone = {
    extra: [extra[0] || !!was?.extra[0], extra[1] || !!was?.extra[1]],
    best: was?.best ? Math.min(was.best, time) : time,
  };
  // The newest picture goes up; if the camera missed this one, the last one stays.
  if (isPhoto(photo)) Object.assign(now, { photo, at: Date.now() });
  else if (was?.photo) Object.assign(now, { photo: was.photo, at: was.at });
  // Out and back in, so the latest finish is always last.
  delete save.lab.done[id];
  save.lab.done[id] = now;
  return { first: !was, gained: [extra[0] && !was?.extra[0], extra[1] && !was?.extra[1]] };
}
