import { TagBucket } from './tag-bucket';

import type * as S from '../../';
import type * as T from '../../../types';

const tag = { name: 'to-do' as T.TagName };
const store = {
  getState: () => ({ data: { tags: new Map([['to%2Ddo', tag]]) } }),
} as unknown as S.Store;

describe('TagBucket', () => {
  it('gets a tag', () => {
    const callback = jest.fn();
    new TagBucket(store).get('to%2Ddo' as T.EntityId, callback);
    expect(callback).toHaveBeenCalledWith(null, { id: 'to%2Ddo', data: tag });
  });

  it('gets nothing for a deleted tag so that it is not synced', () => {
    const callback = jest.fn();
    new TagBucket(store).get('to-do' as T.EntityId, callback);
    expect(callback).toHaveBeenCalledWith(null, undefined);
  });
});
