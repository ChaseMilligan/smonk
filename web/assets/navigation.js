(() => {
  const navigation = document.querySelector('.section-nav');
  const backToTop = document.querySelector('.back-to-top');
  if (!navigation || !backToTop) return;

  let lastScroll = window.scrollY;

  function updateScroll() {
    const currentScroll = Math.max(0, window.scrollY);
    backToTop.hidden = currentScroll <= window.innerHeight;
    if (currentScroll < 40 || currentScroll < lastScroll - 5) {
      navigation.classList.remove('is-hidden');
      lastScroll = currentScroll;
    } else if (currentScroll > lastScroll + 5) {
      navigation.classList.add('is-hidden');
      lastScroll = currentScroll;
    }
  }

  function updateLinks() {
    navigation.querySelectorAll('a[href^="#"]').forEach((link) => {
      const target = document.getElementById(link.hash.slice(1));
      const hidden = !target || !!target.closest('[hidden]');
      if (link.hidden !== hidden) link.hidden = hidden;
    });
  }

  window.addEventListener('scroll', updateScroll, { passive: true });
  window.addEventListener('resize', updateScroll);
  backToTop.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  });
  new MutationObserver(updateLinks).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['hidden'],
  });
  updateLinks();
  updateScroll();
})();