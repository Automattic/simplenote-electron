import React, { FunctionComponent } from 'react';
import { connect } from 'react-redux';

import actions from '../../state/actions';
import Dialog from '../../dialog';

import type * as S from '../../state';
import type * as T from '../../types';

type OwnProps = {
  tagHash: T.TagHash;
  tagName: T.TagName;
};

type DispatchProps = {
  closeDialog: () => any;
  trashTag: (tagHash: T.TagHash, tagName: T.TagName) => any;
};

type Props = OwnProps & DispatchProps;

const TrashTagConfirmation: FunctionComponent<Props> = ({
  closeDialog,
  tagHash,
  tagName,
  trashTag,
}) => (
  <Dialog
    className="trash-tag-confirmation"
    onDone={closeDialog}
    title="Delete Tag"
  >
    <div className="dialog-inner-content">
      Are you sure you want to delete &quot;
      <span className="tag-name">{tagName}</span>&quot;?
    </div>
    <div className="dialog-buttons">
      <button
        autoFocus
        className="button-primary delete-tag"
        onClick={() => trashTag(tagHash, tagName)}
      >
        Delete Tag
      </button>
    </div>
  </Dialog>
);

const mapDispatchToProps: S.MapDispatch<DispatchProps> = {
  trashTag: (tagHash, tagName) => ({
    type: 'TRASH_TAG',
    tagHash,
    tagName,
  }),
  closeDialog: actions.ui.closeDialog,
};

export default connect(null, mapDispatchToProps)(TrashTagConfirmation);
