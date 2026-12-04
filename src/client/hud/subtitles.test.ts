// Subtitles: the words of what heroes say, written with the speaker's name in their side's colour.

import { describe, expect, it } from 'vitest';
import { CALL_LINES, VOICE_LINES, lineText } from '../audio/voices';
import { subtitleHtml, subtitled } from './subtitles';

describe('subtitles', () => {
  it('write the words of the take that was said', () => {
    expect(lineText('warrior', 'ult', 1)).toBe(VOICE_LINES.warrior.ult[1]!.text);
    expect(lineText('druid', 'push', 0)).toBe(CALL_LINES.druid.push);
    // Cries have no words.
    expect(lineText('warrior', 'hurt', 0)).toBeNull();
    expect(lineText('warrior', 'ult', 9)).toBeNull();
  });

  it('name the speaker by their first name, in their side\'s colour', () => {
    const html = subtitleHtml({ hero: 'pyromancer', body: 'female', text: 'Burn!', side: 'enemy' });
    expect(html).toBe('<p class="sub enemy"><b>Sorcha</b><span>Burn!</span></p>');
    // Words are written as text, never as markup.
    expect(subtitleHtml({ hero: 'warrior', body: 'male', text: '<i>', side: 'own' })).toContain('&#60;i&#62;');
  });

  it('leave out team calls, which the calls list writes, and everything when turned off', () => {
    expect(subtitled({ kind: 'ult' }, 'medium')).toBe(true);
    expect(subtitled({ kind: 'push' }, 'medium')).toBe(false);
    expect(subtitled({ kind: 'ult' }, 'off')).toBe(false);
  });
});
