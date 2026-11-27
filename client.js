(() => {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const status = document.querySelector('#site-status');
  const backToTop = document.querySelector('#back-to-top');
  const announce = message => {
    if (!status) return;
    status.textContent = '';
    window.requestAnimationFrame(() => { status.textContent = message; status.classList.add('is-visible'); });
    window.clearTimeout(announce.timer);
    announce.timer = window.setTimeout(() => status.classList.remove('is-visible'), 3200);
  };
  const updateCart = count => {
    document.querySelectorAll('.cart-count').forEach(el => { el.textContent = String(count); });
    document.querySelectorAll('.cart-link').forEach(el => {
      el.setAttribute('aria-label', `Cart, ${count} ${count === 1 ? 'item' : 'items'}`);
      el.classList.remove('cart-pulse');
      if (!reducedMotion) window.requestAnimationFrame(() => el.classList.add('cart-pulse'));
    });
  };

  document.addEventListener('submit', async event => {
    const form = event.target.closest('.js-add-form');
    if (!form || !window.fetch) return;
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    button.classList.add('is-loading');
    button.setAttribute('aria-busy','true');
    try {
      const response = await fetch(form.action, {
        method: 'POST', body: new URLSearchParams(new FormData(form)),
        headers: {'Accept': 'application/json'}, credentials: 'same-origin'
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.message || 'Could not add this item.');
      updateCart(data.count);
      announce(`${data.name} added to your cart.`);
      window.setTimeout(() => { button.disabled = false; button.classList.remove('is-loading'); button.removeAttribute('aria-busy'); }, 650);
    } catch (error) {
      button.disabled = false;
      button.classList.remove('is-loading');
      button.removeAttribute('aria-busy');
      announce(error.message || 'Could not add this item. Please try again.');
    }
  });

  if (backToTop) {
    const update = () => backToTop.hidden = window.scrollY < 520;
    window.addEventListener('scroll', update, {passive:true});
    backToTop.addEventListener('click', () => window.scrollTo({top:0,behavior:reducedMotion?'auto':'smooth'}));
    update();
  }

  if (!reducedMotion && 'IntersectionObserver' in window) {
    const cards = document.querySelectorAll('.product-card');
    cards.forEach(card => card.classList.add('will-reveal'));
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) { entry.target.classList.add('is-revealed'); observer.unobserve(entry.target); }
      });
    }, {rootMargin:'0px 0px -30px',threshold:.08});
    cards.forEach(card => observer.observe(card));
  }
})();
