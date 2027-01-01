import { initSimperium } from './middleware';

const mockBuckets = new Map();

jest.mock('simperium', () => ({
  __esModule: true,
  default: () => {
    const { EventEmitter } = jest.requireActual('events');
    return Object.assign(new EventEmitter(), {
      bucket: (name: string) => {
        if (!mockBuckets.has(name)) {
          mockBuckets.set(
            name,
            Object.assign(new EventEmitter(), {
              name,
              channel: Object.assign(new EventEmitter(), {
                localQueue: new EventEmitter(),
              }),
              get: jest.fn(() => Promise.resolve()),
              touch: jest.fn(() => Promise.resolve()),
            })
          );
        }
        return mockBuckets.get(name);
      },
    });
  },
}));
jest.mock('./functions/connection-monitor', () => ({ start: jest.fn() }));
jest.mock('./functions/username-monitor', () => ({
  getAccountName: () => Promise.resolve('test@example.com'),
}));

const makeNote = (content: string) => ({
  content,
  creationDate: 1,
  modificationDate: 1,
  deleted: false,
  publishURL: '',
  shareURL: '',
  systemTags: [],
  tags: [],
});

describe('initSimperium', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockBuckets.clear();
    global.config = { app_id: 'test' };
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('sends edits which were not synced before the app was closed', () => {
    const synced = makeNote('synced');
    const removed = makeNote('removed on another device');
    const notes = new Map([
      ['synced', synced],
      ['edited', makeNote('edited offline')],
      ['created', makeNote('created offline')],
      ['removed', removed],
    ]);
    const ghosts = new Map([
      ['synced', { key: 'synced', version: 1, data: synced }],
      ['edited', { key: 'edited', version: 1, data: makeNote('edited') }],
      ['removed', { key: 'removed', version: 1, data: makeNote('removed') }],
    ]);
    const state = {
      data: { notes },
      simperium: { ghosts: [new Map(), new Map([['note', ghosts]])] },
    };
    initSimperium(
      jest.fn(),
      'token',
      'test@example.com'
    )({ dispatch: jest.fn(), getState: () => state } as any);
    const noteBucket = mockBuckets.get('note');
    const { channel } = noteBucket;

    jest.advanceTimersByTime(10000);
    expect(noteBucket.touch).not.toHaveBeenCalled();

    channel.emit('ready');
    notes.delete('removed');
    jest.advanceTimersByTime(10000);
    expect(noteBucket.touch.mock.calls).toEqual([['edited'], ['created']]);

    channel.emit('ready');
    jest.advanceTimersByTime(10000);
    expect(noteBucket.touch).toHaveBeenCalledTimes(2);
  });
});
