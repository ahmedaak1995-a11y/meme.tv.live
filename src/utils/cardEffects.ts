import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';

export function updateCardTilt(e: ReactPointerEvent<HTMLElement>) {
  const el = e.currentTarget;
  const clientX = e.clientX;
  const clientY = e.clientY;
  window.requestAnimationFrame(() => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const nx = Math.max(-1, Math.min(1, (x / rect.width) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, (y / rect.height) * 2 - 1));
    const rx = (-ny * 15).toFixed(2);
    const ry = (nx * 16.5).toFixed(2);
    const dist = Math.min(1, Math.hypot(nx, ny));
    const tiltScale = (1.035 + (1 - dist) * 0.03).toFixed(3);
    el.dataset.tilting = 'true';
    el.style.setProperty('--mx', `${x.toFixed(1)}px`);
    el.style.setProperty('--my', `${y.toFixed(1)}px`);
    el.style.setProperty('--rx', `${rx}deg`);
    el.style.setProperty('--ry', `${ry}deg`);
    el.style.setProperty('--px', `${(nx * 10).toFixed(1)}px`);
    el.style.setProperty('--py', `${(ny * 8).toFixed(1)}px`);
    el.style.setProperty('--ty', '-8px');
    el.style.setProperty('--tilt-scale', tiltScale);
  });
}

export function resetCardTilt(e: ReactPointerEvent<HTMLElement>) {
  const el = e.currentTarget;
  delete el.dataset.tilting;
  el.style.setProperty('--mx', '50%');
  el.style.setProperty('--my', '35%');
  el.style.setProperty('--rx', '0deg');
  el.style.setProperty('--ry', '0deg');
  el.style.setProperty('--px', '0px');
  el.style.setProperty('--py', '0px');
  el.style.setProperty('--ty', '0px');
  el.style.setProperty('--tilt-scale', '1');
}

/**
 * Spawns an animated radial click ripple strictly expanding from the exact pointer coordinate.
 * Compositor-only (transform + opacity) and self-cleans on animationend.
 */
export function spawnCardClickRipple(
  cardEl: HTMLElement | null,
  e: ReactMouseEvent<HTMLElement>
) {
  if (!cardEl) return;
  const rect = cardEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  // Support keyboard-triggered clicks (detail === 0) gracefully from center
  const isKeyboard = e.detail === 0 && e.clientX === 0 && e.clientY === 0;
  const x = isKeyboard ? rect.width / 2 : e.clientX - rect.left;
  const y = isKeyboard ? rect.height / 2 : e.clientY - rect.top;
  const maxDist = Math.max(
    Math.hypot(x, y),
    Math.hypot(rect.width - x, y),
    Math.hypot(x, rect.height - y),
    Math.hypot(rect.width - x, rect.height - y)
  );
  const diameter = Math.ceil(maxDist * 2.15);

  const ripple = document.createElement('span');
  ripple.className = 'ui-moment-ripple';
  ripple.setAttribute('aria-hidden', 'true');
  ripple.style.width = `${diameter}px`;
  ripple.style.height = `${diameter}px`;
  ripple.style.left = `${x - diameter / 2}px`;
  ripple.style.top = `${y - diameter / 2}px`;

  // Expose exact click origin for diagnostics/CSS hooks
  cardEl.style.setProperty('--ripple-x', `${x.toFixed(1)}px`);
  cardEl.style.setProperty('--ripple-y', `${y.toFixed(1)}px`);

  cardEl.appendChild(ripple);
  const cleanup = () => ripple.remove();
  ripple.addEventListener('animationend', cleanup, { once: true });
  window.setTimeout(cleanup, 780);
}
