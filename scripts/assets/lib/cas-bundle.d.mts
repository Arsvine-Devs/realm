import type { AssetVisibility, LogicalManifestEntry } from '@arsvine/sdk/media';

export interface CasObjectDescriptor {
  logicalPath: string;
  visibility: AssetVisibility;
  ext: string;
  mime: string;
}

export interface FontCasAsset {
  logicalPath: string;
  url: string;
  ext: string;
}

export declare function parseArgs(
  argv: string[],
  defaults: { workspace: string; dist: string },
): { workspace: string; dist: string; env: 'production' | 'preview' };

export declare function writeCasObject(
  objectsRoot: string,
  manifestEntries: Array<Record<string, unknown>>,
  seenLogicalPaths: Set<string>,
  buffer: Buffer,
  descriptor: CasObjectDescriptor,
): Promise<LogicalManifestEntry>;

export declare function rewriteFontCssUrls(
  css: string,
  fontCasAssets: ReadonlyMap<string, FontCasAsset>,
): { css: string; firstPaintLogicalPath?: string };
