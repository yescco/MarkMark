// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  blobToDataUrl,
  extractImageFilesFromDataTransfer,
  inferImageMimeFromPath,
  insertDataUrlImage,
  insertImagePaths,
} from '../src/editor/imagePaste';
import { createMarkNoteEditor, type MarkNoteEditorHandle } from '../src/editor/setup';

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

describe('imagePaste', () => {
  let editor: MarkNoteEditorHandle | null = null;

  afterEach(async () => {
    if (editor) {
      await editor.destroy();
      editor = null;
    }
    document.body.innerHTML = '';
  });

  it('infers supported image MIME types from paths and rejects non-images', () => {
    expect(inferImageMimeFromPath('C:\\shots\\diagram.PNG')).toBe('image/png');
    expect(inferImageMimeFromPath('/tmp/photo.jpg')).toBe('image/jpeg');
    expect(inferImageMimeFromPath('pic.jpeg')).toBe('image/jpeg');
    expect(inferImageMimeFromPath('anim.gif')).toBe('image/gif');
    expect(inferImageMimeFromPath('hero.webp')).toBe('image/webp');
    expect(inferImageMimeFromPath('icon.svg')).toBe('image/svg+xml');
    expect(inferImageMimeFromPath('notes.md')).toBeNull();
    expect(inferImageMimeFromPath('no-extension')).toBeNull();
  });

  it('encodes Blob to Base64 data URL and extracts image files from DataTransfer', async () => {
    const blob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    const dataUrl = await blobToDataUrl(blob);
    expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true);

    const pngFile = new File([new Uint8Array([1, 2, 3])], 'screenshot.png', {
      type: 'image/png',
    });
    const txtFile = new File(['hello'], 'readme.txt', { type: 'text/plain' });

    const dataTransfer = {
      files: [pngFile, txtFile] as unknown as FileList,
      items: [] as unknown as DataTransferItemList,
    } as DataTransfer;

    const extracted = extractImageFilesFromDataTransfer(dataTransfer);
    expect(extracted).toHaveLength(1);
    expect(extracted[0]?.name).toBe('screenshot.png');
  });

  it('embeds pasted image blobs as Base64 data URIs into Markdown', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const onChange = vi.fn();

    editor = await createMarkNoteEditor({
      root: container,
      initialMarkdown: 'Before paste',
      onChange,
    });

    const view = editor.getView();
    const pngFile = new File([new Uint8Array([137, 80, 78, 71])], 'clip.png', {
      type: 'image/png',
    });

    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: {
        files: [pngFile],
        items: [],
        getData: () => '',
      },
    });

    const handled = view.someProp('handlePaste', (fn) => fn(view, pasteEvent, view.state.doc.slice(0, 0)));
    expect(handled).toBe(true);

    await waitMs(250);

    const md = editor.getMarkdown();
    expect(md).toContain('![clip](data:image/png;base64,');
    expect(md).not.toContain('clip.png');
    expect(onChange).toHaveBeenCalled();
  });

  it('embeds dropped local image paths via IPC reader and respects readOnly', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const readImageAsBase64 = vi.fn(async () => {
      return 'data:image/webp;base64,ZmFrZQ==';
    });

    editor = await createMarkNoteEditor({
      root: container,
      initialMarkdown: 'Drop target',
      readImageAsBase64,
    });

    const view = editor.getView();
    const inserted = await insertImagePaths(
      view,
      ['D:\\images\\mockup.webp', 'D:\\docs\\ignored.md'],
      readImageAsBase64,
    );

    expect(inserted).toBe(1);
    expect(readImageAsBase64).toHaveBeenCalledTimes(1);
    expect(readImageAsBase64).toHaveBeenCalledWith('D:\\images\\mockup.webp');

    const md = editor.getMarkdown();
    expect(md).toContain('![mockup](data:image/webp;base64,');
    expect(md).not.toContain('D:\\images\\mockup.webp');

    // Read-only mode blocks image insertion
    editor.setReadOnly(true);
    expect(insertDataUrlImage(view, 'data:image/png;base64,AAAA', 'blocked')).toBe(false);
    expect(await insertImagePaths(view, ['D:\\images\\more.png'], readImageAsBase64)).toBe(0);
  });
});
