// Renders Settings → About (src/screens/manuscript/settings/AboutSettings.tsx): the version, the
// build and device lines on the left, What's new on the right with one choice per bundled version.
import React from 'react';
import {Text} from 'react-native';
import renderer, {act, type ReactTestInstance} from 'react-test-renderer';
import AboutSettings from '../../src/screens/manuscript/settings/AboutSettings';

jest.mock('../../src/utils/screenRefresh', () => ({requestEinkRefresh: jest.fn()}));
jest.mock('../../src/actions/problemReport', () => ({
  reportDevice: () => ({manufacturer: 'Ratta', model: 'Supernote A5 X', os: 'Android 8.1 · fingerprint', screen: null}),
}));
jest.mock('../../src/generated/buildInfo', () => ({
  BUILD_INFO: {
    version: '0.3.0',
    versionCode: 473462,
    label: '0.5.0-alpha+a1b2c3d',
    nextVersion: '0.5.0',
    stage: 'alpha',
    commit: 'a1b2c3d',
    dirty: false,
    release: false,
    builtAt: '2026-12-12T12:00:00Z',
    snPluginLib: '0.1.40',
  },
}));
jest.mock('../../src/generated/changelog', () => ({
  CHANGELOG: [
    {version: 'Unreleased', date: null, markdown: '### Added\n\n- Settings → About.'},
    {version: '0.3.0', date: '2026-12-09', markdown: '### Changed\n\n- The Review.'},
  ],
  CHANGELOG_TOTAL: 5,
}));

function texts(root: ReactTestInstance): string[] {
  return root.findAllByType(Text).map(node => {
    const children = ([] as unknown[]).concat(node.props.children);
    return children.filter(child => typeof child === 'string' || typeof child === 'number').join('');
  });
}

function pressText(tree: renderer.ReactTestRenderer, label: string): void {
  const text = tree.root.findAll(node => node.type === Text && node.props.children === label)[0];
  let node: ReactTestInstance | null = text;
  while (node && typeof node.props.onPress !== 'function') {
    node = node.parent;
  }
  act(() => node?.props.onPress());
}

describe('Settings → About', () => {
  it('shows the version, the build, the device and the newest notes, and switches versions', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<AboutSettings />);
    });
    let shown = texts(tree.root);
    expect(shown).toContain('Manuscript 0.5.0 alpha');
    expect(shown).toContain('Edit like it’s paper. Keep it as text.');
    expect(shown).toContain('build 473462 · 2026-12-12');
    expect(shown).toContain('commit a1b2c3d · development build');
    expect(shown).toContain('Ratta Supernote A5 X · Android 8.1');
    expect(shown).toContain('0.5.0 (in progress)');
    expect(shown.some(line => line.includes('• Settings → About.'))).toBe(true);
    expect(shown).toContain('Earlier versions: CHANGELOG.md at github.com/tilmanbergt/manuscript');

    pressText(tree, '0.3.0');
    shown = texts(tree.root);
    expect(shown).toContain('0.3.0 · 2026-12-09');
    expect(shown.some(line => line.includes('• The Review.'))).toBe(true);
  });
});
