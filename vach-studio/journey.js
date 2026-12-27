(() => {
  const panel = document.querySelector('.vj-console');
  const exercise = document.querySelector('.vj-exercise');
  if (!panel || !exercise) return;

  const views = [...panel.querySelectorAll('[data-vj-view]')];
  for (const button of views) {
    button.addEventListener('click', () => {
      for (const item of views) {
        const selected = item === button;
        item.setAttribute('aria-pressed', String(selected));
        document.getElementById(item.getAttribute('aria-controls')).hidden = !selected;
      }
    });
  }

  const choices = exercise.querySelectorAll('[data-vj-answer]');
  const feedback = exercise.querySelector('.vj-feedback');
  const retry = exercise.querySelector('.vj-retry');
  const quote = exercise.querySelector('.vj-quote');
  const initialQuote = quote.innerHTML;
  for (const button of choices) {
    button.addEventListener('click', () => {
      const corrected = button.dataset.vjAnswer === 'correct';
      exercise.dataset.result = corrected ? 'correct' : 'review';
      for (const choice of choices) choice.setAttribute('aria-pressed', String(choice === button));
      if (corrected) {
        quote.textContent = '„Wir rufen Sie am Freitag wegen des neuen Geländers zurück.“';
        feedback.textContent = 'Genau. Die Antwort bestätigt jetzt nur das, was der Kunde angefragt hat.';
      } else {
        quote.innerHTML = initialQuote;
        feedback.textContent = 'Der Kunde wollte einen Anruf. Die KI verspricht ihm hier einen Besuch.';
      }
      retry.hidden = !corrected;
    });
  }
  retry.addEventListener('click', () => {
    delete exercise.dataset.result;
    quote.innerHTML = initialQuote;
    feedback.textContent = '';
    for (const choice of choices) choice.removeAttribute('aria-pressed');
    retry.hidden = true;
    choices[0].focus();
  });
})();
