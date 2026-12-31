import type { Challenge } from '../data/challenges';

/**
 * The kid's plan for a challenge, in white pencil on blueprint paper: the course
 * seen from the side, drawn from the same numbers the course itself is built from.
 * It hangs on The List until a photo of the machine that did it takes its place.
 */
const S = 100;
const PAD = 9;
const GROUND = 72;

const n = (v: number) => String(Math.round(v * 10) / 10);
const line = (pts: [number, number][], close = false) => `<path d="M${pts.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}${close ? 'z' : ''}"/>`;

export function planSvg(ch: Challenge): string {
  const g = ch.goal;
  const matX = ch.mat[0];
  const endX = g.kind === 'reach' ? g.x : g.kind === 'knock' ? ch.props![0].pos[0] : g.kind === 'land' ? (g.subject === 'prize' ? ch.props![0].pos[0] : g.at[0]) : matX;
  const upward = g.kind === 'lift' || g.kind === 'stand';
  const x0 = Math.min(matX, endX, ch.rover?.pos[0] ?? matX) - (upward ? 1.6 : 0.9);
  const x1 = Math.max(matX, endX) + (upward ? 1.6 : 0.9);
  const sx = (S - PAD * 2) / (x1 - x0);
  // Lanes are long and low: heights are drawn taller than life so the hills read at this size.
  const sy = upward ? sx * 0.62 : Math.max(sx, 26);
  const X = (x: number) => PAD + (Math.min(x1, Math.max(x0, x)) - x0) * sx;
  const Y = (y: number) => GROUND - Math.max(0, y) * sy;

  const out: string[] = [line([[4, GROUND], [96, GROUND]])];
  let top = 0;
  for (const s of ch.solids) {
    if (s.kind === 'cyl') {
      const [l, r] = [X(s.pos[0] - s.r!), X(s.pos[0] + s.r!)];
      out.push(`<path d="M${n(l)} ${n(Y(s.h!) - 3)}V${GROUND}H${n(r)}V${n(Y(s.h!) - 3)}M${n(l)} ${n(Y(s.h!))}q${n((r - l) / 8)} -4 ${n((r - l) / 4)} 0t${n((r - l) / 4)} 0t${n((r - l) / 4)} 0t${n((r - l) / 4)} 0"/>`);
      continue;
    }
    if (!s.half) continue;
    const a = ((s.rot?.[2] ?? 0) * Math.PI) / 180;
    const [hx, hy] = s.half;
    const corner = (i: number, j: number): [number, number] => [X(s.pos[0] + i * hx * Math.cos(a) - j * hy * Math.sin(a)), Y(s.pos[1] + i * hx * Math.sin(a) + j * hy * Math.cos(a))];
    out.push(line([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], true));
    if (s.pos[0] - hx <= endX && s.pos[0] + hx >= endX) top = s.pos[1] + hy;
  }
  for (const p of ch.props ?? []) {
    if (p.part === 'paint_can') out.push(`<rect x="${n(X(p.pos[0]) + p.pos[2] * 30 - 2.6)}" y="${n(GROUND - 6 - ((p.pos[1] - 0.1) / 0.201) * 6)}" width="5.2" height="6" rx="1"/>`);
    else out.push(`<circle cx="${n(X(p.pos[0]))}" cy="${GROUND - 6}" r="6"/>`);
  }

  // The machine is yours to invent: a dashed box on the mat, and nothing in it but a question.
  if (ch.rover) out.push(`<path d="M${n(X(ch.rover.pos[0]) - 7)} ${n(Y(ch.rover.pos[1]) - 1)}v-8h14v8z"/>`);
  const mx = X(matX);
  const my = Y(ch.mat[1]);
  out.push(`<rect class="yours" x="${n(mx - 13)}" y="${n(my - 25)}" width="26" height="24" rx="2"/>`, `<text x="${n(mx)}" y="${n(my - 7)}">?</text>`);

  if (g.kind === 'reach') {
    const fx = X(g.x);
    const fy = Y(top);
    out.push(`<path d="M${n(fx)} ${n(fy)}v-32h12v11h-12"/>`);
  } else if (upward) {
    out.push(`<path class="yours" d="M${n(X(x0))} ${n(Y(g.y))}H${n(X(x1))}"/>`, `<path d="M90 ${GROUND - 2}V${n(Y(g.y) + 3)}m-3.5 5l3.5 -5l3.5 5"/>`);
  } else if (g.kind === 'land') {
    const back = g.subject === 'prize';
    const [a, b] = back ? [endX, matX] : [matX, endX];
    const dir = Math.sign(b - a);
    out.push(`<path class="yours" d="M${n(X(a) + dir * 8)} ${n(GROUND - 26)}Q${n((X(a) + X(b)) / 2)} 14 ${n(X(b) - dir * 2)} ${n(GROUND - 28)}"/>`);
  }
  // The size of the job, measured out underneath like on a proper drawing.
  const size = g.kind === 'knock' ? `${g.count} cans` : upward ? `${g.y} m up` : g.subject === 'prize' ? 'and back' : `${n(Math.abs(endX - (ch.rover?.pos[0] ?? matX)))} m`;
  if (upward || g.kind === 'knock') out.push(`<text class="size" x="50" y="91">${size}</text>`);
  else {
    const [l, r] = [Math.min(X(ch.rover?.pos[0] ?? matX), X(endX)), Math.max(X(ch.rover?.pos[0] ?? matX), X(endX))];
    const mid = (l + r) / 2;
    const gap = size.length * 3.4 + 3;
    out.push(`<path d="M${n(l)} ${GROUND + 9}v10M${n(r)} ${GROUND + 9}v10M${n(l)} ${GROUND + 14}H${n(Math.max(l, mid - gap))}M${n(Math.min(r, mid + gap))} ${GROUND + 14}H${n(r)}"/>`, `<text class="size" x="${n(mid)}" y="${GROUND + 18.4}">${size}</text>`);
  }
  if (ch.wind) for (const y of [12, 20, 28]) out.push(`<path d="M8 ${y}h${y === 20 ? 20 : 14}q5 -1 2 -5"/>`);
  return `<svg class="plan" viewBox="0 0 ${S} ${S}" aria-hidden="true" focusable="false">${out.join('')}</svg>`;
}
