export const DEFAULT_NOTE_LIST_WIDTH = 380;
export const MIN_NOTE_LIST_WIDTH = 240;
export const MAX_NOTE_LIST_WIDTH = 600;

// Keep at least this much room for the editor while dragging, so a wide
// note list cannot squeeze it out of a narrow window.
export const MIN_EDITOR_WIDTH = 320;

// Matches the $medium breakpoint in scss/_variables.scss, where the
// note list is capped so the editor keeps most of a narrow window.
export const MEDIUM_VIEWPORT_WIDTH = 900;
export const MEDIUM_NOTE_LIST_WIDTH = 300;

export const clampNoteListWidth = (
  width: number,
  viewportWidth?: number
): number => {
  if (!Number.isFinite(width)) {
    return DEFAULT_NOTE_LIST_WIDTH;
  }

  const maxForViewport =
    viewportWidth === undefined
      ? MAX_NOTE_LIST_WIDTH
      : Math.max(
          MIN_NOTE_LIST_WIDTH,
          Math.min(
            MAX_NOTE_LIST_WIDTH,
            viewportWidth - MIN_EDITOR_WIDTH,
            viewportWidth <= MEDIUM_VIEWPORT_WIDTH
              ? MEDIUM_NOTE_LIST_WIDTH
              : MAX_NOTE_LIST_WIDTH
          )
        );

  return Math.round(
    Math.min(maxForViewport, Math.max(MIN_NOTE_LIST_WIDTH, width))
  );
};
