// Ouverture : le logo s'anime une fois par lancement, pas quand la page se recharge ni au retour d'un lien (COROS, Claude, invitation).
try {
  if (!sessionStorage.getItem('intro') && !location.hash.includes('=')) document.documentElement.classList.add('intro');
  sessionStorage.setItem('intro', '1');
} catch {}
