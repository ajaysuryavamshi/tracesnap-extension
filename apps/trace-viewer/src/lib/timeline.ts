import type { ActionEvent, ConsoleEvent } from '@tracesnap/trace-schema';
import { isErrorConsoleLevel } from './format';
import type { LoadedScreenshot, ScreenshotMatch, TimelineStep } from './types';

export function buildTimelineSteps(
  actions: ActionEvent[],
  consoleEvents: ConsoleEvent[],
): TimelineStep[] {
  const steps: TimelineStep[] = [];

  for (const event of actions) {
    steps.push({
      id: `step-${event.id}`,
      kind: 'action',
      relativeMs: event.relativeMs,
      timestamp: event.timestamp,
      event,
    });
  }

  for (const event of consoleEvents) {
    if (isErrorConsoleLevel(event.level)) {
      steps.push({
        id: `step-${event.id}`,
        kind: 'error',
        relativeMs: event.relativeMs,
        timestamp: event.timestamp,
        event,
      });
    }
  }

  steps.sort((a, b) => {
    if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
    return a.relativeMs - b.relativeMs;
  });

  return steps;
}

export function findScreenshotForStep(
  step: TimelineStep | null,
  screenshots: LoadedScreenshot[],
): ScreenshotMatch | null {
  if (screenshots.length === 0) return null;
  if (!step) {
    return { screenshot: screenshots[0]!, exact: false };
  }

  const beforeScreenshot =
    step.kind === 'action' && step.event.beforeScreenshotId
      ? screenshots.find((s) => s.meta.id === step.event.beforeScreenshotId)
      : undefined;

  // 1. Exact match via explicit screenshotId on the event
  const explicitId = step.event.screenshotId;
  if (explicitId) {
    const byId = screenshots.find((s) => s.meta.id === explicitId);
    if (byId) return { screenshot: byId, beforeScreenshot, exact: true };
  }

  // 2. Exact match via eventId recorded on the screenshot metadata (prefer non-before frame)
  const byEvent = screenshots.find(
    (s) => s.meta.eventId === step.event.id && s.meta.trigger !== 'click_before',
  );
  if (byEvent) return { screenshot: byEvent, beforeScreenshot, exact: true };

  // 3. Nearest preceding screenshot by timestamp (within a small forward tolerance of 250ms)
  let best: LoadedScreenshot | null = null;
  for (const shot of screenshots) {
    if (shot.meta.timestamp <= step.timestamp + 250) {
      best = shot;
    } else {
      break;
    }
  }

  if (best) {
    return { screenshot: best, beforeScreenshot, exact: false };
  }

  return { screenshot: screenshots[0]!, beforeScreenshot, exact: false };
}

export function findScreenshotForTimestamp(
  timestamp: number,
  screenshots: LoadedScreenshot[],
): LoadedScreenshot | null {
  if (screenshots.length === 0) return null;
  let best: LoadedScreenshot | null = null;
  for (const shot of screenshots) {
    if (shot.meta.timestamp <= timestamp + 400) {
      best = shot;
    } else {
      break;
    }
  }
  return best ?? screenshots[0]!;
}
