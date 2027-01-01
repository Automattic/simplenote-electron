import {
  DEFAULT_NOTE_LIST_WIDTH,
  MAX_NOTE_LIST_WIDTH,
  MIN_NOTE_LIST_WIDTH,
  clampNoteListWidth,
} from './note-list-width';

describe('clampNoteListWidth', () => {
  it('keeps widths inside the allowed range', () => {
    expect(clampNoteListWidth(380)).toBe(380);
    expect(clampNoteListWidth(240)).toBe(MIN_NOTE_LIST_WIDTH);
    expect(clampNoteListWidth(600)).toBe(MAX_NOTE_LIST_WIDTH);
  });

  it('clamps widths outside the allowed range', () => {
    expect(clampNoteListWidth(100)).toBe(MIN_NOTE_LIST_WIDTH);
    expect(clampNoteListWidth(900)).toBe(MAX_NOTE_LIST_WIDTH);
  });

  it('rounds fractional widths from pointer events', () => {
    expect(clampNoteListWidth(381.6)).toBe(382);
  });

  it('falls back to the default for non-finite widths', () => {
    expect(clampNoteListWidth(Number.NaN)).toBe(DEFAULT_NOTE_LIST_WIDTH);
    expect(clampNoteListWidth(Number.POSITIVE_INFINITY)).toBe(
      DEFAULT_NOTE_LIST_WIDTH
    );
  });

  it('leaves room for the editor in a narrow window', () => {
    expect(clampNoteListWidth(600, 1000)).toBe(MAX_NOTE_LIST_WIDTH);
    expect(clampNoteListWidth(600, 920)).toBe(600);
    expect(clampNoteListWidth(600, 910)).toBe(590);
  });

  it('caps the width at the medium breakpoint', () => {
    expect(clampNoteListWidth(600, 900)).toBe(300);
    expect(clampNoteListWidth(600, 800)).toBe(300);
    expect(clampNoteListWidth(600, 500)).toBe(MIN_NOTE_LIST_WIDTH);
  });
});
