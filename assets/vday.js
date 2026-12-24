/* Valentine's landing page: colour preview + the magnet snap.
   Add to cart itself is handled by global.js (form[data-product-form]);
   without this file the form still submits the chosen colour and quantity. */
(function () {
  'use strict';

  document.querySelectorAll('[data-vday-buy]').forEach(function (root) {
    var photo = root.querySelector('[data-vday-photo]');
    var caption = root.querySelector('[data-vday-caption]');
    var chosen = root.querySelector('[data-vday-chosen]');
    var opening = photo && {
      src: photo.getAttribute('src'),
      srcset: photo.getAttribute('srcset'),
      alt: photo.alt,
      caption: caption ? caption.textContent : ''
    };

    root.addEventListener('change', function (e) {
      var input = e.target;
      if (!input.matches('input[name="id"]')) return;
      if (chosen) chosen.textContent = input.dataset.name;
      if (!photo || !input.dataset.image) return;
      /* the opening photo already shows this colour on real wrists: go back to it */
      if (input.defaultChecked && opening.caption.indexOf(input.dataset.name) !== -1) {
        if (opening.srcset) photo.srcset = opening.srcset;
        photo.src = opening.src;
        photo.alt = opening.alt;
        photo.classList.remove('is-cutout');
        if (caption) caption.textContent = opening.caption;
        return;
      }
      photo.removeAttribute('srcset');
      photo.src = input.dataset.image;
      photo.alt = input.dataset.alt;
      photo.classList.add('is-cutout');
      if (caption) caption.textContent = input.dataset.name;
    });
  });

  document.querySelectorAll('[data-vday-snap]').forEach(function (root) {
    var stage = root.querySelector('[data-vday-stage]');
    var button = root.querySelector('[data-vday-toggle]');
    if (!stage || !button) return;
    var touched = false;

    function set(apart) {
      stage.classList.toggle('is-apart', apart);
      button.textContent = apart ? button.dataset.together : button.dataset.apart;
    }

    button.hidden = false;
    button.addEventListener('click', function () {
      touched = true;
      set(!stage.classList.contains('is-apart'));
    });

    /* Starts joined, so no-JS and reduced-motion visitors see the whole set. */
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !window.IntersectionObserver) return;
    set(true);
    var seen = new IntersectionObserver(function (entries) {
      if (!entries[0].isIntersecting) return;
      seen.disconnect();
      setTimeout(function () { if (!touched) set(false); }, 700);
    }, { threshold: 0.6 });
    seen.observe(stage);
  });
})();
