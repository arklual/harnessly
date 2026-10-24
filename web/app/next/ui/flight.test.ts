import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bindLaunch,
  claimEdit,
  claimOrigin,
  forgetFlights,
  hasOrigin,
  launchFrom,
  markEdit,
  noteExit,
  ORIGIN_TTL_MS,
  rowStands,
} from '@/next/ui/flight';

const BOX = { left: 10, top: 20, width: 300, height: 26 };

beforeEach(() => {
  vi.useFakeTimers();
  forgetFlights();
});
afterEach(() => vi.useRealTimers());

describe('the place a sent message flies from', () => {
  it("binds the field's launch to the message it made, once", () => {
    launchFrom(BOX, 'hello');
    bindLaunch('c1');
    expect(hasOrigin('c1')).toBe(true);
    expect(claimOrigin('c1')).toEqual(BOX);
    expect(claimOrigin('c1')).toBeNull();
  });

  it('forgets a launch that no message took, and one that is old', () => {
    launchFrom(BOX, 'refused');
    bindLaunch('c1');
    bindLaunch('c2');
    expect(hasOrigin('c2')).toBe(false);
    launchFrom(BOX, 'late');
    vi.advanceTimersByTime(ORIGIN_TTL_MS + 1);
    bindLaunch('c3');
    expect(hasOrigin('c3')).toBe(false);
  });

  it("takes a queue row's exit in place of the launch", () => {
    launchFrom(BOX, 'text');
    bindLaunch('c1');
    const row = { left: 0, top: 500, width: 200, height: 20 };
    noteExit('c1', row, 'text');
    expect(claimOrigin('c1')).toEqual(row);
  });

  it('counts a message with a row in the queue as one that will fly, until the row is gone', () => {
    const gone = rowStands('c1');
    expect(hasOrigin('c1')).toBe(true);
    gone();
    expect(hasOrigin('c1')).toBe(false);
  });
});

describe('the text that comes back from the queue', () => {
  it('goes to the field that shows it, once', () => {
    markEdit(BOX, 'again please');
    expect(claimEdit('something else')).toBeNull();
    expect(claimEdit('again please\n\nmore')).toEqual(BOX);
    expect(claimEdit('again please')).toBeNull();
  });

  it('is not claimed after a long wait', () => {
    markEdit(BOX, 'again');
    vi.advanceTimersByTime(6000);
    expect(claimEdit('again')).toBeNull();
  });
});
