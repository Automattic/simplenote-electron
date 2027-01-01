import React, { Component, Suspense } from 'react';
import classNames from 'classnames';
import { connect } from 'react-redux';

import MenuBar from '../menu-bar';
import NoteToolbar from '../note-toolbar';
import SearchField from '../search-field';
import SimplenoteCompactLogo from '../icons/simplenote-compact';
import NoteRevisions from '../note-revisions';
import TransitionDelayEnter from '../components/transition-delay-enter';
import actions from '../state/actions';
import * as selectors from '../state/selectors';
import {
  DEFAULT_NOTE_LIST_WIDTH,
  MAX_NOTE_LIST_WIDTH,
  MIN_NOTE_LIST_WIDTH,
  clampNoteListWidth,
} from '../utils/note-list-width';

import * as S from '../state';
import * as T from '../types';

const NoteList = React.lazy(
  () => import(/* webpackChunkName: 'note-list' */ '../note-list')
);

const NoteEditor = React.lazy(
  () => import(/* webpackChunkName: 'note-editor' */ '../note-editor')
);

const NotePreview = React.lazy(
  () =>
    import(/* webpackChunkName: 'note-preview' */ '../components/note-preview')
);

type StateProps = {
  isFocusMode: boolean;
  isNavigationOpen: boolean;
  isNoteInfoOpen: boolean;
  isNoteOpen: boolean;
  isSmallScreen: boolean;
  keyboardShortcuts: boolean;
  keyboardShortcutsAreOpen: boolean;
  noteListWidth: number;
  openedNote: T.EntityId | null;
  openedRevision: T.Note | null;
  showNoteList: boolean;
  showRevisions: boolean;
};

type DispatchProps = {
  hideKeyboardShortcuts: () => any;
  setNoteListWidth: (noteListWidth: number) => any;
  showKeyboardShortcuts: () => any;
};

type State = {
  // Width while a drag is in progress; committed to settings on release
  // so dragging does not write to local storage on every pointer move.
  dragNoteListWidth: number | null;
};

type Props = StateProps & DispatchProps;

export class AppLayout extends Component<Props, State> {
  state: State = { dragNoteListWidth: null };

  sourceColumnRef = React.createRef<HTMLElement>();
  componentDidMount() {
    window.addEventListener('keydown', this.openKeybindingsHelp, false);
  }

  componentWillUnmount(): void {
    window.removeEventListener('keydown', this.openKeybindingsHelp, false);
    this.removeDragListeners();
  }

  removeDragListeners = () => {
    window.removeEventListener('pointermove', this.onDividerPointerMove);
    window.removeEventListener('pointerup', this.onDividerPointerUp);
    window.removeEventListener('pointercancel', this.onDividerPointerUp);
  };

  onDividerPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    window.addEventListener('pointermove', this.onDividerPointerMove);
    window.addEventListener('pointerup', this.onDividerPointerUp);
    window.addEventListener('pointercancel', this.onDividerPointerUp);
    this.onDividerPointerMove(event.nativeEvent);
  };

  onDividerPointerMove = (event: PointerEvent) => {
    const column = this.sourceColumnRef.current;
    if (!column) {
      return;
    }
    const { left } = column.getBoundingClientRect();
    this.setState({
      dragNoteListWidth: clampNoteListWidth(
        event.clientX - left,
        window.innerWidth
      ),
    });
  };

  onDividerPointerUp = () => {
    this.removeDragListeners();
    const { dragNoteListWidth } = this.state;
    if (dragNoteListWidth !== null) {
      this.props.setNoteListWidth(dragNoteListWidth);
      this.setState({ dragNoteListWidth: null });
    }
  };

  onDividerKeyDown = (event: React.KeyboardEvent) => {
    const step = event.shiftKey ? 50 : 10;
    const current = clampNoteListWidth(this.props.noteListWidth);
    let next: number | null = null;

    switch (event.key) {
      case 'ArrowLeft':
        next = current - step;
        break;
      case 'ArrowRight':
        next = current + step;
        break;
      case 'Home':
        next = MIN_NOTE_LIST_WIDTH;
        break;
      case 'End':
        next = MAX_NOTE_LIST_WIDTH;
        break;
      default:
        return;
    }

    event.preventDefault();
    this.props.setNoteListWidth(clampNoteListWidth(next, window.innerWidth));
  };

  onDividerDoubleClick = () => {
    this.props.setNoteListWidth(DEFAULT_NOTE_LIST_WIDTH);
  };

  openKeybindingsHelp = (event: KeyboardEvent) => {
    if (!this.props.keyboardShortcuts) {
      return;
    }
    const {
      hideKeyboardShortcuts,
      keyboardShortcutsAreOpen,
      showKeyboardShortcuts,
    } = this.props;
    const { ctrlKey, metaKey } = event;
    const key = event.key.toLowerCase();

    const cmdOrCtrl = ctrlKey || metaKey;

    if (cmdOrCtrl && key === '/') {
      keyboardShortcutsAreOpen
        ? hideKeyboardShortcuts()
        : showKeyboardShortcuts();

      event.stopPropagation();
      event.preventDefault();
    }
  };

  render = () => {
    const {
      showNoteList,
      isFocusMode = false,
      isNavigationOpen,
      isNoteInfoOpen,
      isNoteOpen,
      isSmallScreen,
      openedNote,
      openedRevision,
      showRevisions,
    } = this.props;

    const mainClasses = classNames('app-layout', {
      'is-focus-mode': isFocusMode,
      'is-navigation-open': isNavigationOpen,
      'is-note-open': isNoteOpen,
      'is-showing-note-info': isNoteInfoOpen,
    });

    const editorVisible = !(showNoteList && isSmallScreen);

    const noteListWidth = clampNoteListWidth(
      this.state.dragNoteListWidth ?? this.props.noteListWidth
    );

    const placeholder = (
      <TransitionDelayEnter delay={1000}>
        <div className="app-layout__placeholder">
          <SimplenoteCompactLogo />
        </div>
      </TransitionDelayEnter>
    );

    return (
      <div
        className={mainClasses}
        aria-hidden={isNavigationOpen ? true : undefined}
        style={
          {
            '--note-list-width': `${noteListWidth}px`,
          } as React.CSSProperties
        }
      >
        <Suspense fallback={placeholder}>
          <aside
            aria-label="Notes list"
            className="app-layout__source-column"
            ref={this.sourceColumnRef}
          >
            <MenuBar />
            <SearchField />
            <NoteList />
            {!isFocusMode && (
              <div
                aria-label="Resize note list"
                aria-orientation="vertical"
                aria-valuemax={MAX_NOTE_LIST_WIDTH}
                aria-valuemin={MIN_NOTE_LIST_WIDTH}
                aria-valuenow={noteListWidth}
                className="app-layout__divider"
                onDoubleClick={this.onDividerDoubleClick}
                onKeyDown={this.onDividerKeyDown}
                onPointerDown={this.onDividerPointerDown}
                role="separator"
                tabIndex={0}
                title="Drag to resize the note list"
              />
            )}
          </aside>
          {editorVisible && (
            <main aria-label="Note editor" className="app-layout__note-column">
              <NoteToolbar />
              {showRevisions ? (
                <NoteRevisions noteId={openedNote} note={openedRevision} />
              ) : (
                <NoteEditor />
              )}
            </main>
          )}
        </Suspense>
      </div>
    );
  };
}

const mapStateToProps: S.MapState<StateProps> = (state) => ({
  keyboardShortcutsAreOpen: selectors.isDialogOpen(state, 'KEYBINDINGS'),
  keyboardShortcuts: state.settings.keyboardShortcuts,
  isFocusMode: state.settings.focusModeEnabled,
  noteListWidth: state.settings.noteListWidth,
  isNavigationOpen: state.ui.showNavigation,
  isNoteInfoOpen: state.ui.showNoteInfo,
  isNoteOpen: !state.ui.showNoteList,
  isSmallScreen: selectors.isSmallScreen(state),
  openedRevision:
    state.ui.openedRevision?.[0] === state.ui.openedNote
      ? (state.data.noteRevisions
          .get(state.ui.openedNote)
          ?.get(state.ui.openedRevision?.[1]) ?? null)
      : null,
  openedNote: state.ui.openedNote,
  showNoteList: state.ui.showNoteList,
  showRevisions: state.ui.showRevisions,
});

const mapDispatchToProps: S.MapDispatch<DispatchProps> = {
  hideKeyboardShortcuts: () => actions.ui.closeDialog('KEYBINDINGS'),
  setNoteListWidth: (noteListWidth: number) =>
    actions.settings.setNoteListWidth(noteListWidth),
  showKeyboardShortcuts: () => actions.ui.showDialog('KEYBINDINGS'),
};

export default connect(mapStateToProps, mapDispatchToProps)(AppLayout);
