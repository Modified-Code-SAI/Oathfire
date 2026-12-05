// Finding the way round the menus with a controller: the ring goes to the nearest thing the way it is pushed,
// along a row or down a column before anything off to the side.

import { describe, expect, it } from 'vitest';
import { type Box, nextBox } from './padNav';

const box = (left: number, top: number, w = 80, h = 30): Box => ({ left, top, right: left + w, bottom: top + h });

describe('the way round the menus', () => {
  // A row of three tabs, a column of three buttons under the first, and one button far to the right.
  const tabs = [box(0, 0), box(100, 0), box(200, 0)];
  const column = [box(0, 60), box(0, 100), box(0, 140)];
  const aside = box(600, 100);
  const all = [...tabs, ...column, aside];

  it('goes along a row to the next in it', () => {
    expect(nextBox(tabs[0]!, all, 'right')).toBe(1);
    expect(nextBox(tabs[2]!, all, 'left')).toBe(1);
  });

  it('goes down a column to the nearest below, not the nearer one off to the side', () => {
    expect(nextBox(tabs[0]!, all, 'down')).toBe(3);
    expect(nextBox(column[0]!, all, 'down')).toBe(4);
    expect(nextBox(column[1]!, all, 'up')).toBe(3);
  });

  it('crosses to something far to the side when it is the only thing that way', () => {
    expect(nextBox(column[1]!, all, 'right')).toBe(6);
  });

  it('stays put at the edge', () => {
    expect(nextBox(tabs[0]!, all, 'left')).toBe(-1);
    expect(nextBox(tabs[1]!, all, 'up')).toBe(-1);
  });
});
