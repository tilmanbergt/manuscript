/**
 * @format
 */

/**
 * Supernote plugin entry point.
 *
 * This file is intentionally small and declarative:
 * - initialize the plugin runtime
 * - register all lasso and note toolbar entry points
 * - keep button wiring centralized so contributors can quickly verify visibility rules
 */

import {AppRegistry, Image} from 'react-native';
import {PluginManager} from 'sn-plugin-lib';
import App from './App';
import {name as appName} from './app.json';
import {
  BUTTON_ID_NOTE_MANUSCRIPT,
  BUTTON_ID_TEXTBOX_TOOLS,
  BUTTON_ID_TOOLBAR_NOTE,
  BUTTON_ID_TOOLBAR_PEN_EDIT,
} from './src/domain/buttonIds';
import {applyPenUpRecordSetting} from './src/actions/penUpRecord';
import {startIndexFlushOnLife} from './src/actions/hostWork';
import {startNoteTag} from './src/actions/noteTag';
import {loadSettings} from './src/storage/settingsFile';
import {presentEarlyNoMark, presentTagOutcome, tagPenEdit} from './src/actions/penEditTag';
import {initPluginRouting} from './src/supernote/pluginRouting';
import {installErrorCapture} from './src/utils/errorLog';
import {logError, logWarn} from './src/utils/log';

// Keeps this session's errors and warnings for Report a problem (in memory only).
installErrorCapture();

AppRegistry.registerComponent(appName, () => App);

PluginManager.init();

// The pen-up record and the index writes start with the plugin, so real tags are
// recorded without the card ever opening (docs/dev/history/technical-design-pen-up-record.md §3).
loadSettings()
  .then(() => {
    applyPenUpRecordSetting();
    startIndexFlushOnLife();
  })
  .catch(error => logWarn('PenUpRecord', 'not started', error));

// "Insertion or Replacement" (docs/dev/history/technical-design-pen-edits-2.md §3, §4): one tap, no
// plugin screen. A failure or a snippet without its mark opens App's small result card; a mark
// selected from the review opens the review again at that change.
function runPenEditTag() {
  // Opened as soon as the search found no mark; the final outcome then only updates the card.
  let shown = false;
  const show = async () => {
    if (shown) {
      return;
    }
    shown = true;
    try {
      await PluginManager.showPluginView();
    } catch (error) {
      logError('PenEdit', 'showPluginView failed', error);
    }
  };
  tagPenEdit({
    onNoMark: notice => {
      presentEarlyNoMark(notice);
      show();
    },
  })
    .then(async outcome => {
      if (presentTagOutcome(outcome)) {
        await show();
      }
    })
    .catch(error => logError('PenEdit', 'tag threw', error));
}

// "Comment or Image" (docs/dev/history/technical-design-comments-images.md §3.1): the lasso is
// read, then App's small card asks Comment · Image; only the choice writes onto the page.
function runNoteTag() {
  startNoteTag()
    .then(async outcome => {
      if (presentTagOutcome(outcome)) {
        await PluginManager.showPluginView();
      }
    })
    .catch(error => logError('NoteTag', 'tag threw', error));
}

initPluginRouting({
  [BUTTON_ID_TOOLBAR_PEN_EDIT]: () => runPenEditTag(),
  [BUTTON_ID_TOOLBAR_NOTE]: () => runNoteTag(),
});

PluginManager.registerButton(2, ['NOTE'], {
  id: BUTTON_ID_TEXTBOX_TOOLS,
  name: JSON.stringify({
    en: 'Textbox Tools',
    zh_CN: 'Textbox Tools',
    zh_TW: 'Textbox Tools',
    ja: 'Textbox Tools',
  }),
  icon: Image.resolveAssetSource(require('./assets/icons/split-textbox.png')).uri,
  showType: 1,
  editDataTypes: [3],
});

PluginManager.registerButton(1, ['NOTE'], {
  id: BUTTON_ID_NOTE_MANUSCRIPT,
  name: JSON.stringify({
    en: 'Manuscript',
    zh_CN: 'Manuscript',
    zh_TW: 'Manuscript',
    ja: 'Manuscript',
  }),
  icon: Image.resolveAssetSource(require('./assets/icons/manuscript.png')).uri,
  showType: 1,
});


PluginManager.registerButton(2, ['NOTE'], {
  id: BUTTON_ID_TOOLBAR_PEN_EDIT,
  name: JSON.stringify({
    en: 'Insertion or Replacement',
    zh_CN: 'Insertion or Replacement',
    zh_TW: 'Insertion or Replacement',
    ja: 'Insertion or Replacement',
  }),
  icon: Image.resolveAssetSource(require('./assets/icons/insertion-replacement.png')).uri,
  showType: 0,
  // Handwriting, also with a textbox in the lasso: the card then says what to lasso instead of a
  // grey button that says nothing (actions/lassoCheck.ts).
  editDataTypes: [0, 3],
});

PluginManager.registerButton(2, ['NOTE'], {
  id: BUTTON_ID_TOOLBAR_NOTE,
  name: JSON.stringify({
    en: 'Comment or Image',
    zh_CN: 'Comment or Image',
    zh_TW: 'Comment or Image',
    ja: 'Comment or Image',
  }),
  icon: Image.resolveAssetSource(require('./assets/icons/comment-image.png')).uri,
  showType: 0,
  editDataTypes: [0],
});
