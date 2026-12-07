import { Plugin, PluginKey } from '@milkdown/prose/state';
import type { EditorView } from '@milkdown/prose/view';
import { $prose, type $Prose } from '@milkdown/utils';

const SUPPORTED_IMAGE_MIME = new Map<string, string>([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['gif', 'image/gif'],
  ['webp', 'image/webp'],
  ['svg', 'image/svg+xml'],
]);

const IMAGE_PASTE_PLUGIN_KEY = new PluginKey('MARKNOTE_IMAGE_PASTE');

export type ReadImageAsBase64 = (filePath: string) => Promise<string>;

export function inferImageMimeFromPath(filePath: string): string | null {
  const clean = filePath.split(/[?#]/)[0] ?? filePath;
  const base = clean.split(/[\\/]/).pop() ?? clean;
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === base.length - 1) {
    return null;
  }
  const ext = base.slice(dotIdx + 1).toLowerCase();
  return SUPPORTED_IMAGE_MIME.get(ext) ?? null;
}

export function imageAltFromName(nameOrPath: string): string {
  const base = nameOrPath.split(/[\\/]/).pop()?.trim() ?? '';
  if (!base) {
    return 'image';
  }
  const dotIdx = base.lastIndexOf('.');
  const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  return stem.trim() || 'image';
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode image as Base64 data URL'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

async function fileToImageDataUrl(file: File): Promise<string> {
  const mime =
    file.type && file.type.startsWith('image/')
      ? file.type
      : (inferImageMimeFromPath(file.name) ?? 'image/png');
  const normalizedBlob = file.type === mime ? file : new Blob([file], { type: mime });
  return blobToDataUrl(normalizedBlob);
}

function isSupportedImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) {
    return true;
  }
  return inferImageMimeFromPath(file.name) !== null;
}

export function extractImageFilesFromDataTransfer(
  dataTransfer: DataTransfer | null | undefined,
): File[] {
  if (!dataTransfer) {
    return [];
  }

  const collected: File[] = [];
  const seen = new Set<File>();

  if (dataTransfer.files) {
    for (let i = 0; i < dataTransfer.files.length; i += 1) {
      const file = dataTransfer.files[i];
      if (file && isSupportedImageFile(file) && !seen.has(file)) {
        seen.add(file);
        collected.push(file);
      }
    }
  }

  if (collected.length === 0 && dataTransfer.items) {
    for (let i = 0; i < dataTransfer.items.length; i += 1) {
      const item = dataTransfer.items[i];
      if (!item || item.kind !== 'file') {
        continue;
      }
      const file = item.getAsFile();
      if (file && isSupportedImageFile(file) && !seen.has(file)) {
        seen.add(file);
        collected.push(file);
      }
    }
  }

  return collected;
}

function parseFileUriToLocalPath(raw: string): string | null {
  const trimmed = raw.trim().replace(/^["']|["']$/g, '');
  if (!trimmed) {
    return null;
  }
  if (trimmed.toLowerCase().startsWith('file://')) {
    try {
      const url = new URL(trimmed);
      let decoded = decodeURIComponent(url.pathname);
      if (/^\/[A-Za-z]:/.test(decoded)) {
        decoded = decoded.slice(1);
      }
      if (url.host) {
        return `\\\\${url.host}${decoded.replace(/\//g, '\\')}`;
      }
      return decoded.replace(/\//g, '\\');
    } catch {
      return null;
    }
  }
  if (/^[A-Za-z]:[\\/]/.test(trimmed) || trimmed.startsWith('\\\\') || trimmed.startsWith('/')) {
    return trimmed;
  }
  return null;
}

export function insertDataUrlImage(
  view: EditorView,
  src: string,
  alt = 'image',
  pos?: number,
): boolean {
  if (!view.editable || !src.startsWith('data:image/')) {
    return false;
  }

  const imageType = view.state.schema.nodes.image;
  if (!imageType) {
    return false;
  }

  const node = imageType.create({ src, alt });
  const tr =
    typeof pos === 'number'
      ? view.state.tr.insert(pos, node)
      : view.state.tr.replaceSelectionWith(node);
  view.dispatch(tr.scrollIntoView());
  return true;
}

async function insertResolvedImages<T>(
  view: EditorView,
  items: T[],
  toDataUrl: (item: T) => Promise<string>,
  toAlt: (item: T) => string,
  pos?: number,
): Promise<number> {
  if (!view.editable) {
    return 0;
  }

  let insertedCount = 0;
  for (const item of items) {
    const dataUrl = await toDataUrl(item);
    if (!view.editable) {
      break;
    }
    const insertPos = typeof pos === 'number' ? pos + insertedCount : undefined;
    if (insertDataUrlImage(view, dataUrl, toAlt(item), insertPos)) {
      insertedCount += 1;
    }
  }
  return insertedCount;
}

export function insertImagePaths(
  view: EditorView,
  paths: string[],
  readImageAsBase64: ReadImageAsBase64,
  pos?: number,
): Promise<number> {
  const imagePaths = paths.filter((p) => inferImageMimeFromPath(p) !== null);
  return insertResolvedImages(view, imagePaths, readImageAsBase64, imageAltFromName, pos);
}

function insertImageFiles(view: EditorView, files: File[], pos?: number): Promise<number> {
  return insertResolvedImages(
    view,
    files,
    fileToImageDataUrl,
    (file) => imageAltFromName(file.name),
    pos,
  );
}

export function createImagePastePlugin(options?: {
  readImageAsBase64?: ReadImageAsBase64;
}): $Prose {
  return $prose(() => {
    return new Plugin({
      key: IMAGE_PASTE_PLUGIN_KEY,
      props: {
        handlePaste: (view, event) => {
          if (!view.editable) {
            return false;
          }

          const files = extractImageFilesFromDataTransfer(event.clipboardData);
          if (files.length > 0) {
            event.preventDefault();
            void insertImageFiles(view, files).catch((err) => {
              console.error('Failed to embed pasted image:', err);
            });
            return true;
          }

          const readImage = options?.readImageAsBase64;
          const plain = event.clipboardData?.getData('text/plain') ?? '';
          const localPath = parseFileUriToLocalPath(plain);
          if (readImage && localPath && inferImageMimeFromPath(localPath) !== null) {
            event.preventDefault();
            void insertImagePaths(view, [localPath], readImage).catch((err) => {
              console.error('Failed to embed pasted image path:', err);
            });
            return true;
          }

          return false;
        },
        handleDrop: (view, event, _slice, moved) => {
          if (moved || !view.editable) {
            return false;
          }

          const dropPos = view.posAtCoords({
            left: event.clientX,
            top: event.clientY,
          })?.pos;

          const files = extractImageFilesFromDataTransfer(event.dataTransfer);
          if (files.length > 0) {
            event.preventDefault();
            void insertImageFiles(view, files, dropPos).catch((err) => {
              console.error('Failed to embed dropped image:', err);
            });
            return true;
          }

          const readImage = options?.readImageAsBase64;
          const uriList = event.dataTransfer?.getData('text/uri-list') ?? '';
          if (readImage && uriList) {
            const candidatePaths = uriList
              .split(/\r?\n/)
              .filter((line) => !line.startsWith('#'))
              .map(parseFileUriToLocalPath)
              .filter((p): p is string => p !== null && inferImageMimeFromPath(p) !== null);
            if (candidatePaths.length > 0) {
              event.preventDefault();
              void insertImagePaths(view, candidatePaths, readImage, dropPos).catch((err) => {
                console.error('Failed to embed dropped image path:', err);
              });
              return true;
            }
          }

          return false;
        },
      },
    });
  });
}
