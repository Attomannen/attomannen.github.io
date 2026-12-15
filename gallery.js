// Leave custom links and the shader controls alone.
(() => {
  const dialog = document.createElement('dialog');
  if (!dialog.showModal) return;
  dialog.className = 'gallery';
  dialog.setAttribute('aria-label', 'Image viewer');
  dialog.innerHTML = `<img alt="">
    <div><button type="button" aria-label="Previous image">←</button>
    <span aria-live="polite"></span>
    <button type="button" aria-label="Next image">→</button>
    <button type="button" autofocus>Close</button></div>`;
  const [prev, next, close] = dialog.querySelectorAll('button');
  const full = dialog.querySelector('img');
  const images = [...document.querySelectorAll('.art-lead img, .art-grid img, .wide img, .shots img')]
    .filter(img => !img.closest('a, button'));
  if (!images.length) return;
  document.body.append(dialog);
  let index;
  function show(i) {
    index = (i + images.length) % images.length;
    const image = images[index];
    full.src = image.src;
    full.alt = image.alt;
    dialog.querySelector('span').textContent = (index + 1) + ' / ' + images.length;
  }
  images.forEach((image, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'enlarge';
    button.setAttribute('aria-label', 'Enlarge ' + image.alt);
    image.replaceWith(button);
    button.append(image);
    button.onclick = () => { show(i); dialog.showModal(); };
  });
  prev.hidden = next.hidden = images.length === 1;
  prev.onclick = () => show(index - 1);
  next.onclick = () => show(index + 1);
  close.onclick = () => dialog.close();
  dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
  dialog.onkeydown = e => {
    if (e.key === 'ArrowLeft') prev.click();
    if (e.key === 'ArrowRight') next.click();
  };
})();
