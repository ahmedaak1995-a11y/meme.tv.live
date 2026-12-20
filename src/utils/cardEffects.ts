import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';

// Flat editorial design: 3D tilt and pointer ripple effects intentionally disabled.
export function updateCardTilt(_e: ReactPointerEvent<HTMLElement>) {}
export function resetCardTilt(_e: ReactPointerEvent<HTMLElement>) {}
export function spawnCardClickRipple(_cardEl: HTMLElement | null, _e: ReactMouseEvent<HTMLElement>) {}
