import {Image, NativeModules} from 'react-native';

/**
 * Where a file bundled with the plugin (a Metro asset, `require('…/x.ttf')`) lies on the device
 * (technical-design-fonts-layout.md §3.4, route A). Metro copies non-image assets into `raw/` next
 * to the bundle; React Native's resolver turns the asset into a `file://` address when the bundle
 * was loaded from a file, which is how the plugin host loads it.
 */
export type BundledAsset = {
  /** What React Native's resolver answered, as it is. */
  uri: string | null;
  /** The file path when the answer is a `file://` address, else null. */
  path: string | null;
};

export function resolveBundledAsset(asset: number): BundledAsset {
  const uri = Image.resolveAssetSource(asset)?.uri ?? null;
  return {uri, path: filePathOf(uri)};
}

/** The address the running bundle was loaded from, for diagnosis. */
export function bundleScriptUrl(): string | null {
  const sourceCode = NativeModules.SourceCode as {getConstants?: () => {scriptURL?: string}; scriptURL?: string} | undefined;
  return sourceCode?.getConstants?.().scriptURL ?? sourceCode?.scriptURL ?? null;
}

function filePathOf(uri: string | null): string | null {
  if (!uri) {
    return null;
  }
  if (uri.startsWith('file://')) {
    return decodeURI(uri.slice('file://'.length));
  }
  return uri.startsWith('/') ? uri : null;
}
