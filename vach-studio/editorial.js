(() => {
  const field = document.getElementById('ed-search');
  if (field) {
    const rows = [...document.querySelectorAll('.ed-entry')];
    const searchText = rows.map(row => row.textContent.toLocaleLowerCase('de'));
    const status = document.querySelector('.ed-status');
    field.closest('.ed-catalog-control').hidden = false;
    function filterEntries() {
      const terms = field.value.trim().toLocaleLowerCase('de').split(/\s+/).filter(Boolean);
      let count = 0;
      rows.forEach((row, index) => {
        row.hidden = !terms.every(term => searchText[index].includes(term));
        if (!row.hidden) count++;
      });
      if (!terms.length) status.textContent = '';
      else if (count === 0) status.textContent = 'Kein Beitrag gefunden. Versuchen Sie einen anderen Suchbegriff.';
      else status.textContent = count === 1 ? 'Ein Beitrag gefunden.' : count + ' Beiträge gefunden.';
    }
    field.addEventListener('input', filterEntries);
    filterEntries();
  }

  const section = document.querySelector('.ed-prose');
  if (!section) return;
  const outline = document.querySelector('.ed-outline');
  if (matchMedia('(min-width: 731px)').matches) outline.open = true;

  const bar = document.querySelector('.ed-progress');
  const fill = bar.firstElementChild;
  let frame = 0;
  function paintProgress() {
    frame = 0;
    const rect = section.getBoundingClientRect();
    const available = document.documentElement.clientHeight - bar.offsetHeight;
    const travel = Math.max(1, rect.height - available);
    const progress = Math.max(0, Math.min(1, (bar.getBoundingClientRect().bottom - rect.top) / travel));
    fill.style.transform = 'scaleX(' + progress + ')';
  }
  function queuePaint() {
    if (!frame) frame = requestAnimationFrame(paintProgress);
  }
  window.addEventListener('scroll', queuePaint, {passive:true});
  window.addEventListener('resize', queuePaint, {passive:true});
  if ('ResizeObserver' in window) new ResizeObserver(queuePaint).observe(section);
  queuePaint();
})();
