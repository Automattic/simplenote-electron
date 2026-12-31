import React from 'react';
import { Provider } from 'react-redux';
import { fireEvent, render, screen } from '@testing-library/react';

import { makeStore } from '../state';
import TagList from './';
import TrashTagConfirmation from '../dialogs/trash-tag-confirmation';

import type * as T from '../types';

// relies on `matchMedia`, which jsdom doesn't implement
jest.mock('../state/browser', () => ({
  reducer: (state = {}) => state,
  middleware: () => (next: unknown) => next,
}));

it('deletes the duplicate which was clicked', async () => {
  const store = await makeStore(null);
  const tags = [
    ['to%2Ddo', 'to-do'],
    ['to-do', 'to-do'],
  ] as [T.TagHash, T.TagName][];
  tags.forEach(([tagHash, name], index) =>
    store.dispatch({
      type: 'REMOTE_TAG_UPDATE',
      tagHash,
      tag: { name, index },
    })
  );
  store.dispatch({ type: 'TAG_EDITING_TOGGLE' });

  const { container } = render(
    <Provider store={store}>
      <TagList />
    </Provider>
  );
  fireEvent.click(container.querySelectorAll('.button-trash svg')[1]);

  const [tagHash, tagName] = tags[1];
  expect(store.getState().ui.dialogs).toEqual([
    { type: 'TRASH-TAG-CONFIRMATION', tagHash, tagName },
  ]);

  render(
    <Provider store={store}>
      <TrashTagConfirmation tagHash={tagHash} tagName={tagName} />
    </Provider>
  );
  fireEvent.click(screen.getByRole('button', { name: 'Delete Tag' }));

  expect([...store.getState().data.tags.keys()]).toEqual(['to%2Ddo']);
  expect(container.querySelectorAll('.tag-list-item')).toHaveLength(1);
});
