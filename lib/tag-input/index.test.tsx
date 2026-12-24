import React, { useState } from 'react';
import { createEvent, fireEvent, render, screen } from '@testing-library/react';

import { TagInput } from './';
import { MAX_TAG_HASH_LENGTH } from '../utils/tag-hash';

const TOO_LONG = 'x'.repeat(MAX_TAG_HASH_LENGTH + 1);

// jsdom doesn't implement innerText, which TagInput reads from its observer
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'innerText', {
    configurable: true,
    get() {
      return this.textContent;
    },
  });
});

afterAll(() => {
  delete (HTMLElement.prototype as any).innerText;
});

const setup = (initialValue: string) => {
  const onSelect = jest.fn();

  // Holds the pending value like TagField does
  const Harness = () => {
    const [value, setValue] = useState({ text: initialValue, done: () => {} });
    React.useEffect(() => value.done(), [value]);

    return (
      <TagInput
        note={{ tags: [] } as any}
        tags={new Map()}
        value={value.text}
        onChange={(text, done) => setValue({ text, done })}
        onSelect={(tag) => {
          onSelect(tag);
          setValue({ text: '', done: () => {} });
        }}
      />
    );
  };

  render(<Harness />);
  const input = screen.getByLabelText('Add tag…');

  const select = (start: number, end = start) => {
    const node = input.firstChild ?? input;
    window.getSelection()!.setBaseAndExtent(node, start, node, end);
  };

  const paste = (text: string) => {
    const event = createEvent.paste(input, {
      clipboardData: { getData: () => text },
    });
    fireEvent(input, event);
  };

  const submitted = () => onSelect.mock.calls.map(([tag]) => tag);

  const caret = () => {
    const range = window.getSelection()!.getRangeAt(0);
    expect(range.collapsed).toBe(true);
    const before = document.createRange();
    before.selectNodeContents(input);
    before.setEnd(range.endContainer, range.endOffset);
    return before.toString().length;
  };

  return { caret, input, paste, select, submitted };
};

describe('TagInput paste', () => {
  it.each([
    // [description, value, selection, pasted, submitted, pending, caret]
    ['into an empty input', '', [0, 0], 'one', [], 'one', 3],
    ['at the end', 'text2', [5, 5], 'text1', [], 'text2text1', 10],
    ['at the start', 'text2', [0, 0], 'text1', [], 'text1text2', 5],
    ['in the middle', 'abef', [2, 2], 'cd', [], 'abcdef', 4],
    ['over a selection', 'abXXef', [2, 4], 'cd', [], 'abcdef', 4],
    ['over everything', 'old', [0, 3], 'new', [], 'new', 3],
    ['several tags', '', [0, 0], 'a, b c', ['a', 'b'], 'c', 1],
    ['several at the end', 'x', [1, 1], 'a b', ['xa'], 'b', 1],
    ['several in the middle', 'xy', [1, 1], 'a b', ['xa'], 'by', 1],
    ['a leading separator', 'x', [1, 1], ' a', ['x'], 'a', 1],
    ['a trailing separator', 'x', [1, 1], 'a\n', ['xa'], '', 0],
  ] as [string, string, [number, number], string, string[], string, number][])(
    '%s',
    (_, value, selection, pasted, submitted, pending, caret) => {
      const field = setup(value);
      field.select(...selection);
      field.paste(pasted);

      expect(field.submitted()).toEqual(submitted);
      expect(field.input.textContent).toBe(pending);
      expect(field.caret()).toBe(caret);
    }
  );

  it('keeps the existing text when the pasted tag is too long', () => {
    const field = setup('text2');
    field.select(5);
    field.paste(TOO_LONG);

    expect(field.submitted()).toEqual([]);
    expect(field.input.textContent).toBe('text2');
  });

  it('keeps the existing text when the combined tag would be too long', () => {
    const field = setup('text2');
    field.select(5);
    field.paste('x'.repeat(MAX_TAG_HASH_LENGTH));

    expect(field.submitted()).toEqual([]);
    expect(field.input.textContent).toBe('text2');
  });

  it('skips only the tags which are too long', () => {
    const field = setup('');
    field.select(0);
    field.paste(`a ${TOO_LONG} b`);

    expect(field.submitted()).toEqual(['a']);
    expect(field.input.textContent).toBe('b');
  });
});
