/**
 * Pure spatial navigation and Android TV / Smart TV remote-control handler.
 * Supports D-pad arrow keys, OK/Enter, Back/Escape, Channel Up/Down,
 * MediaPlayPause, Mute (M), and Fullscreen (F) across TVs, tablets, and desktops.
 */

export type RemoteDirection = 'up' | 'down' | 'left' | 'right';

export interface RectBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface SpatialCandidate {
  id: string;
  rect: RectBox;
}

/**
 * Pure geometric spatial neighbor lookup for D-pad navigation.
 * Favors aligned candidates in the requested direction and avoids diagonal jumps.
 */
export function findNextFocusableInDirection(
  origin: RectBox,
  candidates: SpatialCandidate[],
  direction: RemoteDirection
): string | null {
  const ox = origin.left + origin.width / 2;
  const oy = origin.top + origin.height / 2;

  let bestId: string | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const c of candidates) {
    if (c.rect.width <= 0 || c.rect.height <= 0) continue;
    const cx = c.rect.left + c.rect.width / 2;
    const cy = c.rect.top + c.rect.height / 2;
    const dx = cx - ox;
    const dy = cy - oy;

    let primaryDist = 0;
    let secondaryDist = 0;

    if (direction === 'right') {
      if (dx <= 6) continue;
      primaryDist = dx;
      secondaryDist = Math.abs(dy);
    } else if (direction === 'left') {
      if (dx >= -6) continue;
      primaryDist = -dx;
      secondaryDist = Math.abs(dy);
    } else if (direction === 'down') {
      if (dy <= 6) continue;
      primaryDist = dy;
      secondaryDist = Math.abs(dx);
    } else {
      if (dy >= -6) continue;
      primaryDist = -dy;
      secondaryDist = Math.abs(dx);
    }

    // Penalize cross-axis misalignment heavily so rows/columns feel crisp on TV remotes
    const score = primaryDist + secondaryDist * 2.4;
    if (score < bestScore) {
      bestScore = score;
      bestId = c.id;
    }
  }

  return bestId;
}

export interface TvRemoteCallbacks {
  onBack?: () => boolean | void;
  onPrevChannel?: () => void;
  onNextChannel?: () => void;
  onTogglePlayPause?: () => void;
  onToggleMute?: () => void;
  onToggleFullscreen?: () => void;
}

const FOCUSABLE_SELECTOR = [
  '[data-tv-card="true"]',
  'button:not([disabled]):not([aria-hidden="true"])',
  'a[href]:not([aria-hidden="true"])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex="0"]',
].join(', ');

function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !['button', 'submit', 'reset', 'checkbox', 'radio'].includes(type);
  }
  return (el as HTMLElement).isContentEditable === true;
}

function getVisibleFocusables(): HTMLElement[] {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter((el) => {
    const rect = el.getBoundingClientRect();
    if (rect.width < 12 || rect.height < 12) return false;
    const style = window.getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity || '1') > 0;
  });
}

function markTvFocus(el: HTMLElement | null) {
  document.querySelectorAll('[data-tv-focused="true"]').forEach((prev) => {
    prev.removeAttribute('data-tv-focused');
  });
  if (!el) return;
  el.setAttribute('data-tv-focused', 'true');
  el.focus({ preventScroll: false });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
}

export function installTvRemoteController(callbacks: TvRemoteCallbacks = {}): () => void {
  const handleKeyDown = (e: KeyboardEvent) => {
    const active = document.activeElement as HTMLElement | null;
    const editing = isEditableElement(active);

    // Media & TV channel keys work even during playback
    if (e.key === 'ChannelUp' || e.key === 'PageUp') {
      if (callbacks.onNextChannel) {
        e.preventDefault();
        callbacks.onNextChannel();
      }
      return;
    }
    if (e.key === 'ChannelDown' || e.key === 'PageDown') {
      if (callbacks.onPrevChannel) {
        e.preventDefault();
        callbacks.onPrevChannel();
      }
      return;
    }
    if (e.key === 'MediaPlayPause') {
      e.preventDefault();
      if (callbacks.onTogglePlayPause) {
        callbacks.onTogglePlayPause();
      } else {
        const video = document.querySelector('video');
        if (video) {
          if (video.paused) void video.play().catch(() => {});
          else video.pause();
        }
      }
      return;
    }
    if (!editing && (e.code === 'KeyM' || e.key === 'AudioVolumeMute')) {
      if (callbacks.onToggleMute) {
        e.preventDefault();
        callbacks.onToggleMute();
      } else {
        const video = document.querySelector('video');
        if (video) video.muted = !video.muted;
      }
      return;
    }
    if (!editing && e.code === 'KeyF') {
      if (callbacks.onToggleFullscreen) {
        e.preventDefault();
        callbacks.onToggleFullscreen();
      }
      return;
    }

    // Back / Escape for Android TV remote Back button
    if (e.key === 'Escape' || e.key === 'GoBack' || (!editing && e.key === 'Backspace')) {
      if (callbacks.onBack && callbacks.onBack() !== false) {
        e.preventDefault();
      }
      return;
    }

    // D-pad spatial navigation
    const dirMap: Record<string, RemoteDirection> = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowLeft: 'left',
      ArrowRight: 'right',
    };
    const direction = dirMap[e.key];
    if (!direction) return;

    // Allow text caret left/right inside input fields
    if (editing && (direction === 'left' || direction === 'right')) {
      return;
    }

    const focusables = getVisibleFocusables();
    if (focusables.length === 0) return;

    if (!active || !focusables.includes(active)) {
      const preferred =
        focusables.find((el) => el.getAttribute('data-tv-card') === 'true') || focusables[0];
      e.preventDefault();
      markTvFocus(preferred);
      return;
    }

    const originRect = active.getBoundingClientRect();
    const candidates: SpatialCandidate[] = [];
    const byId = new Map<string, HTMLElement>();
    focusables.forEach((el, idx) => {
      if (el === active) return;
      const id = String(idx);
      byId.set(id, el);
      const r = el.getBoundingClientRect();
      candidates.push({
        id,
        rect: {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        },
      });
    });

    const nextId = findNextFocusableInDirection(
      {
        left: originRect.left,
        top: originRect.top,
        right: originRect.right,
        bottom: originRect.bottom,
        width: originRect.width,
        height: originRect.height,
      },
      candidates,
      direction
    );

    if (nextId) {
      const nextEl = byId.get(nextId);
      if (nextEl) {
        e.preventDefault();
        markTvFocus(nextEl);
      }
    }
  };

  window.addEventListener('keydown', handleKeyDown);
  return () => {
    window.removeEventListener('keydown', handleKeyDown);
    document.querySelectorAll('[data-tv-focused="true"]').forEach((prev) => {
      prev.removeAttribute('data-tv-focused');
    });
  };
}
