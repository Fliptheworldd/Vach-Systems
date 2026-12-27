(() => {
  const section = document.getElementById('logotausch');
  if (!section) return;

  const examples = [
    { name: 'KANT', industry: 'Metallbau', look: 'werk' },
    { name: 'Lune', industry: 'Kosmetik', look: 'salon' },
    { name: 'RAUM', industry: 'Immobilien', look: 'haus' }
  ];
  const verdicts = [
    'Zurück beim Metallbau. Die Überschrift sitzt immer noch.',
    'Vom Metallbau zur Kosmetik. Der Text hat’s nicht gemerkt.',
    'Drei Branchen, dieselbe Überschrift. Welche Firma bleibt im Kopf?'
  ];
  const byClass = name => section.querySelector('.lt-' + name);
  const original = byClass('lockup');
  const mock = byClass('window');
  const verdict = byClass('verdict');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const gate = document.createElement('div');
  gate.className = 'lt-gate';
  const reel = document.createElement('div');
  reel.className = 'lt-reel';
  original.replaceWith(gate);
  gate.append(reel);

  // The strip always has a plate on either side of the window. Recycling the
  // hidden end plates lets repeated presses run straight through the last logo.
  const plates = [-1, 0, 1].map(() => {
    const plate = original.cloneNode(true);
    reel.append(plate);
    return { plate, name: plate.querySelector('b'), industry: plate.querySelector('small') };
  });

  function wrap(index) {
    return (index % examples.length + examples.length) % examples.length;
  }

  let sequence = 0;
  let position = 0;
  let velocity = 0;
  let renderedIndex;
  let frame = 0;
  let lastTime = 0;

  function paint() {
    const index = Math.floor(position);
    if (renderedIndex !== index) {
      plates.forEach(({plate, name, industry}, slot) => {
        const sample = examples[wrap(index + slot - 1)];
        plate.dataset.look = sample.look;
        name.textContent = sample.name;
        industry.textContent = sample.industry;
      });
      renderedIndex = index;
    }
    reel.style.transform = 'translate3d(' + (-(1 + position - index) * 100).toFixed(3) + '%,0,0)';
  }

  function settle() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
    position = sequence;
    velocity = 0;
    gate.removeAttribute('data-moving');
    paint();
  }

  function wind(now) {
    const dt = Math.min(.05, (now - lastTime) / 1000);
    lastTime = now;
    // Exact damped spring step. The small overshoot reads as a mechanical detent.
    const delta = position - sequence;
    const friction = 12.5;
    const oscillation = 11;
    const decay = Math.exp(-friction * dt);
    const cosine = Math.cos(oscillation * dt);
    const sine = Math.sin(oscillation * dt);
    const b = (velocity + friction * delta) / oscillation;
    position = sequence + decay * (delta * cosine + b * sine);
    velocity = decay * (velocity * cosine - (delta * oscillation + friction * b) * sine);
    paint();
    if (Math.abs(sequence - position) < .001 && Math.abs(velocity) < .022) {
      settle();
      return;
    }
    frame = requestAnimationFrame(wind);
  }

  const announcement = document.createElement('span');
  announcement.className = 'lt-reader';
  const printed = document.createElement('span');
  printed.className = 'lt-printed';
  printed.setAttribute('aria-hidden', 'true');
  verdict.replaceChildren(announcement, printed);

  function printVerdict(sentence) {
    announcement.textContent = sentence;
    const fragment = document.createDocumentFragment();
    for (const [index, word] of sentence.split(' ').entries()) {
      if (index) fragment.append(' ');
      const edge = document.createElement('span');
      edge.className = 'lt-type-mask';
      const ink = document.createElement('span');
      ink.className = 'lt-type-ink';
      ink.style.setProperty('--lt-word', index);
      ink.textContent = word;
      edge.append(ink);
      fragment.append(edge);
    }
    printed.replaceChildren(fragment);
  }

  paint();
  byClass('swap').addEventListener('click', () => {
    sequence++;
    const active = wrap(sequence);
    const sample = examples[active];
    mock.setAttribute('aria-label', 'Fiktive Website von ' + sample.name + ' ' + sample.industry + '. Die Überschrift lautet: Maßgeschneiderte Lösungen für Ihren Erfolg.');
    printVerdict(verdicts[active]);
    if (reduced.matches || document.hidden) {
      settle();
      return;
    }
    gate.setAttribute('data-moving', '');
    if (!frame) {
      lastTime = performance.now();
      frame = requestAnimationFrame(wind);
    }
  });

  reduced.addEventListener('change', () => {
    if (reduced.matches) settle();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && frame) settle();
  });
  async function shareTest() {
    const url = new URL(location.pathname, location.origin);
    url.hash = 'logotausch';
    const shareStatus = byClass('share-status');
    const fallback = byClass('fallback');
    shareStatus.textContent = '';
    fallback.hidden = true;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'Der Logo-Tausch · VACHSYSTEMS', text: 'Würden Sie die Firma ohne ihr Logo erkennen?', url: url.href });
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url.href);
      shareStatus.textContent = 'Link zum Logo-Tausch kopiert.';
    } catch {
      fallback.hidden = false;
      const field = fallback.querySelector('input');
      field.value = url.href;
      field.focus();
      field.select();
    }
  }

  byClass('share').addEventListener('click', shareTest);
})();
