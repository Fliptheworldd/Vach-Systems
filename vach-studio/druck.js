(() => {
  const proof = document.getElementById('logotausch');
  if (!proof) return;

  const makers = [
    { id: 'kant', name: 'KANT', trade: 'Metallbau' },
    { id: 'ast', name: 'AST', trade: 'Tischlerei' },
    { id: 'fuge', name: 'FUGE', trade: 'Fliesen' },
  ];
  const byline = proof.querySelector('.dp-lockup');
  const slogan = proof.querySelector('.dp-sr');
  const tools = proof.querySelector('.dp-tools');
  const feedback = proof.querySelector('.dp-share-note');
  const copy = proof.querySelector('.dp-copy');
  let selected = 0;
  let manuallySelected = false;
  let scheduled = 0;

  // The ridges are drawn at their displayed resolution so the print also holds at phone DPR.
  const finger = proof.querySelector('.dp-finger');
  function printFinger() {
    const rect = finger.getBoundingClientRect();
    const scale = Math.min(window.devicePixelRatio || 1, 2.5);
    const size = Math.max(64, Math.round(finger.clientWidth * scale));
    if (!rect.width || (finger.width === size && finger.dataset.printed)) return;
    finger.width = size;
    finger.height = Math.round(size / 1.04);
    const pen = finger.getContext('2d');
    if (!pen) return;
    finger.dataset.printed = 'true';
    pen.setTransform(size / 256, 0, 0, finger.height / 246, 0, 0);
    pen.strokeStyle = '#ae2e20';
    pen.lineCap = 'round';
    pen.lineJoin = 'round';
    // Off-centre loops bend up into the pad and join the arches at the lower right.
    pen.save();
    pen.beginPath();
    pen.moveTo(123, 10);
    pen.bezierCurveTo(189, 3, 224, 52, 226, 115);
    pen.bezierCurveTo(228, 172, 210, 218, 172, 230);
    pen.bezierCurveTo(117, 244, 56, 233, 34, 181);
    pen.bezierCurveTo(15, 135, 23, 62, 64, 32);
    pen.bezierCurveTo(82, 19, 103, 13, 123, 10);
    pen.closePath();
    pen.clip();
    for (let ridge = 0; ridge < 39; ridge++) {
      const radius = 3.2 + ridge * 3.85;
      pen.lineWidth = 1.55 + .35 * Math.sin(ridge * 2.16);
      pen.beginPath();
      let previousInk = false;
      for (let segment = 0; segment <= 190; segment++) {
        const angle = segment * Math.PI * 2 / 190;
        const sin = Math.sin(angle);
        const cos = Math.cos(angle);
        const sway = Math.sin(2 * angle + .2) * 2.1 + Math.cos(3 * angle - .9) * (1.3 + .022 * radius);
        const shaped = radius + sway + .28 * Math.sin(15 * angle + ridge * .36);
        const upper = Math.max(0, -sin);
        const x = 119 + .078 * radius + shaped * (.78 + .15 * upper) * cos + 9 * upper * upper + .12 * shaped * sin;
        const y = 124 - .075 * radius + shaped * (1.03 + .10 * Math.max(0, cos)) * sin + 5.3 * Math.sin(2 * angle - .9) * Math.min(1, radius / 37);
        const rupture = (segment + ridge * 13) % (51 + (ridge * 3) % 17);
        const ink = rupture > (ridge % 5 === 0 ? 2 : 0) && !(ridge % 7 === 0 && sin > .93 && cos > 0);
        if (!ink) {previousInk = false; continue;}
        if (previousInk) pen.lineTo(x, y); else pen.moveTo(x, y);
        previousInk = true;
      }
      pen.stroke();
    }
    pen.restore();
  }

  function showMaker(index) {
    if (selected === index) return;
    selected = index;
    const maker = makers[index];
    byline.dataset.maker = maker.id;
    byline.querySelector('strong').textContent = maker.name;
    byline.querySelector('small').textContent = maker.trade;
    proof.style.setProperty('--dp-line', index === 0 ? '0' : '1');
    slogan.textContent = index === 0 ? 'Unverwechselbar.' : 'Das Un ist durchgestrichen. Übrig bleibt das Wort verwechselbar.';
  }

  function followPaper() {
    scheduled = 0;
    if (manuallySelected) return;
    const height = document.documentElement.clientHeight;
    const progress = 1 - byline.getBoundingClientRect().top / height;
    showMaker(progress < .30 ? 0 : progress < .63 ? 1 : 2);
  }

  function schedule() {
    if (!scheduled) scheduled = requestAnimationFrame(followPaper);
  }

  tools.querySelector('.dp-swap').addEventListener('click', () => {
    manuallySelected = true;
    showMaker((selected + 1) % makers.length);
    feedback.textContent = makers[selected].name + ', ' + makers[selected].trade + '. Der Slogan bleibt gleich.';
    proof.classList.remove('dp-touch');
    requestAnimationFrame(() => requestAnimationFrame(() => proof.classList.add('dp-touch')));
  });

  tools.querySelector('.dp-share').addEventListener('click', async () => {
    const url = new URL('#logotausch', window.location.origin + '/').href;
    copy.hidden = true;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Die Logo-Probe von vachsystems', url });
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      feedback.textContent = 'Link zur Logo-Probe kopiert.';
    } catch {
      feedback.textContent = '';
      copy.hidden = false;
      const field = copy.querySelector('input');
      field.value = url;
      field.focus();
      field.select();
    }
  });

  tools.hidden = false;
  if ('ResizeObserver' in window) {
    const size = new ResizeObserver(printFinger);
    size.observe(finger);
  } else {
    printFinger();
    window.addEventListener('resize', printFinger, { passive: true });
  }
  if ('IntersectionObserver' in window) {
    const view = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        schedule();
        window.addEventListener('scroll', schedule, { passive: true });
        window.addEventListener('resize', schedule, { passive: true });
      } else {
        manuallySelected = false;
        window.removeEventListener('scroll', schedule);
        window.removeEventListener('resize', schedule);
      }
    });
    view.observe(proof);
  }
})();
