import type { Challenge } from '../data/challenges';
import { getPart } from '../data/parts';
import { Builder, clone, findPart, partPose, restOnBench, type Blueprint } from '../sim/blueprint';

/** "Show me": one good answer, handed over a step at a time, starting from what is already built. */
export interface Step {
  /** The build so far, laid out the way the answer has it. */
  before: Blueprint;
  after: Blueprint;
  /** What this step adds. */
  added: number[];
  def: string;
  left: number;
}

export function startBuild(ch: Challenge): Blueprint {
  const b = new Builder(ch.name);
  ch.start?.(b);
  restOnBench(b.bp);
  return b.bp;
}

const isLink = (bp: Blueprint, uid: number) => !!getPart(findPart(bp, uid)!.def).link;

/** Which parts of the answer are on the mat already. Null if anything else is there too. */
export function matchBuild(answer: Blueprint, bp: Blueprint): Set<number> | null {
  const got = new Set<number>();
  for (const p of bp.parts) {
    const pose = partPose(p);
    const twin = answer.parts.find((a) => {
      if (got.has(a.uid) || a.def !== p.def) return false;
      if (getPart(p.def).link) return true;
      const ap = partPose(a);
      return Math.hypot(ap.p.x - pose.p.x, ap.p.z - pose.p.z) < 0.06 && Math.abs(ap.q.dot(pose.q)) > 0.99;
    });
    if (!twin) return null;
    got.add(twin.uid);
  }
  return got;
}

function subset(answer: Blueprint, keep: Set<number>): Blueprint {
  const bp = clone(answer);
  bp.parts = bp.parts.filter((p) => keep.has(p.uid));
  bp.connections = bp.connections.filter((c) => keep.has(c.a) && keep.has(c.b));
  bp.links = bp.links.filter((l) => keep.has(l.part));
  restOnBench(bp);
  return bp;
}

/** The next thing to add, or null when the answer is all there. */
export function nextStep(ch: Challenge, bp: Blueprint): Step | null {
  const answer = ch.solve();
  const have = matchBuild(answer, bp) ?? matchBuild(answer, startBuild(ch)) ?? new Set<number>();
  /** Everything it hangs on is already there. */
  const ready = (uid: number) => {
    if (have.has(uid)) return false;
    if (isLink(answer, uid)) return answer.links.some((l) => l.part === uid && have.has(l.a.part) && have.has(l.b.part));
    return answer.connections.every((c) => c.b !== uid || have.has(c.a));
  };
  const first = answer.parts.find((p) => ready(p.uid));
  if (!first) return null;
  const added = answer.parts.filter((p) => p.def === first.def && ready(p.uid)).map((p) => p.uid);
  const after = new Set([...have, ...added]);
  return { before: subset(answer, have), after: subset(answer, after), added, def: first.def, left: answer.parts.length - after.size };
}
