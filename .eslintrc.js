// Layers (DEVELOPMENT-POLICY §3, design-overview §3): what each folder under src/ may import.
// No screen scrolls (DEVELOPMENT-POLICY §4): long content pages instead. Part of every layer rule
// below, because an override's no-restricted-imports replaces the top-level one.
const NO_SCROLL = {
  name: 'react-native',
  importNames: ['ScrollView', 'FlatList', 'SectionList'],
  message: 'Page instead of scrolling: ui/PagedSection for lists, ui/PagedText for long text.',
};
const layer = (forbidden, message) => ({
  'no-restricted-imports': ['error', {paths: [NO_SCROLL], patterns: [{group: forbidden, message}]}],
});
// Network only in the one download of Import from URL (DEVELOPMENT-POLICY §2): every other file
// is refused the network globals. supernote/httpFetch.ts is the one exception, below.
const NO_NETWORK = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource'].map(name => ({
  name,
  message: 'Network only in supernote/httpFetch.ts (Import from URL).',
}));
// Manuscript never touches the clipboard (DEVELOPMENT-POLICY §2): whatever the user copied stays.
// A syntax rule, so no override's no-restricted-imports can drop it.
const NO_CLIPBOARD = [
  {
    selector: "ImportDeclaration[source.value='react-native'] ImportSpecifier[imported.name='Clipboard']",
    message: 'Manuscript never uses the clipboard (PRIVACY.md).',
  },
  {
    selector: "ImportDeclaration[source.value='@react-native-clipboard/clipboard']",
    message: 'Manuscript never uses the clipboard (PRIVACY.md).',
  },
];
// SDK calls go through supernote/ (DEVELOPMENT-POLICY §3); actions use its types only.
const SDK_TYPES_ONLY = {
  selector: "ImportDeclaration[source.value='sn-plugin-lib'][importKind!='type'] ImportSpecifier[importKind!='type']",
  message: 'Call the SDK through src/supernote/; actions/ may import sn-plugin-lib types only.',
};
// A change of the note's text is an edit (domain/note/edit.ts) carried out by the one writer, which
// has the new text on the page before the old one goes (DEVELOPMENT-POLICY §3).
const ONE_WRITER = {
  selector:
    'ImportSpecifier[imported.name=/^(modifyPageElements|deletePageElements|insertTextboxesIntoFile|insertNotePages|appendNotePages|removeNotePages)$/]',
  message: 'Describe the change as a NoteEdit and hand it to actions/note/noteWriter.ts.',
};
const RN_AND_SDK = ['react', 'react-native', 'react-native-*', '@react-native*/**', 'sn-plugin-lib'];

module.exports = {
  root: true,
  extends: '@react-native',
  ignorePatterns: ['build/', 'src/ui/generated/', 'src/generated/'],
  rules: {
    // `void promise` marks a deliberate fire-and-forget call (same rule as Kept GTD).
    'no-void': ['warn', {allowAsStatement: true}],
    'no-restricted-imports': ['error', {paths: [NO_SCROLL]}],
    'no-restricted-globals': ['error', ...NO_NETWORK],
    // One logger: utils/log.ts puts the module in front of every line.
    'no-console': 'error',
    'no-restricted-syntax': ['error', ...NO_CLIPBOARD],
  },
  overrides: [
    {
      files: ['src/domain/**'],
      rules: layer(
        [...RN_AND_SDK, '**/storage/**', '**/supernote/**', '**/actions/**', '**/ui/**', '**/screens/**', '**/utils/**'],
        'domain/ is pure: no React Native, no sn-plugin-lib, no I/O, no imports from the other layers.',
      ),
    },
    {
      files: ['src/utils/**'],
      rules: layer(
        ['**/storage/**', '**/supernote/**', '**/actions/**', '**/ui/**', '**/screens/**'],
        'utils/ stands below every other layer.',
      ),
    },
    {
      files: ['src/supernote/**'],
      rules: layer(
        ['**/storage/**', '**/actions/**', '**/ui/**', '**/screens/**'],
        'supernote/ wraps the device; it never reaches up into storage, actions or UI.',
      ),
    },
    {
      files: ['src/storage/**'],
      rules: layer(['**/actions/**', '**/ui/**', '**/screens/**'], 'storage/ is file I/O; it never imports actions or UI.'),
    },
    {
      files: ['src/actions/**'],
      rules: {
        ...layer(['**/ui/**', '**/screens/**'], 'actions/ never imports from ui/ or screens/.'),
        'no-restricted-syntax': ['error', ...NO_CLIPBOARD, SDK_TYPES_ONLY, ONE_WRITER],
      },
    },
    {
      // The writer and its titles and links; Apply and Drop in the Review still write by themselves.
      files: [
        'src/actions/note/noteWriter.ts',
        'src/actions/titleSync.ts',
        'src/actions/ownElements.ts',
        'src/actions/markerApply.ts',
        'src/actions/editMarkerDrop.ts',
      ],
      rules: {'no-restricted-syntax': ['error', ...NO_CLIPBOARD, SDK_TYPES_ONLY]},
    },
    {
      files: ['src/ui/**'],
      rules: layer(['**/screens/**'], 'ui/ holds shared building blocks; screens import them, not the other way round.'),
    },
    {
      files: ['src/utils/log.ts', 'src/utils/errorLog.ts', 'scripts/**', '__tests__/**'],
      rules: {'no-console': 'off'},
    },
    {
      files: ['src/supernote/httpFetch.ts'],
      rules: {'no-restricted-globals': 'off'},
    },
  ],
};
