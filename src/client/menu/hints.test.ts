import { describe, expect, it } from 'vitest';
import { hintAttrs } from './hints';
import { levelBadge } from '../builds/mastery';
import { crestHtml } from '../season/crest';

describe('quick words for the menus’ small marks', () => {
  it('gives a mark its words and, unless it has words of its own, its spoken name', () => {
    expect(hintAttrs('Gold')).toBe(' data-hint="Gold" aria-label="Gold"');
    expect(hintAttrs('Back to the match (Esc)', false)).toBe(' data-hint="Back to the match (Esc)"');
    expect(hintAttrs('a "quoted" name')).toContain('data-hint="a &#34;quoted&#34; name"');
  });

  it('leaves no slow browser tooltips on the marks', () => {
    expect(levelBadge(26)).not.toContain('title=');
    expect(levelBadge(26)).toContain('data-hint="Mastery level 26,');
    const crest = crestHtml(0, 1);
    expect(crest).not.toContain('title=');
    expect(crest).toContain('data-hint="');
  });
});
