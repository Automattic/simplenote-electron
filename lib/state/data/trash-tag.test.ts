import createClient from 'simperium';

import { makeStore } from '../';
import { initSimperium } from '../simperium/middleware';
import { tagHashOf } from '../../utils/tag-hash';

import type * as S from '../';
import type * as T from '../../types';

jest.mock('simperium');

jest.mock('../persistence', () => ({
  loadState: () => Promise.resolve([{}, null]),
}));

// relies on `matchMedia`, which jsdom doesn't implement
jest.mock('../browser', () => ({
  reducer: (state = {}) => state,
  middleware: () => (next: unknown) => next,
}));

const removeTag = jest.fn();
const touchTag = jest.fn(() => Promise.resolve());

const makeBucket = (name: string) => ({
  channel: { localQueue: { on: jest.fn() }, on: jest.fn(), once: jest.fn() },
  get: () => Promise.resolve(null),
  on: jest.fn(),
  remove: 'tag' === name ? removeTag : jest.fn(),
  touch: 'tag' === name ? touchTag : () => Promise.resolve(),
});

const noteId = 'note' as T.EntityId;

// older versions stored `to-do` as is, without encoding the hyphen
const oldHash = 'to-do' as T.TagHash;
const tagName = 'to-do' as T.TagName;

const makeStoreWithTags = async (tags: [T.TagHash, string][]) => {
  const store: S.Store = await makeStore(
    null,
    initSimperium(jest.fn(), 'token', null)
  );

  store.dispatch({
    type: 'IMPORT_NOTE_WITH_ID',
    noteId,
    note: {
      content: 'Buy milk',
      creationDate: 0,
      modificationDate: 0,
      deleted: false,
      publishURL: '',
      shareURL: '',
      systemTags: [],
      tags: [tagName],
    },
  });
  store.dispatch({ type: 'REMOTE_TAG_DELETE', tagHash: tagHashOf(tagName) });
  tags.forEach(([tagHash, name]) =>
    store.dispatch({
      type: 'REMOTE_TAG_UPDATE',
      tagHash,
      tag: { name: name as T.TagName },
    })
  );

  // importing the note queues its tags for syncing
  jest.advanceTimersByTime(100);
  touchTag.mockClear();

  return store;
};

const trashTag = (store: S.Store, tagHash: T.TagHash) => {
  store.dispatch({
    type: 'SHOW_DIALOG',
    name: 'TRASH-TAG-CONFIRMATION',
    tagHash,
    tagName,
  });
  store.dispatch({ type: 'TRASH_TAG', tagHash, tagName });
};

const tagHashes = (store: S.Store) => [...store.getState().data.tags.keys()];
const noteTags = (store: S.Store) =>
  store.getState().data.notes.get(noteId)!.tags;

beforeEach(() => {
  jest.useFakeTimers();
  removeTag.mockClear();
  (createClient as jest.Mock).mockReturnValue({
    bucket: makeBucket,
    end: jest.fn(),
    on: jest.fn(),
  });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('deleting a tag', () => {
  it.each([
    ['its current hash', tagHashOf(tagName)],
    ['an older hash', oldHash],
  ])('deletes a tag stored under %s', async (_, tagHash) => {
    const store = await makeStoreWithTags([[tagHash, tagName]]);

    trashTag(store, tagHash);

    expect(tagHashes(store)).toEqual([]);
    expect(noteTags(store)).toEqual([]);
    expect(removeTag.mock.calls).toEqual([[tagHash]]);
    expect(store.getState().ui.dialogs).toEqual([]);
  });

  it.each([
    ['current', tagHashOf(tagName), oldHash],
    ['older', oldHash, tagHashOf(tagName)],
  ])(
    'keeps the other tag when deleting the duplicate stored under the %s hash',
    async (_, trashed, other) => {
      const store = await makeStoreWithTags([
        [trashed, tagName],
        [other, 'To-Do'],
      ]);
      store.dispatch({ type: 'OPEN_TAG', tagName });

      trashTag(store, trashed);

      // whichever was deleted, the other one is left under the current hash
      expect([...store.getState().data.tags]).toEqual([
        [tagHashOf(tagName), { name: 'To-Do' }],
      ]);
      expect(noteTags(store)).toEqual([tagName]);
      expect(store.getState().ui.dialogs).toEqual([]);
      expect(store.getState().ui.collection).toEqual({ type: 'tag', tagName });

      expect(removeTag.mock.calls).toEqual([[oldHash]]);
      jest.advanceTimersByTime(100);
      expect(touchTag.mock.calls).toEqual([[tagHashOf(tagName)]]);

      // without the duplicate it's a normal tag again
      trashTag(store, tagHashOf(tagName));

      expect(tagHashes(store)).toEqual([]);
      expect(noteTags(store)).toEqual([]);
    }
  );

  it('is not affected by a tag without a name', async () => {
    const store = await makeStoreWithTags([[oldHash, tagName]]);
    store.dispatch({
      type: 'REMOTE_TAG_UPDATE',
      tagHash: 'unnamed' as T.TagHash,
      tag: {} as T.Tag,
    });

    trashTag(store, oldHash);

    expect(tagHashes(store)).toEqual(['unnamed']);
  });

  it('ignores the name a renamed tag was created with', async () => {
    const renamed = tagHashOf('books' as T.TagName);
    const store = await makeStoreWithTags([
      [renamed, 'novels'],
      [oldHash, tagName],
    ]);

    trashTag(store, oldHash);

    expect(tagHashes(store)).toEqual([renamed]);
    expect(noteTags(store)).toEqual([]);
  });

  it('does nothing when the tag is already gone', async () => {
    const store = await makeStoreWithTags([]);

    trashTag(store, oldHash);

    expect(noteTags(store)).toEqual([tagName]);
    expect(removeTag).not.toHaveBeenCalled();
  });

  it.each([
    ['tag', []],
    ['duplicate', [[tagHashOf(tagName), tagName]]],
  ] as [string, [T.TagHash, string][]][])(
    'does not suggest a deleted %s in the search',
    async (_, others) => {
      const store = await makeStoreWithTags([[oldHash, tagName], ...others]);
      store.dispatch({ type: 'SEARCH', searchQuery: 'to' });
      store.dispatch({
        type: 'FILTER_NOTES',
        noteIds: [],
        tagHashes: tagHashes(store),
        meta: {
          searchResults: { noteIds: [], tagHashes: tagHashes(store) },
        },
      });
      expect(store.getState().ui.tagSuggestions).toContain(oldHash);

      trashTag(store, oldHash);

      expect(store.getState().ui.tagSuggestions).toEqual(
        others.map(([tagHash]) => tagHash)
      );
    }
  );
});
