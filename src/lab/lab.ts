import * as THREE from 'three';
import type { Audio } from '../audio/audio';
import { CHALLENGES, ramp, type Challenge } from '../data/challenges';
import { getPart, PARTS } from '../data/parts';
import { eventFeedback, machineEffects, machineSounds, type Feedback } from '../game/feedback';
import { Input } from '../game/input';
import { FREE_BUILD, keepSnap, labFinish, labLock, labNext, labStars, MAX_SNAPS, type SaveData, type Snap } from '../game/save';
import { Course } from '../render/course';
import { Dots } from '../render/dots';
import type { Effects } from '../render/effects';
import { partMesh } from '../render/parts';
import type { Dog } from '../render/dog';
import type { Renderer } from '../render/renderer';
import { partThumb } from '../render/thumbs';
import { Trail } from '../render/trail';
import { BlueprintView, WorldView } from '../render/views';
import { addLink, blueprintBounds, clone, detach, findPart, liftOntoBench, linkWorldEnds, newBlueprint, reattach, restOnBench, type Blueprint, type Piece } from '../sim/blueprint';
import { DT, toV } from '../sim/physics';
import { emptyInput } from '../sim/simulation';
import { cargoSpot, explain, matOrigin, Trial, type RunStats } from '../sim/trial';
import { btn, buzz, h, type Modal, type Toasts } from '../ui/dom';
import { icon } from '../ui/icons';
import { pairs, place, spots, tiePoints, turn, turnable, type FitOptions, type Spot, type TiePoint } from './fit';
import { captionFor, framed, noteFor, snug, takePhoto } from './photo';
import { planSvg } from './plan';
import { Rig, type Shot } from './rig';
import { nextStep, startBuild, type Step } from './steps';

export interface LabHost {
  r: Renderer;
  fx: Effects;
  audio: Audio;
  ui: HTMLElement;
  modal: Modal;
  toasts: Toasts;
  input: Input;
  save: SaveData;
  persist(): void;
  reduced(): boolean;
  dog: Dog;
  mow(strip: [number, number, number, number] | null): void;
  exit(): void;
  /** Go to a challenge from wherever the player is: The List also opens over the title screen. */
  enter(id: string): void;
  settings(back: () => void): void;
}

const PLENTY = 99;

/** Free build: a ramp, a wall of cans and every part there is. */
const FREE: Challenge = {
  id: FREE_BUILD,
  name: 'Free build',
  ask: 'No goal. Every part, a ramp and a wall of cans.',
  hint: '',
  learn: { term: '', line: '' },
  mat: [-5, 0, 0],
  solids: [ramp(1, 0, 3.4, 0.8, 0.8)],
  props: CHALLENGES.find((c) => c.id === 'strike')!.props!.map((p) => ({ ...p, pos: [p.pos[0] + 5, p.pos[1], p.pos[2]] })),
  goal: { kind: 'reach', subject: 'machine', x: Infinity },
  stars: [
    { label: '', test: () => false },
    { label: '', test: () => false },
  ],
  time: 60,
  bin: Object.fromEntries(PARTS.filter((p) => p.buildable).map((p) => [p.id, PLENTY])),
  solve: () => newBlueprint('Free build'),
};

type Phase = 'intro' | 'build' | 'run' | 'miss' | 'won';

/** What the finger is carrying: a part from the tray, a rope with one end tied, or a piece of the machine. */
type Held =
  | { kind: 'part'; def: string; spots: Spot[]; pick: number }
  | { kind: 'link'; def: string; points: TiePoint[]; from: TiePoint | null; pick: number }
  | { kind: 'move'; def: string; uid: number; before: Blueprint; piece: Piece; spots: Spot[]; pick: number };

interface Press {
  id: number;
  x: number;
  y: number;
  moved: boolean;
  /** orbit the camera, aim at a dot, or drag a part around */
  mode: 'orbit' | 'aim' | 'drag';
  /** Lift the ghost clear of the fingertip. */
  lift: number;
  tray: boolean;
}

/** "It goes here." The same orange as the chosen dot. */
const GHOST = 0xffa51f;
/** A print, with the kid's handwriting on it. */
const polaroid = (p: { photo: string; name: string; note: string }, cls: string) =>
  h('figure', { class: `polaroid ${cls}` }, h('img', { src: p.photo, alt: `Photo of ${p.name}`, draggable: 'false' }), h('figcaption', { class: 'hand' }, p.name, h('small', {}, p.note)));

const kmh = (v: number) => `${Math.round(v * 3.6)} km/h`;
const metres = (v: number) => `${Math.max(0, v).toFixed(1)} m`;

export class Lab {
  active = false;
  private ch: Challenge = CHALLENGES[0];
  private phase: Phase = 'build';
  private bp: Blueprint = startBuild(CHALLENGES[0]);
  private opt: FitOptions = { mat: { x: 0.6, z: 0.3 } };
  /** What the challenge puts on the mat before you touch it. */
  private start: Blueprint = this.bp;
  private both = true;
  private held: Held | null = null;
  private sel: number | null = null;
  private undoStack: Blueprint[] = [];
  private redoStack: Blueprint[] = [];
  private misses = 0;
  private placed = 0;
  private step: Step | null = null;
  private hintOpen = false;

  private root = new THREE.Group();
  private course: Course | null = null;
  private view: BlueprintView | null = null;
  private ghost: BlueprintView | null = null;
  private ghostLift = 0;
  private cargo: THREE.Group | null = null;
  private dots: Dots;
  private trail: Trail;
  /** Props and wagons waiting on the course while you build. */
  private stage: { trial: Trial; view: WorldView } | null = null;
  private run: { trial: Trial; view: WorldView } | null = null;
  private acc = 0;
  private slow = 1;
  private endT = 0;
  private introT = 0;
  private pops: { o: THREE.Object3D; t: number }[] = [];
  private splashed = false;
  private wonAt: THREE.Vector3 | null = null;
  /** The switch on the remote was pressed. */
  private flip = false;

  private rig: Rig;
  /** The picture of this win, and what it added to the save (null until it is written down). */
  private photo: string | null = null;
  private banked: { gained: [boolean, boolean] } | null = null;
  private feel: Feedback;
  private press: Press | null = null;
  private fingers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private ray = new THREE.Raycaster();

  // interface
  private el: HTMLElement;
  private goalEl: HTMLElement;
  private hintBtn: HTMLButtonElement;
  private photoBtn: HTMLButtonElement;
  private card: HTMLElement;
  private tip: HTMLElement;
  private tools: HTMLElement;
  private context: HTMLElement;
  private undoBtn: HTMLButtonElement;
  private redoBtn: HTMLButtonElement;
  private goBtn: HTMLButtonElement;
  private tray: HTMLElement;
  private stickTip: HTMLElement;
  private liveText = '';

  constructor(private host: LabHost) {
    this.rig = new Rig(host.r);
    this.feel = { audio: host.audio, fx: host.fx, camera: host.r.camera, shake: (a) => !host.reduced() && this.rig.shake(a) };
    this.dots = new Dots(this.root);
    this.trail = new Trail(host.r.scene);
    this.root.visible = false;
    host.r.scene.add(this.root);

    this.goalEl = h('div', { class: 'lab-goal' });
    this.hintBtn = btn('Hint', () => this.toggleHint(), 'small lab-hint');
    this.photoBtn = btn('Photo', () => this.shoot(), 'small lab-hint');
    this.card = h('div', { class: 'lab-card hidden' });
    this.tip = h('div', { class: 'lab-tip hidden', role: 'status', 'aria-live': 'polite' });
    this.undoBtn = btn(icon('undo'), () => this.undo(), 'small round');
    this.undoBtn.setAttribute('aria-label', 'Undo');
    this.redoBtn = btn(icon('redo'), () => this.redo(), 'small round');
    this.redoBtn.setAttribute('aria-label', 'Redo');
    this.context = h('div', { class: 'lab-context' });
    this.goBtn = btn('GO', () => this.pressGo(), 'go lab-go');
    this.tools = h('div', { class: 'lab-tools' }, h('div', { class: 'lab-undo' }, this.undoBtn, this.redoBtn), this.context, this.goBtn);
    this.tray = h('div', { class: 'lab-tray', role: 'toolbar', 'aria-label': 'Parts' });
    this.stickTip = h('div', { class: 'hint-stick hidden' });
    this.el = h(
      'div',
      { class: 'lab hidden' },
      h('div', { class: 'lab-top' }, btn('List', () => this.showList(), 'small'), this.goalEl, this.hintBtn, this.photoBtn),
      this.tip,
      h('div', { class: 'lab-bottom' }, this.card, this.tools, this.tray),
      this.stickTip,
    );
    host.ui.append(this.el);
    // Everything that is not a button belongs to the world behind it.
    for (const el of [this.goalEl, this.card, this.tray]) for (const type of ['pointerdown', 'touchstart']) el.addEventListener(type, (e) => e.stopPropagation(), { passive: true });

    const canvas = host.r.canvas;
    canvas.addEventListener('pointerdown', (e) => this.active && this.down(e));
    window.addEventListener('pointermove', (e) => this.active && this.move(e));
    window.addEventListener('pointerup', (e) => this.active && this.up(e));
    window.addEventListener('pointercancel', (e) => this.active && this.cancel(e));
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.active) return;
        e.preventDefault();
        this.zoom(Math.exp(e.deltaY * 0.0012));
      },
      { passive: false },
    );
  }

  // ================================================================== in and out

  get id(): string {
    return this.ch.id;
  }

  private get free(): boolean {
    return this.ch === FREE;
  }

  /** Where the dog should wait: beside the action, never in it. */
  get sideline(): THREE.Vector3 {
    const x = this.run ? this.run.trial.subject().x : this.ch.mat[0] + 0.7;
    return new THREE.Vector3(x, 0, -1.25);
  }

  get focus(): THREE.Vector3 {
    return this.rig.look;
  }

  open(id: string) {
    const again = this.active && this.ch.id === id;
    this.close(false);
    this.ch = id === FREE_BUILD ? FREE : (CHALLENGES.find((c) => c.id === id) ?? CHALLENGES[0]);
    this.start = startBuild(this.ch);
    this.active = true;
    this.root.visible = true;
    this.el.classList.remove('hidden');
    this.host.input.enabled = false;
    const lens = this.host.r.lens;
    lens.across = 34;
    lens.min = 38;
    lens.max = 58;
    this.host.r.resize();
    this.opt = { mat: { x: 0.6, z: 0.3 }, up: this.ch.up };
    this.bp = clone(this.host.save.lab.builds[this.ch.id] ?? this.start);
    this.host.save.lab.last = this.ch.id;
    this.host.persist();
    this.undoStack = [];
    this.redoStack = [];
    this.misses = 0;
    this.placed = 0;
    this.course = new Course(this.ch);
    this.root.add(this.course.group);
    this.host.mow([Math.min(this.ch.mat[0], this.ch.rover?.pos[0] ?? 0) - 1.4, Math.max(this.goalPoint().x + 1.6, this.ch.mat[0] + 1.6), -1.5, 1.5]);
    this.setStage();
    this.toBuild();
    // The last challenge may have been left halfway through its opening shot.
    this.el.classList.remove('intro');
    this.rig.cut();
    this.rig.resetOwn();
    if (!again && !this.free && !this.host.reduced()) {
      this.phase = 'intro';
      this.introT = 0;
      this.el.classList.add('intro');
    }
    this.layout();
    this.aimCamera();
  }

  /** `leaving`: back to the title, not on to another challenge. */
  close(leaving = true) {
    if (!this.active) return;
    this.endRun();
    this.drop();
    this.stage?.view.root.removeFromParent();
    this.stage?.trial.free();
    this.stage = null;
    this.course?.dispose();
    this.course = null;
    this.view?.group.removeFromParent();
    this.view = null;
    this.trail.clear();
    this.active = false;
    if (!leaving) return;
    this.host.mow(null);
    this.root.visible = false;
    this.el.classList.add('hidden');
    this.host.input.enabled = true;
    this.rig.leave();
    Object.assign(this.host.r.lens, { across: 90, min: 62, max: 95 });
    this.host.r.resize();
  }

  /** The course with its props standing ready, but no machine: that is still being built. */
  private setStage() {
    const trial = new Trial({ ...this.ch, cargo: undefined }, { ...clone(this.bp), parts: [], connections: [], links: [] });
    const view = new WorldView(trial.sim);
    view.sync(0);
    this.root.add(view.root);
    this.stage = { trial, view };
  }

  // ================================================================== building

  private toBuild() {
    this.endRun();
    this.phase = 'build';
    this.step = null;
    this.hintOpen = false;
    this.card.classList.add('hidden');
    if (this.stage) this.stage.view.root.visible = true;
    this.rebuild();
    this.refresh();
  }

  private origin(): THREE.Vector3 {
    return new THREE.Vector3(...matOrigin(this.ch));
  }

  /** Redraw the machine. */
  private rebuild(added: number[] = []) {
    this.view?.group.removeFromParent();
    this.view = new BlueprintView(this.bp);
    this.view.group.position.copy(this.origin());
    this.root.add(this.view.group);
    this.pops = [];
    for (const u of added) {
      const o = this.view.parts.get(u);
      if (o) this.pops.push({ o, t: 0 });
    }
    if (this.sel !== null && !findPart(this.bp, this.sel)) this.sel = null;
    if (this.sel !== null) this.view.highlight(this.sel);
    this.cargo?.removeFromParent();
    this.cargo = null;
    if (this.ch.cargo) {
      this.cargo = partMesh(this.ch.cargo);
      this.root.add(this.cargo);
      const c = cargoSpot(this.bp, this.ch.cargo);
      this.cargo.position.copy(this.origin()).add(new THREE.Vector3(...c));
    }
  }

  private stock(def: string): number {
    if (this.free) return PLENTY;
    const start = this.start.parts.filter((p) => p.def === def).length;
    return (this.ch.bin[def] ?? 0) + start - this.bp.parts.filter((p) => p.def === def).length - (this.held?.kind === 'move' ? this.held.piece.parts.filter((p) => p.def === def).length : 0);
  }

  private remember(before: Blueprint) {
    this.undoStack.push(before);
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack = [];
  }

  private changed(added: number[] = []) {
    this.host.save.lab.builds[this.ch.id] = clone(this.bp);
    this.host.persist();
    this.rebuild(added);
    this.refresh();
  }

  private undo() {
    if (this.phase !== 'build') return;
    const last = this.undoStack.pop();
    if (!last) return;
    this.drop();
    this.redoStack.push(clone(this.bp));
    this.bp = last;
    this.sel = null;
    this.step = null;
    this.host.audio.play('detach');
    this.changed();
  }

  private redo() {
    if (this.phase !== 'build') return;
    const next = this.redoStack.pop();
    if (!next) return;
    this.drop();
    this.undoStack.push(clone(this.bp));
    this.bp = next;
    this.sel = null;
    this.step = null;
    this.host.audio.play('attach');
    this.changed();
  }

  private startOver() {
    this.remember(clone(this.bp));
    this.bp = clone(this.start);
    this.sel = null;
    this.host.audio.play('drop');
    this.changed();
  }

  /** Pick a part up from the tray. */
  private hold(def: string, quiet = false) {
    this.drop();
    this.sel = null;
    this.step = null;
    this.hintOpen = false;
    this.view?.highlight(null);
    if (this.stock(def) <= 0) {
      this.host.audio.play('error');
      this.say('Those are all on the machine already.');
      return;
    }
    if (!quiet) {
      this.host.audio.play('pickup');
      buzz(8);
    }
    if (getPart(def).link) {
      const points = tiePoints(this.bp, def, null, 14);
      if (!points.length) {
        this.host.audio.play('error');
        this.say('It needs two things to tie together. Build something first.');
        return;
      }
      this.held = { kind: 'link', def, points, from: null, pick: -1 };
    } else {
      const at = spots(this.bp, def, this.opt);
      if (!at.length) {
        this.host.audio.play('error');
        this.say(this.bp.parts.length ? 'There is no room left for that one.' : 'That needs something to sit on. Start with a plank or a crate.');
        return;
      }
      this.held = { kind: 'part', def, spots: this.trimTwins(def, at), pick: 0 };
      // The first piece only has one sensible place: just put it there.
      if (!this.bp.parts.length) {
        this.put();
        return;
      }
    }
    this.showGhost();
    this.refresh();
  }

  /** With both sides on, the far side takes care of itself: no dots there. */
  private trimTwins(def: string, all: Spot[]): Spot[] {
    if (!this.twin(def)) return all;
    const near = all.filter((s) => s.seat.normal.z > -0.5 || !all.some((t) => Math.abs(t.seat.point.x - s.seat.point.x) < 0.03 && Math.abs(t.seat.point.y - s.seat.point.y) < 0.03 && t.seat.normal.z > 0.5));
    return near.length ? near : all;
  }

  private twin(def: string): boolean {
    return this.both && pairs(def) && this.stock(def) >= 2;
  }

  private drop() {
    if (this.held?.kind === 'move') this.bp = this.held.before;
    const moving = this.held?.kind === 'move';
    this.held = null;
    this.ghost?.group.removeFromParent();
    this.ghost = null;
    this.ghostLift = 0;
    this.dots.show([]);
    if (moving) this.rebuild();
  }

  /** The machine as it would be with the part in hand on the chosen spot. */
  private preview(): { bp: Blueprint; uids: number[]; lifted: number } | null {
    const p = this.held;
    if (!p) return null;
    const bp = clone(this.bp);
    if (p.kind === 'part') {
      const r = place(bp, p.spots[p.pick], this.opt, this.twin(p.def));
      return { bp, ...r };
    }
    if (p.kind === 'move') {
      const piece: Piece = { ...p.piece, parts: p.piece.parts.map((x) => ({ ...x })), connections: p.piece.connections.map((x) => ({ ...x })), links: [...p.piece.links] };
      reattach(bp, piece, p.spots[p.pick].pl);
      const lifted = liftOntoBench(bp, p.uid);
      return { bp, uids: piece.parts.map((x) => x.uid), lifted };
    }
    return null;
  }

  private showGhost() {
    this.ghost?.group.removeFromParent();
    this.ghost = null;
    const p = this.held;
    if (!p) return;
    const v = this.preview();
    this.ghostLift = 0;
    if (v) {
      const keep = new Set(v.uids);
      this.ghost = new BlueprintView({ ...v.bp, parts: v.bp.parts.filter((x) => keep.has(x.uid)), connections: [], links: [] });
      this.ghost.setGhost(GHOST);
      this.ghost.group.position.copy(this.origin());
      this.root.add(this.ghost.group);
      this.ghostLift = v.lifted;
    }
    this.placeDots();
  }

  private placeDots() {
    const p = this.held;
    if (!p) return this.dots.show([]);
    const o = this.origin();
    const pts = p.kind === 'link' ? p.points.map((t) => ({ at: t.point, n: null })) : p.spots.map((s) => ({ at: s.seat.point, n: s.seat.normal }));
    this.dots.show(
      pts.map(({ at, n }) => {
        const q = at.clone().add(o);
        if (n) q.addScaledVector(n, 0.03);
        q.y += this.ghostLift;
        return q;
      }),
      p.pick,
      p.kind === 'link' && p.from ? p.from.point.clone().add(o) : null,
    );
  }

  /** Put the part down on the chosen spot. */
  private put() {
    const p = this.held;
    if (!p) return;
    const A = this.host.audio;
    if (p.kind === 'link') {
      const pt = p.points[p.pick];
      if (!pt) return;
      if (!p.from) {
        const points = tiePoints(this.bp, p.def, pt, 14);
        if (!points.length) {
          A.play('error');
          this.say('It cannot reach anything from there. Try another spot.');
          return;
        }
        this.held = { ...p, from: pt, points, pick: -1 };
        A.play('click');
        buzz(8);
        this.showGhost();
        this.refresh();
        return;
      }
      const before = clone(this.bp);
      const r = addLink(this.bp, p.def, p.from, pt);
      if (!r.ok) {
        A.play('error');
        this.say(r.reason ?? 'That will not reach.');
        return;
      }
      this.remember(before);
      A.play('tie');
      buzz(14);
      this.keepGoing(p.def, [r.uid!]);
      return;
    }
    if (p.kind === 'move') {
      const v = this.preview()!;
      this.held = null;
      this.drop();
      this.remember(p.before);
      this.bp = v.bp;
      restOnBench(this.bp);
      this.sel = p.uid;
      this.clunk(v.uids);
      this.changed(v.uids);
      return;
    }
    const before = clone(this.bp);
    const v = this.preview()!;
    this.remember(before);
    this.bp = v.bp;
    this.clunk(v.uids);
    this.keepGoing(p.def, v.uids);
  }

  /** Keep the same part in hand while there are more of them and somewhere to put them. */
  private keepGoing(def: string, added: number[]) {
    this.placed++;
    this.drop();
    this.changed(added);
    const more = !this.free && this.stock(def) > 0 && (getPart(def).link ? tiePoints(this.bp, def, null).length : spots(this.bp, def, this.opt).length) > 0;
    if (more && this.bp.parts.length > 1) this.hold(def, true);
  }

  private clunk(uids: number[]) {
    const p = findPart(this.bp, uids[0]);
    const at = p ? this.origin().add(new THREE.Vector3(...p.p)) : this.origin();
    this.host.audio.play('attach', at);
    buzz(14);
    if (p) this.host.fx.emit('dust', at, 5, { speed: 0.5 });
  }

  private select(uid: number | null) {
    this.sel = uid;
    this.view?.highlight(uid);
    if (uid !== null) {
      this.host.audio.play('click');
      buzz(8);
    }
    this.refresh();
  }

  /** Lift the selected part (and whatever rides on it) to put it somewhere else. */
  private startMove(uid: number): boolean {
    const part = findPart(this.bp, uid);
    if (!part || getPart(part.def).link) return false;
    const before = clone(this.bp);
    const piece = detach(this.bp, uid)!;
    const at = spots(this.bp, part.def, this.opt);
    if (!at.length) {
      this.bp = before;
      return false;
    }
    this.held = { kind: 'move', def: part.def, uid, before, piece, spots: at, pick: 0 };
    this.host.audio.play('detach');
    this.rebuild();
    this.showGhost();
    this.refresh();
    return true;
  }

  private takeOff(uid: number) {
    this.remember(clone(this.bp));
    detach(this.bp, uid);
    restOnBench(this.bp);
    this.sel = null;
    this.host.audio.play('detach');
    buzz(10);
    this.changed();
  }

  private turnPart(uid: number) {
    const before = clone(this.bp);
    if (!turn(this.bp, uid, this.opt)) {
      this.host.audio.play('error');
      return;
    }
    this.remember(before);
    restOnBench(this.bp);
    this.host.audio.play('ratchet');
    this.changed([uid]);
  }

  private setting(uid: number, s: { reverse?: boolean; delay?: number; length?: number }) {
    this.remember(clone(this.bp));
    const p = findPart(this.bp, uid)!;
    p.settings = { ...p.settings, ...s };
    this.host.audio.play('click');
    this.changed();
  }

  // ================================================================== running

  private pressGo() {
    if (this.phase === 'intro') this.skipIntro();
    if (this.phase === 'run') return this.stop();
    if (this.phase === 'won' || this.phase === 'miss') this.toBuild();
    if (this.held) this.drop();
    if (!this.bp.parts.length && !this.ch.rover) {
      this.host.audio.play('error');
      this.say('Build something first. Tap a part below.');
      return;
    }
    this.go();
  }

  private go() {
    this.sel = null;
    this.step = null;
    this.hintOpen = false;
    this.endRun();
    this.trail.clear();
    const trial = new Trial(this.ch, clone(this.bp));
    const view = new WorldView(trial.sim);
    view.sync(0);
    this.root.add(view.root);
    this.run = { trial, view };
    if (this.stage) this.stage.view.root.visible = false;
    this.view!.group.visible = false;
    if (this.cargo) this.cargo.visible = false;
    this.phase = 'run';
    this.banked = null;
    this.photo = null;
    this.acc = 0;
    this.slow = 1;
    this.endT = 0;
    this.splashed = false;
    this.liveText = '';
    this.rig.resetOwn();
    if (this.steered) {
      this.host.input.enabled = true;
      this.host.input.reset();
    }
    trial.go();
    this.host.audio.play('go');
    this.host.audio.play('whoosh');
    buzz(20);
    this.refresh();
  }

  /** There is a remote on board, so somebody has to drive. */
  private get steered(): boolean {
    return this.bp.parts.some((p) => p.def === 'rc_receiver');
  }

  private endRun() {
    if (!this.run) return;
    if (this.phase === 'won') this.bank();
    this.run.view.root.removeFromParent();
    this.run.trial.free();
    this.run = null;
    this.host.input.enabled = false;
    this.host.input.reset();
  }

  private stop() {
    this.host.audio.play('drop');
    if (this.free) this.score(this.run!.trial.stats);
    this.toBuild();
  }

  private stepRun(dt: number) {
    const run = this.run;
    if (!run) return;
    const { trial, view } = run;
    const inp = emptyInput();
    if (this.steered && this.phase === 'run') {
      inp.rc.throttle = this.host.input.move.y;
      inp.rc.steer = this.host.input.move.x;
      inp.rc.action = this.flip;
      this.flip = false;
    }
    this.acc = Math.min(0.06, this.acc + dt * this.slow);
    while (this.acc >= DT) {
      this.acc -= DT;
      for (const e of trial.step(inp)) eventFeedback(this.feel, e);
      inp.rc.action = false;
    }
    view.sync(dt * this.slow);
    machineSounds(this.feel, trial.sim);
    machineEffects(this.feel, trial.sim, dt);
    const at = trial.subject();
    if (this.phase === 'run') {
      if (trial.state === 'running') this.trail.add(at);
      if (this.ch.wind) this.blow();
      this.live(trial);
      // A bridge looks its best with somebody on it, and by the finish line nobody is.
      if (this.ch.rover && !this.photo && at.x > this.ch.mat[0]) this.photo = this.expose();
      if (trial.state === 'won') this.win(trial);
      else if (trial.state === 'over') this.miss(trial);
    }
    if (this.ch.solids.some((s) => s.vis === 'c_pool')) this.splash(trial);
  }

  /** You can see the wind: streaks racing across the mat. */
  private blow() {
    if (Math.random() > 0.7) return;
    const [mx, my, mz] = this.ch.mat;
    const from = new THREE.Vector3(mx - 2.2, my + Math.random() * 3.4, mz + (Math.random() - 0.5) * 1.6);
    this.host.fx.emit('air', from, 2, { dir: new THREE.Vector3(1, 0, 0), speed: 2.2 });
  }

  private splash(trial: Trial) {
    if (this.splashed) return;
    const pool = this.ch.solids.find((s) => s.vis === 'c_pool')!;
    const wet = [trial.cargo?.rb, ...(trial.machine?.bodies.map((b) => b.rb) ?? [])];
    for (const rb of wet) {
      if (!rb) continue;
      const p = toV(rb.translation());
      if (Math.hypot(p.x - pool.pos[0], p.z - pool.pos[2]) > pool.r! - 0.05 || p.y > 0.35) continue;
      this.splashed = true;
      this.host.audio.play('land', p, 1);
      for (let i = 0; i < 26; i++) {
        const a = (i / 26) * Math.PI * 2;
        this.host.fx.emit('water', new THREE.Vector3(p.x, 0.2, p.z), 2, { dir: new THREE.Vector3(Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35), speed: 2.6 });
      }
      return;
    }
  }

  private live(t: Trial) {
    const g = this.ch.goal;
    const s = t.stats;
    let big = '';
    let small = `${s.time.toFixed(1)} s`;
    if (this.free) {
      big = kmh(s.speed);
      small = `${metres(s.far - s.from)} away, ${metres(s.height)} high`;
    } else if (g.kind === 'reach') big = `${metres(g.x - s.x)} to go`;
    else if (g.kind === 'knock') big = `${s.downed} of ${g.count} cans`;
    else if (g.kind === 'lift') big = `${metres(s.y)} up`;
    else if (g.kind === 'stand') big = `${Math.max(0, (g.hold ?? 0) - s.held).toFixed(1)} s to go`;
    else if (g.subject === 'prize') big = `Ball is ${metres(Math.hypot(t.subject().x - g.at[0], t.subject().z - g.at[2]))} away`;
    else big = 'Fling!';
    if (g.kind === 'stand') small = `${metres(t.machineTop())} tall`;
    const html = `<b class="lab-live">${big}</b><span class="lab-clock">${small}</span>`;
    if (html === this.liveText) return;
    this.liveText = html;
    this.goalEl.innerHTML = html;
  }

  private win(trial: Trial) {
    // The picture is of the very moment, before the confetti goes up in front of it.
    this.photo ??= this.expose();
    this.phase = 'won';
    this.endT = 0;
    const at = trial.subject();
    this.wonAt = at.clone();
    if (!this.host.reduced()) this.slow = 0.3;
    this.host.audio.play('success');
    this.host.audio.play('cheer');
    buzz(40);
    for (const dz of [-0.9, 0, 0.9]) this.host.fx.emit('confetti', at.clone().add(new THREE.Vector3(0, 0.4, dz)), 40);
    this.host.dog.party();
    this.refresh();
  }

  private expose(): string | null {
    // The breadcrumbs are for the player, not for the picture.
    const { group } = this.trail;
    const was = group.visible;
    group.visible = false;
    const about = this.run ? framed(this.run.trial, this.run.view) : snug(new THREE.Box3().setFromObject(this.view!.group), this.origin());
    const photo = takePhoto(this.host.r, this.ch, about, this.host.dog);
    group.visible = was;
    return photo;
  }

  /** Free build: the player is the one with the camera. On the mat, mid-air or in bits on the lawn, it is all worth keeping. */
  private shoot() {
    if (!this.free || !this.bp.parts.length) return;
    const { save } = this.host;
    if (save.lab.snaps.length >= MAX_SNAPS) {
      this.host.audio.play('error');
      return this.say('The wall is full. Take a photo down in The List first.');
    }
    if (this.phase === 'build') {
      this.drop();
      this.select(null);
    }
    const photo = this.expose();
    if (!photo) return;
    const snap: Snap = { photo, name: captionFor(this.ch, this.bp), note: noteFor(this.ch, this.run?.trial.stats ?? null), at: Date.now() };
    keepSnap(save, snap);
    this.host.persist();
    this.click();
    this.el.querySelector('.lab-print')?.remove();
    const print = polaroid(snap, 'lab-print');
    this.el.append(print);
    setTimeout(() => print.remove(), 3400);
    if (save.lab.snaps.length === 1) this.say('That one is going up in The List.');
  }

  /** Click. */
  private click() {
    this.host.audio.play('shutter');
    if (this.host.reduced()) return;
    const flash = h('div', { class: 'lab-flash' });
    this.el.append(flash);
    setTimeout(() => flash.remove(), 500);
  }

  /** Write the win down, once. Leaving before the card shows must not lose it. */
  private bank(): { gained: [boolean, boolean] } {
    if (this.banked) return this.banked;
    const s = this.run!.trial.stats;
    this.banked = labFinish(this.host.save, this.ch.id, [this.ch.stars[0].test(s), this.ch.stars[1].test(s)], s.time, this.photo);
    this.host.persist();
    return this.banked;
  }

  private showWin() {
    const s = this.run!.trial.stats;
    const { gained } = this.bank();
    const have = this.host.save.lab.done[this.ch.id].extra;
    const i = CHALLENGES.indexOf(this.ch);
    const next = labNext(this.host.save, i);
    const goals: [string, boolean, boolean][] = [
      ['Done', true, true],
      [this.ch.stars[0].label, have[0], gained[0]],
      [this.ch.stars[1].label, have[1], gained[1]],
    ];
    const stars = h(
      'ul',
      { class: 'lab-won-stars' },
      ...goals.map(([label, got, fresh], n) => h('li', { class: `${got ? 'got' : ''} ${fresh ? 'fresh' : ''}`, style: `--n:${n}`, html: `${icon('star')}<span>${label}</span>` })),
    );
    goals.forEach(([, , fresh], n) => fresh && setTimeout(() => this.phase === 'won' && this.host.audio.play('stamp'), 200 + n * 260));
    const all = have[0] && have[1];
    const facts = this.ch.goal.kind === 'knock' ? `${s.downed} of ${s.props} cans` : this.ch.goal.kind === 'stand' ? `${metres(s.height)} tall` : `${s.time.toFixed(1)} seconds`;
    this.card.replaceChildren(
      ...(this.photo ? [polaroid({ photo: this.photo, name: captionFor(this.ch, this.bp), note: noteFor(this.ch, s) }, 'lab-shot')] : []),
      h('h2', {}, this.ch.name, h('small', {}, `${facts}, ${s.parts} ${s.parts === 1 ? 'part' : 'parts'}`)),
      stars,
      h('p', { class: 'lab-learn', html: `<b>${this.ch.learn.term}</b> ${this.ch.learn.line}` }),
      h(
        'div',
        { class: 'row' },
        btn(all ? 'Build it again' : 'Get more stars', () => this.toBuild()),
        next === null ? btn('Free build', () => this.open(FREE_BUILD), 'go') : btn(`Next: ${CHALLENGES[next].name}`, () => this.open(CHALLENGES[next].id), 'go'),
      ),
    );
    this.card.className = 'lab-card won';
    this.layout();
  }

  private miss(trial: Trial) {
    this.phase = 'miss';
    this.misses++;
    const s = trial.stats;
    const at = trial.subject();
    const g = this.ch.goal;
    if (this.free) {
      const news = this.score(s);
      this.card.replaceChildren(
        h('p', { class: 'lab-says' }, `${metres(s.far - s.from)} away, ${kmh(s.speed)} at best, ${metres(s.height)} high.`),
        ...(news ? [h('p', { class: 'lab-learn' }, news)] : []),
        h('div', { class: 'row' }, btn('Go again', () => this.pressGo()), btn('Change it', () => this.toBuild(), 'primary')),
      );
    } else {
      if (g.kind === 'reach' && s.far - s.from > 0.4) this.trail.label(metres(s.far - s.from), at, false);
      if (g.kind === 'lift' && s.height > 0.6) this.trail.label(metres(s.height), at, false);
      this.card.replaceChildren(
        h('p', { class: 'lab-says' }, explain(this.ch, this.bp, s)),
        h(
          'div',
          { class: 'row' },
          btn('Go again', () => this.pressGo()),
          ...(this.misses >= 2
            ? [
                btn('Hint', () => {
                  this.toBuild();
                  this.toggleHint();
                }),
              ]
            : []),
          btn('Change it', () => this.toBuild(), 'primary'),
        ),
      );
    }
    this.card.className = 'lab-card';
    this.host.audio.play('hmm');
    this.host.input.enabled = false;
    this.host.input.reset();
    this.refresh();
  }

  /** Free build keeps records. Returns the good news, if any. */
  private score(s: RunStats): string {
    const r = this.host.save.lab.records;
    const news: string[] = [];
    const now = { speed: s.speed, far: s.far - s.from, height: s.height };
    if (now.speed > r.speed + 0.1) news.push(`fastest ${kmh((r.speed = now.speed))}`);
    if (now.far > r.far + 0.1) news.push(`furthest ${metres((r.far = now.far))}`);
    if (now.height > r.height + 0.05) news.push(`highest ${metres((r.height = now.height))}`);
    if (!news.length) return '';
    this.host.persist();
    this.host.audio.play('discover');
    return `New record: ${news.join(', ')}.`;
  }

  // ================================================================== help

  private toggleHint() {
    if (this.phase === 'intro') this.skipIntro();
    if (this.phase !== 'build') this.toBuild();
    this.host.audio.play('ui');
    this.drop();
    if (this.hintOpen || this.step) {
      this.hintOpen = false;
      this.step = null;
    } else this.hintOpen = true;
    this.select(null);
  }

  /** Lay the next piece of a good answer out on the mat, see-through, until it is put on. */
  private showStep() {
    this.drop();
    this.hintOpen = false;
    this.step = nextStep(this.ch, this.bp);
    if (!this.step) {
      this.refresh();
      this.say('That is one way to do it. Press GO.');
      return;
    }
    const keep = new Set(this.step.added);
    this.ghost = new BlueprintView({ ...this.step.after, parts: this.step.after.parts.filter((p) => keep.has(p.uid)), connections: [] });
    this.ghost.setGhost(GHOST);
    this.ghost.group.position.copy(this.origin());
    this.root.add(this.ghost.group);
    this.host.audio.play('ui');
    this.refresh();
  }

  private takeStep() {
    const s = this.step;
    if (!s) return;
    this.remember(clone(this.bp));
    this.drop();
    this.bp = clone(s.after);
    this.placed++;
    this.clunk(s.added);
    this.changed(s.added);
    this.showStep();
  }

  private sayT = 0;
  private sayText = '';
  private say(text: string) {
    this.sayText = text;
    this.sayT = 3.6;
    this.refreshTip();
  }

  /** The one line of help that fits what is going on right now. */
  private tipText(): string {
    if (this.sayT > 0) return this.sayText;
    if (this.phase !== 'build' || this.hintOpen || this.step) return '';
    const p = this.held;
    const green = !Object.keys(this.host.save.lab.done).length;
    if (p?.kind === 'link') return p.from ? 'Now tap where the other end goes.' : 'Tap where one end goes.';
    if (p?.kind === 'move') return 'Let go on a spot.';
    if (p) return green || this.placed < 1 ? 'Tap a glowing spot to put it on.' : '';
    if (this.sel !== null) return getPart(findPart(this.bp, this.sel)!.def).link ? '' : 'Drag it to move it.';
    if (!this.bp.parts.length) return this.ch.rover ? 'The gap is yours. Tap a part to start.' : 'Tap a part to start.';
    if (green && this.ch.id === 'downhill') return this.bp.parts.length < 4 ? 'It has no front wheels. Tap the wheel.' : 'All set. Press GO.';
    return '';
  }

  private refreshTip() {
    const t = this.tipText();
    if (this.tip.textContent !== t) this.tip.textContent = t;
    this.tip.classList.toggle('hidden', !t);
  }

  // ================================================================== the interface

  private refresh() {
    const build = this.phase === 'build' || this.phase === 'intro';
    this.el.dataset.phase = this.phase;
    this.undoBtn.disabled = !this.undoStack.length;
    this.redoBtn.disabled = !this.redoStack.length;
    this.goBtn.innerHTML = this.phase === 'run' ? 'STOP' : 'GO';
    this.goBtn.classList.toggle('danger', this.phase === 'run');
    const green = !Object.keys(this.host.save.lab.done).length;
    this.goBtn.classList.toggle('ready', build && green && !this.held && this.ch.id === 'downhill' && this.bp.parts.length >= 5);
    this.hintBtn.classList.toggle('hidden', this.free || !build);
    this.photoBtn.classList.toggle('hidden', !this.free || !this.bp.parts.length);
    if (this.phase !== 'run') this.showGoal();
    if (build) {
      this.fillTray();
      this.fillContext();
    } else if (this.phase === 'run' && this.free && this.steered) this.context.replaceChildren(btn('Switch', () => (this.flip = true), 'small'));
    else this.context.replaceChildren();
    if (build) this.fillHint();
    if (this.phase === 'run' || this.phase === 'won') this.card.classList.add('hidden');
    const steer = this.phase === 'run' && this.steered;
    this.stickTip.textContent = this.host.input.touchMode ? 'Drag here to drive' : 'Drive with W A S D or the arrow keys';
    this.stickTip.classList.toggle('hidden', !steer);
    this.refreshTip();
    this.layout();
  }

  private showGoal() {
    const n = CHALLENGES.indexOf(this.ch);
    const r = this.host.save.lab.records;
    if (this.free) {
      const best = r.speed ? `Best so far: ${kmh(r.speed)}, ${metres(r.far)} away, ${metres(r.height)} high` : 'Your records will show up here.';
      this.goalEl.replaceChildren(h('b', {}, this.ch.name), h('p', {}, this.ch.ask), h('small', {}, best));
      return;
    }
    const got = this.host.save.lab.done[this.ch.id];
    const star = (label: string, on: boolean) => h('span', { class: on ? 'got' : '', html: `${icon('star')}${label}` });
    this.goalEl.replaceChildren(
      h('b', {}, `${n + 1}. ${this.ch.name}`),
      h('p', {}, this.ch.ask),
      h('div', { class: 'lab-stars' }, star(this.ch.stars[0].label, !!got?.extra[0]), star(this.ch.stars[1].label, !!got?.extra[1])),
    );
  }

  private fillTray() {
    const defs = Object.keys(this.ch.bin);
    for (const p of this.start.parts) if (!defs.includes(p.def) && this.stock(p.def) > 0) defs.push(p.def);
    const wanted = this.wanted();
    const slots = defs.map((id) => {
      const n = this.stock(id);
      const d = getPart(id);
      const on = this.held?.kind !== 'move' && this.held?.def === id;
      const b = h('button', { class: `slot ${on ? 'active' : ''} ${n <= 0 ? 'empty' : ''} ${wanted === id ? 'wanted' : ''}`, 'aria-label': `${d.name}, ${this.free ? 'plenty' : `${n} left`}`, 'aria-pressed': on ? 'true' : 'false' });
      b.append(h('img', { src: partThumb(this.host.r.renderer, id), alt: '', draggable: 'false' }), h('span', { class: 'name' }, d.name));
      if (!this.free) b.append(h('span', { class: 'count' }, String(n)));
      b.addEventListener('pointerdown', (e) => this.trayDown(e, id));
      b.addEventListener('click', (e) => e.detail === 0 && this.tapSlot(id));
      return b;
    });
    const x = this.tray.scrollLeft;
    this.tray.replaceChildren(...slots);
    this.tray.scrollLeft = x;
  }

  /** The slot worth pointing at: the very first part of the very first challenge. */
  private wanted(): string | null {
    if (this.held || this.step || Object.keys(this.host.save.lab.done).length) return null;
    return this.ch.id === 'downhill' && this.bp.parts.length < 4 ? 'lawn_wheel' : null;
  }

  private fillContext() {
    const out: HTMLElement[] = [];
    const p = this.held;
    if (p && p.kind !== 'move') {
      if (pairs(p.def) && this.stock(p.def) >= 2 && this.bp.parts.length) {
        out.push(
          btn(this.both ? 'Both sides' : 'One side', () => {
            this.both = !this.both;
            this.host.audio.play('click');
            this.hold(p.def, true);
          }, `small ${this.both ? 'on' : ''}`),
        );
      }
    } else if (this.sel !== null && !p) {
      const uid = this.sel;
      const part = findPart(this.bp, uid)!;
      const d = getPart(part.def);
      out.push(h('span', { class: 'lab-name' }, d.name));
      if (turnable(this.bp, uid, this.opt)) out.push(btn('Turn', () => this.turnPart(uid), 'small'));
      if (d.behaviors.some((b) => b.type === 'motor')) out.push(btn('Reverse', () => this.setting(uid, { reverse: !part.settings?.reverse }), `small ${part.settings?.reverse ? 'on' : ''}`));
      if (part.def === 'timer') {
        const v = part.settings?.delay ?? 3;
        out.push(btn(`${v} seconds`, () => this.setting(uid, { delay: v >= 8 ? 1 : v + 1 }), 'small'));
      }
      if (d.link?.kind === 'rope') {
        const v = part.settings?.length ?? d.link.length;
        out.push(btn('Shorter', () => this.setting(uid, { length: Math.max(0.3, v - 0.25) }), 'small'), btn('Longer', () => this.setting(uid, { length: Math.min(d.link!.maxSpan, v + 0.25) }), 'small'));
      }
      out.push(btn('Take off', () => this.takeOff(uid), 'small'));
    } else if (!p && !this.step) {
      if (this.free) {
        out.push(
          btn(this.opt.up ? 'Planks stand up' : 'Planks lie flat', () => {
            this.opt = { ...this.opt, up: !this.opt.up };
            this.host.audio.play('click');
            this.refresh();
          }, 'small'),
        );
      }
      if (JSON.stringify(this.bp.parts.map((x) => x.p)) !== JSON.stringify(this.start.parts.map((x) => x.p))) out.push(btn('Start over', () => this.startOver(), 'small'));
    }
    this.context.replaceChildren(...out);
  }

  private fillHint() {
    if (this.step) {
      const n = this.step.added.length;
      const name = getPart(this.step.def).name;
      this.card.replaceChildren(
        h('p', { class: 'lab-says' }, n > 1 ? `Next up: ${name}, ${n} of them.` : `Next up: ${name}.`),
        h('div', { class: 'row' }, btn('Leave it to me', () => this.toggleHint()), btn(n > 1 ? 'Put them on' : 'Put it on', () => this.takeStep(), 'primary')),
      );
    } else if (this.hintOpen) {
      this.card.replaceChildren(h('p', { class: 'lab-says' }, this.ch.hint), h('div', { class: 'row' }, btn('Show me', () => this.showStep()), btn('Got it', () => this.toggleHint(), 'primary')));
    } else {
      this.card.classList.add('hidden');
      return;
    }
    this.card.className = 'lab-card';
  }

  /** Tell the camera which parts of the screen are covered. */
  private layout() {
    const top = this.goalEl.parentElement!.getBoundingClientRect();
    const bottom = this.el.querySelector('.lab-bottom')!.getBoundingClientRect();
    const under = window.innerHeight - bottom.top;
    const tip = this.tip.classList.contains('hidden') ? 0 : 20;
    if (window.innerHeight <= 480) {
      // A phone on its side has no height to spare: results sit to the right, and the goal may overlap the sky.
      const card = this.phase === 'won' || this.phase === 'miss';
      this.rig.cover(card ? 10 : top.bottom * 0.6, card ? 10 : under + tip, card ? this.card.getBoundingClientRect().width + (this.phase === 'won' && this.photo ? 120 : 0) : 0);
    } else this.rig.cover(top.bottom + 4, under + tip);
    this.tip.style.bottom = `${under + 8}px`;
  }

  showList() {
    this.host.audio.play('ui');
    if (this.phase === 'won' && this.run) this.bank();
    const s = this.host.save;
    const total = CHALLENGES.reduce((n, c) => n + labStars(s, c.id), 0);
    const pick = (id: string) => this.host.enter(id);
    const pins = CHALLENGES.map((c, i) => {
      const lock = labLock(s, i);
      const n = labStars(s, c.id);
      const photo = s.lab.done[c.id]?.photo;
      const b = btn(
        `<span class="pic">${photo ? `<img src="${photo}" alt="" draggable="false">` : planSvg(c)}${lock ? icon('lock') : ''}</span><span class="t"><b>${i + 1}.</b> ${c.name}</span>${lock ? `<small>Finish ${lock} more</small>` : `<span class="s" role="img" aria-label="${n} of 3 stars">${[0, 1, 2].map((k) => `<i class="${k < n ? 'got' : ''}">${icon('star')}</i>`).join('')}</span>`}`,
        () => (lock ? this.host.audio.play('error') : pick(c.id)),
        `lab-pin ${lock ? 'locked' : ''} ${this.active && this.ch === c ? 'here' : ''}`,
      );
      if (lock) b.setAttribute('aria-disabled', 'true');
      return b;
    });
    const free = btn(`<span class="pic">${icon('flask')}</span><span class="t">Free build</span><small>Just build</small>`, () => pick(FREE_BUILD), `lab-pin free ${this.active && this.free ? 'here' : ''}`);
    const snaps = [...s.lab.snaps].reverse().map((p) => {
      const b = btn('', () => this.showSnap(p), 'lab-pin snap');
      b.append(h('span', { class: 'pic' }, h('img', { src: p.photo, alt: '', draggable: 'false' })), h('span', { class: 't hand' }, p.name));
      return b;
    });
    const again = () => this.showList();
    this.host.modal.show(
      [
        h('div', { class: 'lab-list-head' }, h('h2', {}, 'The List'), h('span', {}, `${total} of ${CHALLENGES.length * 3} stars`)),
        h('div', { class: 'lab-wall' }, ...pins, free, ...snaps),
        h(
          'div',
          { class: 'row' },
          btn('Settings', () => this.host.settings(again)),
          ...(this.active ? [btn('Title screen', () => this.leave())] : []),
          btn(this.active ? 'Keep building' : 'Close', () => this.host.modal.hide(), 'primary'),
        ),
      ],
      'list',
    );
    this.host.modal.el.querySelector('.lab-pin.here')?.scrollIntoView({ block: 'center' });
  }

  /** Take a free build photo off the wall for a proper look. */
  private showSnap(p: Snap) {
    this.host.audio.play('ui');
    let sure = false;
    const down = btn('Take it down', () => {
      if (!sure) {
        sure = true;
        down.textContent = 'Really? Take it down';
        return;
      }
      const { lab } = this.host.save;
      lab.snaps = lab.snaps.filter((x) => x !== p);
      this.host.persist();
      this.showList();
    });
    this.host.modal.show([polaroid(p, 'big'), h('div', { class: 'row' }, down, btn('Back', () => this.showList(), 'primary'))], 'photo');
  }

  private leave() {
    this.host.modal.hide();
    this.close();
    this.host.exit();
  }

  // ================================================================== fingers and mouse

  private screen(at: THREE.Vector3): { x: number; y: number } | null {
    const v = at.clone().project(this.host.r.camera);
    if (v.z > 1) return null;
    return { x: ((v.x + 1) / 2) * window.innerWidth, y: ((1 - v.y) / 2) * window.innerHeight };
  }

  /** The dot nearest a point on the screen. */
  private nearest(x: number, y: number): { i: number; d: number } {
    let best = { i: -1, d: Infinity };
    this.dots.at.forEach((p, i) => {
      const s = this.screen(p);
      if (!s) return;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < best.d) best = { i, d };
    });
    return best;
  }

  private partAt(x: number, y: number): number | null {
    if (!this.view) return null;
    // Ropes are thin: go by distance on the screen.
    const o = this.origin();
    for (const l of this.bp.links) {
      const [a, b] = linkWorldEnds(this.bp, l).map((p) => this.screen(p.add(o)));
      if (!a || !b) continue;
      const len = Math.max(1, (b.x - a.x) ** 2 + (b.y - a.y) ** 2);
      const t = THREE.MathUtils.clamp(((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / len, 0, 1);
      if (Math.hypot(a.x + (b.x - a.x) * t - x, a.y + (b.y - a.y) * t - y) < 14) return l.part;
    }
    // A fingertip is wider than a ray.
    for (const [dx, dy] of [[0, 0], [12, 0], [-12, 0], [0, 12], [0, -12]]) {
      this.ray.setFromCamera(new THREE.Vector2(((x + dx) / window.innerWidth) * 2 - 1, 1 - ((y + dy) / window.innerHeight) * 2), this.host.r.camera);
      for (const hit of this.ray.intersectObjects([...this.view.parts.values()], true)) {
        let g: THREE.Object3D | null = hit.object;
        while (g && g.userData.uid === undefined) g = g.parent;
        if (g) return g.userData.uid as number;
      }
    }
    return null;
  }

  private aim(x: number, y: number) {
    const p = this.held;
    if (!p) return;
    const n = this.nearest(x, y);
    if (n.i < 0 || n.i === p.pick) return;
    p.pick = n.i;
    this.host.audio.play('ui', undefined, 0.4);
    this.showGhost();
  }

  private down(e: PointerEvent) {
    this.host.audio.unlock();
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.phase === 'intro') return this.skipIntro();
    if (this.steered && this.phase === 'run') return;
    if (this.fingers.size > 1) {
      // A second finger always means the camera.
      if (this.press?.mode === 'drag') this.release(false);
      this.press = null;
      this.pinch = this.spread();
      return;
    }
    const near = this.held ? this.nearest(e.clientX, e.clientY) : null;
    const mode: Press['mode'] = near && near.d < 48 ? 'aim' : 'orbit';
    this.press = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, mode, lift: 0, tray: false };
    if (mode === 'aim') this.aim(e.clientX, e.clientY);
    else if (!this.held && this.phase === 'build' && this.sel !== null && this.partAt(e.clientX, e.clientY) === this.sel) this.press.mode = 'drag';
  }

  private spread(): number {
    const [a, b] = [...this.fingers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private move(e: PointerEvent) {
    const f = this.fingers.get(e.pointerId);
    if (f) Object.assign(f, { x: e.clientX, y: e.clientY });
    if (this.fingers.size > 1) {
      const d = this.spread();
      if (this.pinch > 0 && d > 0) this.zoom(this.pinch / d);
      this.pinch = d;
      return;
    }
    const p = this.press;
    if (!p || p.id !== e.pointerId) {
      // A mouse shows where the part would go before it is pressed.
      if (!p && this.held && e.pointerType === 'mouse' && e.target === this.host.r.canvas && this.nearest(e.clientX, e.clientY).d < 90) this.aim(e.clientX, e.clientY);
      return;
    }
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (!p.moved) {
      if (Math.hypot(dx, dy) < 9) return;
      p.moved = true;
      if (p.mode === 'drag' && !p.tray) {
        if (!this.startMove(this.sel!)) p.mode = 'orbit';
      }
    }
    if (p.mode === 'orbit') {
      this.rig.own.yaw -= dx * 0.007;
      this.rig.own.pitch += dy * 0.005;
      this.rig.own.pitch = THREE.MathUtils.clamp(this.rig.own.pitch, -0.4, 0.9);
      p.x = e.clientX;
      p.y = e.clientY;
      return;
    }
    this.aim(e.clientX, e.clientY - p.lift);
  }

  private up(e: PointerEvent) {
    this.fingers.delete(e.pointerId);
    this.pinch = 0;
    const p = this.press;
    if (!p || p.id !== e.pointerId) return;
    this.press = null;
    const x = e.clientX;
    const y = e.clientY - (p.moved ? p.lift : 0);
    if (p.mode === 'aim') return this.put();
    if (p.mode === 'drag' && p.moved) {
      // Let go anywhere sensible near the machine and it lands on the nearest spot. Back over the tray means never mind.
      const over = e.clientY < this.tray.getBoundingClientRect().top - 6;
      return this.release(over && this.nearest(x, y).d < 150);
    }
    if (p.moved || this.phase !== 'build') return;
    if (this.held) {
      const n = this.nearest(x, y);
      if (n.d < 90) {
        this.aim(x, y);
        this.put();
      } else {
        this.drop();
        this.host.audio.play('drop');
        this.refresh();
      }
      return;
    }
    if (this.step) return;
    const uid = this.partAt(x, y);
    if (uid !== this.sel) this.select(uid);
    else if (uid !== null) this.select(null);
  }

  private release(ok: boolean) {
    if (ok) return this.put();
    this.drop();
    this.host.audio.play('drop');
    this.refresh();
  }

  private cancel(e: PointerEvent) {
    this.fingers.delete(e.pointerId);
    if (this.press?.id !== e.pointerId) return;
    if (this.press.mode === 'drag' && this.press.moved) this.release(false);
    this.press = null;
  }

  private zoom(k: number) {
    this.rig.own.zoom = THREE.MathUtils.clamp(this.rig.own.zoom * k, 0.45, 3);
  }

  /** Tap a part to pick it up, or drag it straight onto the machine. */
  private trayDown(e: PointerEvent, def: string) {
    e.stopPropagation();
    this.host.audio.unlock();
    if (this.phase === 'intro') this.skipIntro();
    const { clientX: x0, clientY: y0, pointerId } = e;
    const slot = e.currentTarget as HTMLElement;
    // Touch captures the slot by itself; let go so the drag can leave the tray.
    if (slot.hasPointerCapture?.(pointerId)) slot.releasePointerCapture(pointerId);
    let state: 'press' | 'drag' | 'off' = 'press';
    const move = (m: PointerEvent) => {
      if (m.pointerId !== pointerId || state !== 'press') return;
      const dx = m.clientX - x0;
      const dy = m.clientY - y0;
      if (dy < -14 && Math.abs(dy) > Math.abs(dx) * 0.6) {
        if (this.held?.def !== def || this.held.kind === 'move') this.hold(def);
        if (!this.held) {
          state = 'off';
          return;
        }
        state = 'drag';
        this.fingers.set(pointerId, { x: m.clientX, y: m.clientY });
        this.press = { id: pointerId, x: x0, y: y0, moved: true, mode: 'drag', lift: m.pointerType === 'mouse' ? 0 : 58, tray: true };
      } else if (Math.abs(dx) > 14) state = 'off';
    };
    const done = (u: PointerEvent) => {
      if (u.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', done, true);
      window.removeEventListener('pointercancel', done, true);
      if (state === 'press' && u.type === 'pointerup') this.tapSlot(def);
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', done, true);
    window.addEventListener('pointercancel', done, true);
  }

  private tapSlot(def: string) {
    if (this.phase !== 'build') return;
    if (this.held?.kind !== 'move' && this.held?.def === def) {
      this.drop();
      this.host.audio.play('drop');
      this.refresh();
    } else this.hold(def);
  }

  key(k: string) {
    if (this.phase === 'intro') return this.skipIntro();
    const el = document.activeElement as HTMLElement | null;
    const onButton = el?.tagName === 'BUTTON';
    if (k === ' ' || k === 'enter') {
      if (onButton) return;
      if (this.held && this.phase === 'build') return this.put();
      if (this.steered && this.phase === 'run') {
        this.flip = true;
        return;
      }
      if (this.phase === 'won') return;
      return this.pressGo();
    }
    if (k === 'escape') {
      if (this.phase === 'run') return this.stop();
      if (this.held) {
        this.drop();
        this.refresh();
      } else if (this.sel !== null) this.select(null);
      else if (this.hintOpen || this.step) this.toggleHint();
      else if (this.phase !== 'build') this.toBuild();
      else this.showList();
      return;
    }
    if (k === 'p') return this.shoot();
    if (this.phase !== 'build') return;
    if (k === 'z') this.undo();
    else if (k === 'y') this.redo();
    else if (k === 'h' && !this.free) this.toggleHint();
    else if (this.held && (k === 'arrowright' || k === 'arrowleft')) {
      const p = this.held;
      const n = this.dots.at.length;
      p.pick = p.pick < 0 ? 0 : (p.pick + (k === 'arrowright' ? 1 : n - 1)) % n;
      this.showGhost();
    } else if (this.sel !== null) {
      if (k === 'r' && turnable(this.bp, this.sel, this.opt)) this.turnPart(this.sel);
      if (k === 'delete' || k === 'backspace' || k === 'x') this.takeOff(this.sel);
    }
  }

  // ================================================================== camera

  private skipIntro() {
    if (this.phase !== 'intro') return;
    this.phase = 'build';
    this.el.classList.remove('intro');
    this.refresh();
  }

  private goalPoint(): THREE.Vector3 {
    const g = this.ch.goal;
    const [mx, my, mz] = this.ch.mat;
    if (g.kind === 'reach') return new THREE.Vector3(Number.isFinite(g.x) ? g.x : 2, 0.6, 0);
    if (g.kind === 'knock') return new THREE.Vector3(this.ch.props![0].pos[0], 0.5, 0);
    if (g.kind === 'land') return g.subject === 'prize' ? new THREE.Vector3(...this.ch.props![0].pos) : new THREE.Vector3(...g.at);
    return new THREE.Vector3(mx, my + g.y * 0.55, mz);
  }

  private aimCamera() {
    const cam = this.host.r.camera;
    const tall = cam.aspect < 0.8;
    const g = this.ch.goal;
    const upward = g.kind === 'lift' || g.kind === 'stand';
    const o = this.origin();
    let s: Shot;
    if (this.phase === 'intro' && this.introT < 1.3) {
      s = { at: this.goalPoint(), radius: upward ? 2 : 1.9, yaw: -0.5, pitch: 0.3 };
      this.rig.speed = 60;
    } else if (this.run && this.phase !== 'build') {
      const t = this.run.trial;
      const at = t.subject();
      // Stay where it was won: whatever the machine gets up to after that is its own business.
      if (this.phase === 'won' && this.wonAt) at.copy(at.sub(this.wonAt).clampLength(0, 1.1).add(this.wonAt));
      this.rig.speed = this.phase === 'run' ? 6 : 2.5;
      if (this.steered && this.phase === 'run') s = this.chase(t);
      else if (upward) s = { at: new THREE.Vector3(this.ch.mat[0], Math.max(o.y + (g.y + 0.6) / 2, at.y * 0.6), 0), radius: Math.max((g.y + 0.6) / 2 + 0.2, at.y * 0.6), yaw: -0.45, pitch: 0.12 };
      else if (g.kind === 'land' && g.subject !== 'prize') {
        const goal = this.goalPoint();
        const mid = o.clone().lerp(goal, 0.5).setY(0.9);
        s = { at: mid, radius: THREE.MathUtils.clamp(at.distanceTo(mid) + 0.5, 1.8, 3.2), yaw: -0.3, pitch: 0.22 };
      } else {
        const ahead = this.phase === 'run' ? 0.7 : 0;
        s = { at: at.clone().add(new THREE.Vector3(ahead, 0.1, 0)), radius: this.phase === 'run' ? 1.7 : 1.35, yaw: tall ? -1.12 : -0.7, pitch: 0.32 };
        // Everything is about to fly: step back.
        if (g.kind === 'knock' && at.x > 1) s.radius = 2;
      }
    } else {
      const b = this.bp.parts.length ? blueprintBounds(this.bp) : null;
      const lo = b ? b.min.clone().min(new THREE.Vector3(-0.45, 0, -0.25)) : new THREE.Vector3(-0.6, 0, -0.35);
      const hi = b ? b.max.clone().max(new THREE.Vector3(0.45, 0.3, 0.25)) : new THREE.Vector3(0.6, 0.35, 0.35);
      const at = lo.clone().add(hi).multiplyScalar(0.5);
      const size = hi.clone().sub(lo);
      // Seen down the lane, length takes up less of the picture than height does.
      const radius = Math.max(0.52, Math.hypot(size.x * (tall ? 0.62 : 0.8), size.y, size.z) * 0.5 + 0.1);
      s = { at: at.add(o), radius, yaw: upward ? -0.45 : tall ? -1.0 : -0.72, pitch: upward ? 0.25 : 0.46 };
      // A gap is easiest to judge from the side, with both edges in the picture.
      if (this.ch.rover) s = { at: o.clone().setY(o.y + 0.3), radius: 1.05, yaw: -0.22, pitch: 0.5 };
      this.rig.speed = this.phase === 'intro' ? 2.6 : 5;
    }
    this.rig.shot = s;
  }

  /** Behind the machine, looking where it is pointing. */
  private chase(t: Trial): Shot {
    const m = t.machine!;
    const main = m.bodies.reduce((a, b) => (b.rb.mass() > a.rb.mass() ? b : a)).rb;
    const pos = toV(main.worldCom());
    const q = main.rotation();
    const nose = new THREE.Vector3(1, 0, 0).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w)).setY(0);
    const yaw = nose.lengthSq() > 0.05 ? Math.atan2(-nose.x, -nose.z) : this.rig.shot.yaw;
    this.rig.speed = 3.2;
    return { at: pos.add(new THREE.Vector3(0, 0.25, 0)).addScaledVector(nose, 0.7), radius: 1.25, yaw, pitch: 0.42 };
  }

  // ================================================================== every frame

  resized() {
    if (this.active) this.layout();
  }

  frame(dt: number, time: number) {
    const paused = this.host.modal.open;
    if (!paused) {
      if (this.phase === 'intro') {
        this.introT += dt;
        if (this.introT > 2.9) this.skipIntro();
      }
      this.stepRun(dt);
      if (this.phase === 'won' && this.endT >= 0) {
        this.endT += dt;
        // You hear it a beat after the cheer.
        if (this.endT > 0.14 && this.endT - dt <= 0.14 && this.photo) this.click();
        if (this.endT > 0.55) this.slow = 1;
        // Let the last cans fall before counting them.
        if (this.endT > (this.ch.goal.kind === 'knock' ? 2 : 1.25)) {
          this.endT = -1;
          this.showWin();
        }
      }
    }
    if (this.sayT > 0) {
      this.sayT -= dt;
      if (this.sayT <= 0) this.refreshTip();
    }
    this.course?.update(time);
    this.aimCamera();
    this.rig.update(dt);
    // The machine rises to make room for the wheels you are about to give it.
    if (this.view) this.view.group.position.y += (this.origin().y + this.ghostLift - this.view.group.position.y) * (1 - Math.exp(-dt * 16));
    for (const p of this.pops) {
      p.t += dt / 0.18;
      p.o.scale.setScalar(p.t >= 1 ? 1 : 1 + 0.3 * (1 - p.t) * (1 - p.t));
    }
    this.pops = this.pops.filter((p) => p.t < 1);
    this.dots.update(time, (at) => this.rig.pixel(at), this.host.reduced());
    this.trail.update(dt);
    const cam = this.host.r.camera;
    this.host.audio.setListener(cam.position, new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion));
    this.host.audio.tick(dt, cam.position);
  }
}
