import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react';

import { NotePreview } from './';
import { copyCodeButtonClassName } from './code-copy-buttons';
import { viewExternalUrl } from '../../utils/url-utils';

import * as T from '../../types';

jest.mock('../../utils/url-utils', () => ({
  viewExternalUrl: jest.fn(),
}));

const content = [
  '# Trip',
  '',
  'See [the docs](https://example.com/docs) and [**bold** text](https://example.com/bold).',
  '',
  'Read [the plan](simplenote://note/plan) or [an old note](simplenote://note/gone).',
  '',
  '- [ ] socks',
  '- [x] passport',
].join('\n');

const makeNote = (noteContent: string): T.Note => ({
  content: noteContent,
  creationDate: 1,
  deleted: false,
  modificationDate: 2,
  systemTags: ['markdown'],
  tags: [],
});

const renderPreview = (
  props: Partial<React.ComponentProps<typeof NotePreview>> = {}
) => {
  const editNote = jest.fn();
  const openNote = jest.fn();
  const notes = new Map<T.EntityId, T.Note>([
    ['note-id' as T.EntityId, makeNote(content)],
    ['plan' as T.EntityId, makeNote('The plan')],
  ]);
  const element = (overrides: typeof props = {}) => (
    <NotePreview
      editNote={editNote}
      isFocused={true}
      note={makeNote(content)}
      noteId={'note-id' as T.EntityId}
      notes={notes}
      openNote={openNote}
      searchQuery=""
      showRenderedView={true}
      {...props}
      {...overrides}
    />
  );
  const result = render(element());

  return {
    ...result,
    editNote,
    openNote,
    preview: result.getByLabelText('Note preview'),
    rerenderWith: (overrides: typeof props) =>
      result.rerender(element(overrides)),
  };
};

const link = (preview: HTMLElement, text: string) =>
  Array.from(preview.querySelectorAll('a')).find(
    (anchor) => anchor.textContent === text
  )!;

describe('NotePreview', () => {
  beforeEach(() => {
    jest.mocked(viewExternalUrl).mockReset();
  });

  it("renders the note's Markdown", async () => {
    const { preview } = renderPreview();

    await waitFor(() =>
      expect(preview.querySelector('h1')?.textContent).toBe('Trip')
    );
    const checkboxes = Array.from(
      preview.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    );
    expect(checkboxes.map((checkbox) => checkbox.checked)).toEqual([
      false,
      true,
    ]);
    expect(link(preview, 'the docs').getAttribute('href')).toBe(
      'https://example.com/docs'
    );
  });

  it('opens web links in the browser', async () => {
    const { preview } = renderPreview();
    await waitFor(() => expect(link(preview, 'the docs')).toBeTruthy());

    fireEvent.click(link(preview, 'the docs'));

    expect(viewExternalUrl).toHaveBeenCalledWith('https://example.com/docs');
  });

  it('opens a link when formatted text inside it is clicked', async () => {
    const { preview } = renderPreview();
    await waitFor(() => expect(link(preview, 'bold text')).toBeTruthy());

    fireEvent.click(link(preview, 'bold text').querySelector('strong')!);

    expect(viewExternalUrl).toHaveBeenCalledWith('https://example.com/bold');
  });

  it('opens linked notes in the app', async () => {
    const { openNote, preview } = renderPreview();
    await waitFor(() => expect(link(preview, 'the plan')).toBeTruthy());

    fireEvent.click(link(preview, 'the plan'));
    fireEvent.click(link(preview, 'an old note'));

    expect(openNote).toHaveBeenCalledTimes(1);
    expect(openNote).toHaveBeenCalledWith('plan');
    expect(viewExternalUrl).not.toHaveBeenCalled();
  });

  it('toggles a task when its checkbox is clicked', async () => {
    const { editNote, preview } = renderPreview();
    await waitFor(() =>
      expect(preview.querySelectorAll('input[type="checkbox"]')).toHaveLength(2)
    );

    fireEvent.click(preview.querySelectorAll('input[type="checkbox"]')[0]);

    expect(editNote).toHaveBeenCalledWith('note-id', {
      content: content.replace('- [ ] socks', '- [x] socks'),
    });
  });

  it('shows the source text when rendering is off', () => {
    const { preview } = renderPreview({ showRenderedView: false });

    expect(preview.querySelector('h1')).toBe(null);
    expect(preview.textContent).toContain('# Trip');
  });

  it('replaces the rendered note when the note changes', async () => {
    const { preview, rerenderWith } = renderPreview();
    await waitFor(() =>
      expect(preview.querySelector('h1')?.textContent).toBe('Trip')
    );

    rerenderWith({ note: makeNote('# Packing list\n\nJust socks') });

    await waitFor(() =>
      expect(preview.querySelector('h1')?.textContent).toBe('Packing list')
    );
    expect(preview.querySelectorAll('h1')).toHaveLength(1);
    expect(preview.textContent).not.toContain('Trip');
  });

  it('highlights search matches', async () => {
    const { preview } = renderPreview({ searchQuery: 'socks' });

    await waitFor(() =>
      expect(
        Array.from(preview.querySelectorAll('.search-match')).map(
          (match) => match.textContent
        )
      ).toEqual(['socks'])
    );
  });

  describe('code blocks', () => {
    const codeNote = makeNote(
      'Run `npm test` first.\n\n```sh\nnpm ci\nnpm test\n```'
    );
    let writeText: jest.Mock;

    beforeEach(() => {
      writeText = jest.fn(() => Promise.resolve());
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText },
      });
    });

    afterEach(() => {
      delete (navigator as { clipboard?: Clipboard }).clipboard;
    });

    it('copies a code block with its copy button', async () => {
      const { editNote, getByRole, openNote, preview } = renderPreview({
        note: codeNote,
      });

      const button = await waitFor(() =>
        getByRole('button', { name: 'Copy code to clipboard' })
      );
      expect(
        preview.querySelectorAll(`.${copyCodeButtonClassName}`)
      ).toHaveLength(1);

      fireEvent.click(button);

      expect(writeText).toHaveBeenCalledWith('npm ci\nnpm test');
      await waitFor(() => expect(button.textContent).toBe('Copied!'));
      expect(editNote).not.toHaveBeenCalled();
      expect(openNote).not.toHaveBeenCalled();
      expect(viewExternalUrl).not.toHaveBeenCalled();
    });

    it('does not add copy buttons to the source text', () => {
      const { preview } = renderPreview({
        note: codeNote,
        showRenderedView: false,
      });

      expect(preview.querySelector(`.${copyCodeButtonClassName}`)).toBe(null);
    });
  });
});
