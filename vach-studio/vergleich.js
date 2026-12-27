(() => {
  const section = document.querySelector('.kb-proof');
  if (!section) return;

  const companies = ['KANT', 'FALZ', 'LOT'];
  const name = section.querySelector('[data-kb-name]');
  const current = section.querySelector('.kb-which');
  const controls = section.querySelector('.kb-controls');
  const swap = section.querySelector('.kb-swap');
  const share = section.querySelector('.kb-share');
  const status = section.querySelector('.kb-share-status');
  const fallback = section.querySelector('.kb-copy-link');
  let active = 0;

  section.querySelector('[data-kb-instruction]').textContent = 'Tauschen Sie unten den Firmennamen. Welchen Satz müssten Sie jetzt umschreiben?';
  controls.hidden = false;
  swap.addEventListener('click', () => {
    active = (active + 1) % companies.length;
    name.textContent = companies[active];
    current.textContent = companies[active] + ' Metallbau';
  });

  share.hidden = false;
  share.addEventListener('click', async () => {
    const url = new URL('#logotausch', window.location.origin + '/').href;
    fallback.hidden = true;
    status.textContent = '';
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'Die Austauschprobe von vachsystems', url });
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      status.textContent = 'Link zum Vergleich kopiert.';
    } catch {
      const field = fallback.querySelector('input');
      field.value = url;
      fallback.hidden = false;
      field.focus();
      field.select();
    }
  });
})();
