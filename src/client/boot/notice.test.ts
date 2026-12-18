import { describe, expect, it } from 'vitest';
import { type Device, bootVerdict, is3dFailure, noticeHtml } from './notice';

const computer: Device = { webgl2: true, touch: false, finePointer: true, saidGoOn: false };

describe('what a visitor gets when the page opens', () => {
  it('a computer with 3D graphics gets the game', () => {
    expect(bootVerdict(computer)).toBe('play');
  });

  it('a laptop with a touch screen gets the game: its trackpad points finely', () => {
    expect(bootVerdict({ ...computer, touch: true })).toBe('play');
  });

  it('a touch phone or tablet with WebGL 2 boots straight into play with dual-stick touch controls', () => {
    expect(bootVerdict({ ...computer, touch: true, finePointer: false })).toBe('play');
    expect(bootVerdict({ ...computer, touch: true, finePointer: false, saidGoOn: false })).toBe('play');
  });

  it('a phone whose owner said to open it anyway also plays directly', () => {
    expect(bootVerdict({ ...computer, touch: true, finePointer: false, saidGoOn: true })).toBe('play');
  });

  it('a browser with no 3D graphics is told so, whatever else it has', () => {
    expect(bootVerdict({ ...computer, webgl2: false })).toBe('no3d');
    expect(bootVerdict({ webgl2: false, touch: true, finePointer: false, saidGoOn: true })).toBe('no3d');
  });

  it('a console or television browser with no touch screen and no mouse gets the game: a controller plays it', () => {
    expect(bootVerdict({ ...computer, finePointer: false })).toBe('play');
  });
});

describe('the notices', () => {
  it('no 3D graphics: says what is missing and what to try, with a way to try again', () => {
    const html = noticeHtml('no3d');
    expect(html).toContain('cannot draw 3D graphics');
    expect(html).toContain('hardware acceleration');
    expect(html).toContain('data-act="reload"');
    expect(html).not.toContain('<details>');
  });

  it('touch only: says what the game is played with, what it downloads, and lets the visitor go on', () => {
    const html = noticeHtml('touch');
    expect(html).toContain('keyboard and mouse');
    expect(html).toContain('controller');
    expect(html).toMatch(/downloads about \d+ MB/);
    expect(html).toContain('data-act="go-on"');
    expect(html).toContain('data-act="copy"');
  });

  it('a failed start: plain words first, the error folded away and made safe to show', () => {
    const html = noticeHtml('failed', 'TypeError: x is not a function\n    at <anonymous> & "more"');
    expect(html).toContain('Oathfire could not start');
    expect(html.indexOf('Oathfire could not start')).toBeLessThan(html.indexOf('<details>'));
    expect(html).toContain('<summary>Technical details</summary>');
    expect(html).toContain('at &#60;anonymous&#62; &#38; &#34;more&#34;');
    expect(html).not.toContain('<anonymous>');
    expect(html).not.toContain('<details open');
  });

  it('knows a refused 3D drawing context from any other failure', () => {
    expect(is3dFailure(new Error('Error creating WebGL context.'))).toBe(true);
    expect(is3dFailure(new Error('THREE.WebGLRenderer: A WebGL context could not be created.'))).toBe(true);
    expect(is3dFailure(new TypeError('x is not a function'))).toBe(false);
    expect(is3dFailure('Could not join the match server.')).toBe(false);
    expect(is3dFailure(null)).toBe(false);
  });
});
