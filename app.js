// EcoTrack UG — shared navigation behaviour
(function () {
  const toggle = document.querySelector('[data-menu-toggle]');
  const nav = document.getElementById('site-nav');
  if (!toggle || !nav) return;

  function setOpen(open) {
    nav.classList.toggle('is-open', open);
    toggle.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
  }

  const page = location.pathname.split('/').pop() || 'index.html';
  nav.querySelectorAll('.nav-links a').forEach(link => {
    const target = link.getAttribute('href')?.split('#')[0];
    if (target === page) link.classList.add('active');
  });

  toggle.addEventListener('click', () => {
    setOpen(!nav.classList.contains('is-open'));
  });

  const demoMenu = nav.querySelector('.nav-demo-menu');
  document.addEventListener('click', e => {
    if (demoMenu?.open && !demoMenu.contains(e.target)) demoMenu.open = false;
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && demoMenu?.open) {
      demoMenu.open = false;
      demoMenu.querySelector('summary').focus();
    }
  });

  // Close after choosing a destination
  nav.querySelectorAll('a').forEach(a =>
    a.addEventListener('click', () => setOpen(false))
  );

  // Escape closes; focus returns to the toggle
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && nav.classList.contains('is-open')) {
      setOpen(false);
      toggle.focus();
    }
  });

  // Click outside closes
  document.addEventListener('click', e => {
    if (!nav.contains(e.target) && !toggle.contains(e.target)) setOpen(false);
  });

  // Reset when resizing up to desktop
  window.matchMedia('(min-width: 761px)').addEventListener('change', e => {
    if (e.matches) setOpen(false);
  });
})();