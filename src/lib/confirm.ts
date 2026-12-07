/*
 * In-app replacement for window.confirm (inspired by reivering PR #12):
 * embedded browsers and installed PWAs can suppress native popups and silently cancel actions.
 */
export function confirmDialog(message: string, action: string): Promise<boolean> {
  const dialog = document.createElement('dialog');
  dialog.className = 'm-auto w-[min(360px,calc(100vw-32px))] rounded-[12px] bg-elevated border border-strong p-4 text-primary backdrop:bg-black/60';
  const text = dialog.appendChild(document.createElement('p'));
  text.className = 'text-[13px] leading-relaxed';
  text.textContent = message;
  const row = dialog.appendChild(document.createElement('form'));
  row.method = 'dialog';
  row.className = 'mt-4 flex justify-end gap-2';
  for (const [value, label, style] of [
    ['', 'Cancel', 'text-secondary hover:text-primary'],
    ['ok', action, 'btn-primary font-medium'],
  ]) {
    const button = row.appendChild(document.createElement('button'));
    button.value = value;
    button.textContent = label;
    button.className = `h-8 px-3 rounded-[8px] text-[12.5px] cursor-pointer ${style}`;
  }
  document.body.appendChild(dialog);
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(dialog.returnValue === 'ok');
    });
    dialog.showModal();
  });
}
