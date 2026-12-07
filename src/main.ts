import './styles/tokens.css';
import './styles/editor.css';
import { createMarkNoteEditor } from './editor/setup';

export function getAppTitle(documentName?: string): string {
  const trimmed = documentName?.trim();
  return trimmed ? `${trimmed} - MarkNote` : 'MarkNote';
}

async function bootstrap(): Promise<void> {
  const root = document.getElementById('app');
  if (!root) {
    return;
  }

  root.innerHTML = '';
  const scrollContainer = document.createElement('main');
  scrollContainer.className = 'marknote-editor-scroll';

  const editorHost = document.createElement('div');
  editorHost.className = 'marknote-editor-host';

  scrollContainer.appendChild(editorHost);
  root.appendChild(scrollContainer);

  await createMarkNoteEditor({
    root: editorHost,
    initialMarkdown: '',
  });
}

if (typeof document !== 'undefined') {
  void bootstrap();
}
