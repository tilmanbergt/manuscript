const {getDefaultConfig, mergeConfig} = require('@react-native/metro-config');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * `txt` is an asset type so the font's license (assets/fonts/OFL.txt) travels in the package next
 * to the bundled font (technical-design-fonts-layout.md §3.4); `ttf` is one already.
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const defaults = getDefaultConfig(__dirname);
const config = {
  resolver: {assetExts: [...defaults.resolver.assetExts, 'txt']},
};

module.exports = mergeConfig(defaults, config);
