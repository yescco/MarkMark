export function getAppTitle(documentName?: string): string {
  const trimmed = documentName?.trim();
  return trimmed ? `${trimmed} - MarkNote` : 'MarkNote';
}

function bootstrap(): void {
  const root = document.getElementById('app');
  if (!root) {
    return;
  }
  root.textContent = 'MarkNote ready';
}

if (typeof document !== 'undefined') {
  bootstrap();
}
