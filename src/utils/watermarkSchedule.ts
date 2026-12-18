import type { WatermarkDisplayMode } from '../types/config';

export interface WatermarkScheduleParams {
  enabled: boolean;
  displayMode: WatermarkDisplayMode;
  initialDelaySec: number;
  visibleSec: number;
  hiddenSec: number;
  repeatCount: number; // 0 = unlimited
}

export interface WatermarkScheduleState {
  visible: boolean;
  nextTransitionMs: number | null;
  phase: 'disabled' | 'always' | 'delay' | 'showing' | 'hidden' | 'done';
  cycleIndex: number;
}

/**
 * Pure deterministic scheduler computing whether the watermark is visible at elapsedMs
 * since playback started (or config changed), plus exact milliseconds until next state flip.
 */
export function evaluateWatermarkSchedule(
  params: WatermarkScheduleParams,
  elapsedMs: number
): WatermarkScheduleState {
  if (!params.enabled) {
    return { visible: false, nextTransitionMs: null, phase: 'disabled', cycleIndex: 0 };
  }

  const mode = params.displayMode || 'always';
  if (mode === 'always') {
    return { visible: true, nextTransitionMs: null, phase: 'always', cycleIndex: 1 };
  }

  const safeElapsed = Math.max(0, elapsedMs);
  const delayMs = Math.max(0, Math.min(300, params.initialDelaySec || 0)) * 1000;
  const visibleMs = Math.max(1, Math.min(300, params.visibleSec || 12)) * 1000;
  const hiddenMs = Math.max(0, Math.min(600, params.hiddenSec ?? 18)) * 1000;
  const maxRepeats = Math.max(0, Math.min(50, Math.round(params.repeatCount || 0)));

  if (safeElapsed < delayMs) {
    return {
      visible: false,
      nextTransitionMs: Math.max(20, delayMs - safeElapsed),
      phase: 'delay',
      cycleIndex: 0,
    };
  }

  const afterDelay = safeElapsed - delayMs;
  if (hiddenMs === 0) {
    if (maxRepeats === 1 && afterDelay >= visibleMs) {
      return { visible: false, nextTransitionMs: null, phase: 'done', cycleIndex: 1 };
    }
    return { visible: true, nextTransitionMs: null, phase: 'showing', cycleIndex: 1 };
  }

  const cycleLength = visibleMs + hiddenMs;
  const completedCycles = Math.floor(afterDelay / cycleLength);
  const posInCycle = afterDelay % cycleLength;

  if (maxRepeats > 0 && completedCycles >= maxRepeats) {
    return { visible: false, nextTransitionMs: null, phase: 'done', cycleIndex: maxRepeats };
  }

  const cycleIndex = completedCycles + 1;
  if (posInCycle < visibleMs) {
    return {
      visible: true,
      nextTransitionMs: Math.max(20, visibleMs - posInCycle),
      phase: 'showing',
      cycleIndex,
    };
  }

  // If this was the final repeat cycle, turn off cleanly instead of looping again
  if (maxRepeats > 0 && cycleIndex >= maxRepeats) {
    return { visible: false, nextTransitionMs: null, phase: 'done', cycleIndex };
  }

  return {
    visible: false,
    nextTransitionMs: Math.max(20, cycleLength - posInCycle),
    phase: 'hidden',
    cycleIndex,
  };
}

export interface OverlayCueScheduleItem {
  id: string;
  text: string;
  startDelaySec: number;
  durationSec: number;
  gapSec: number;
  repeatCount: number;
}

export interface OverlayCueState {
  visible: boolean;
  text: string;
  activeCueId: string | null;
  nextTransitionMs: number | null;
}

/**
 * Evaluates multiple independent timed text cues (returns the first active cue
 * at elapsedMs and exact ms until the earliest state change across all cues).
 */
export function evaluateOverlayCues(
  cues: OverlayCueScheduleItem[],
  elapsedMs: number
): OverlayCueState {
  if (!Array.isArray(cues) || cues.length === 0) {
    return { visible: false, text: '', activeCueId: null, nextTransitionMs: null };
  }

  let earliestNext: number | null = null;
  for (const cue of cues) {
    const res = evaluateWatermarkSchedule(
      {
        enabled: true,
        displayMode: cue.repeatCount > 0 ? 'timed' : 'interval',
        initialDelaySec: cue.startDelaySec,
        visibleSec: cue.durationSec,
        hiddenSec: cue.gapSec,
        repeatCount: cue.repeatCount,
      },
      elapsedMs
    );
    if (res.nextTransitionMs !== null) {
      earliestNext =
        earliestNext === null ? res.nextTransitionMs : Math.min(earliestNext, res.nextTransitionMs);
    }
    if (res.visible) {
      return {
        visible: true,
        text: cue.text,
        activeCueId: cue.id,
        nextTransitionMs: res.nextTransitionMs,
      };
    }
  }

  return { visible: false, text: '', activeCueId: null, nextTransitionMs: earliestNext };
}

