import { afterEach, describe, expect, it, vi } from 'vitest';
import { Input } from '../src/game/input';

/** Just enough page for Input to listen to: this project's tests run without a DOM. */
function page() {
  const on: Record<string, ((e: unknown) => void)[]> = {};
  const el = () => ({ appendChild() {}, addEventListener() {}, style: {}, classList: { toggle() {}, add() {}, remove() {} } });
  vi.stubGlobal('window', { addEventListener: (t: string, f: (e: unknown) => void) => (on[t] ??= []).push(f) });
  vi.stubGlobal('document', { createElement: el, body: el(), pointerLockElement: null });
  const input = new Input(el() as unknown as HTMLElement);
  const heard: string[] = [];
  input.onKey = (k) => heard.push(k);
  const fire = (t: string, e: object = {}) => on[t].forEach((f) => f(e));
  /** Press and release a key; says whether the browser was left to do its own thing with it. */
  const press = (key: string, tagName = 'BODY') => {
    let left = true;
    fire('keydown', { key, target: { tagName }, preventDefault: () => (left = false) });
    fire('keyup', { key });
    return left;
  };
  return { input, heard, fire, press };
}

describe('keyboard', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('leaves Tab to the browser, so every button can be reached, unless Tab is driving', () => {
    const p = page();
    expect(p.press('Tab')).toBe(true);
    expect(p.heard).toEqual([]);
    p.input.tabIsPlay = () => true;
    expect(p.press('Tab')).toBe(false);
    expect(p.heard).toEqual(['tab']);
  });

  it('lets Enter and Space press a button reached with Tab, without also playing the game', () => {
    const p = page();
    p.press('Tab');
    expect(p.press('Enter', 'BUTTON')).toBe(true);
    expect(p.press(' ', 'BUTTON')).toBe(true);
    expect(p.heard).toEqual([]);
  });

  it('still jumps on Space after a button was clicked', () => {
    const p = page();
    p.press('Tab');
    p.fire('pointerdown');
    expect(p.press(' ', 'BUTTON')).toBe(false);
    expect(p.heard).toEqual([' ']);
  });
});
