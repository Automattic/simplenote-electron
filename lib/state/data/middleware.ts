import { v4 as uuid } from 'uuid';

import { tagHashOf } from '../../utils/tag-hash';
import exportZipArchive from '../../utils/export';
import { withTag } from '../../utils/tag-hash';

import type * as A from '../action-types';
import type * as S from '../';
import type * as T from '../../types';
import { duplicateOfTag, numberOfNonEmailTags, openedTag } from '../selectors';

export const middleware: S.Middleware =
  (store) =>
  (next: (action: A.ActionType) => A.ActionType) =>
  (action: A.ActionType) => {
    const state = store.getState();

    switch (action.type) {
      case 'CREATE_NOTE': {
        const noteId = uuid() as T.EntityId;

        // preserve last markdown setting
        const topNoteId = state.ui.filteredNotes[0];
        const topNote = topNoteId && state.data.notes.get(topNoteId);
        const useMarkdown = topNote?.systemTags.includes('markdown');
        const markdownInNote =
          action.note?.systemTags?.indexOf('markdown') ?? -1;
        const systemTags = action.note?.systemTags?.slice() ?? [];

        if (useMarkdown && -1 === markdownInNote) {
          systemTags.push('markdown');
        } else if (!useMarkdown && markdownInNote >= 0) {
          systemTags.splice(markdownInNote, 1);
        }

        // apply selected tag by default
        const selectedTag = openedTag(state);
        const givenTags = action.note?.tags ?? [];
        const tags = selectedTag ? withTag(givenTags, selectedTag) : givenTags;

        return next({
          type: 'CREATE_NOTE_WITH_ID',
          noteId,
          note: { ...action.note, systemTags, tags },
          meta: {
            nextNoteToOpen: noteId,
          },
        });
      }

      case 'DELETE_OPEN_NOTE_FOREVER':
        if (!state.ui.openedNote) {
          return;
        }

        return next({
          type: 'DELETE_NOTE_FOREVER',
          noteId: state.ui.openedNote,
        });

      case 'EMPTY_TRASH': {
        const result = next(action);
        state.data.notes.forEach((note, noteId) => {
          if (note.deleted) {
            store.dispatch({ type: 'DELETE_NOTE_FOREVER', noteId: noteId });
          }
        });
        return result;
      }

      case 'EXPORT_NOTES':
        exportZipArchive(state.data.notes);
        return next(action);

      case 'IMPORT_NOTE':
        return next({
          type: 'IMPORT_NOTE_WITH_ID',
          noteId: uuid() as T.EntityId,
          note: action.note,
        });

      case 'RESTORE_OPEN_NOTE':
        if (!state.ui.openedNote) {
          return;
        }

        return next({
          type: 'RESTORE_NOTE',
          noteId: state.ui.openedNote,
        });

      case 'TOGGLE_ANALYTICS':
        return next({
          type: 'SET_ANALYTICS',
          allowAnalytics: !state.data.analyticsAllowed,
        });

      case 'TRASH_OPEN_NOTE':
        if (!state.ui.openedNote) {
          return;
        }

        return next({
          type: 'TRASH_NOTE',
          noteId: state.ui.openedNote,
        });

      case 'TRASH_TAG': {
        if (!state.data.tags.has(action.tagHash)) {
          return null;
        }

        const duplicate = duplicateOfTag(state, action.tagHash, action.tagName);
        if (!duplicate) {
          return next({
            ...action,
            remainingTags: numberOfNonEmailTags(state) - 1,
          });
        }

        // notes refer to tags by name, so they keep the tag as long as another
        // one has the same name. That one has to end up under the current hash
        // if there is one, otherwise the duplicate would be created again
        const [duplicateHash, keptTag] = duplicate;
        const isCurrentHash = action.tagHash === tagHashOf(action.tagName);

        return next({
          type: 'TRASH_DUPLICATE_TAG',
          tagHash: isCurrentHash ? duplicateHash : action.tagHash,
          keptTagHash: isCurrentHash ? action.tagHash : duplicateHash,
          keptTag,
        });
      }

      default:
        return next(action);
    }
  };

export default middleware;
