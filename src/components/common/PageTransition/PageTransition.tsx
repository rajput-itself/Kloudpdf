import React from 'react';
import { flushSync } from 'react-dom';
import './PageTransition.css';

export type NavigationTrigger = 'INITIAL' | 'PUSH' | 'REPLACE' | 'POP' | 'BFCACHE';

export interface PageTransitionProps {
  routeKey: string;
  navigationType: NavigationTrigger;
  children: React.ReactNode;
}

function supportsViewTransitions(): boolean {
  if (typeof document === 'undefined') return false;
  const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => { finished: Promise<void> };
  };
  return !prefersReduced && typeof doc.startViewTransition === 'function';
}

/**
 * Runs a state update inside the browser's View Transition API when supported
 * and reduced-motion is not active, falling back cleanly otherwise.
 */
export function runWithViewTransition(update: () => void, skipTransition = false): void {
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => { finished: Promise<void> };
  };

  if (!skipTransition && supportsViewTransitions() && typeof doc.startViewTransition === 'function') {
    try {
      doc.startViewTransition(() => {
        flushSync(update);
      });
      return;
    } catch {
      // Fallback safely to direct update
    }
  }
  update();
}

export const PageTransition: React.FC<PageTransitionProps> = ({
  routeKey,
  navigationType,
  children,
}) => {
  const shouldAnimateCss = navigationType === 'PUSH' && !supportsViewTransitions();

  return (
    <div
      key={routeKey}
      className={`kp-page-transition ${shouldAnimateCss ? 'kp-page-transition--animate' : ''}`.trim()}
      style={{ viewTransitionName: 'kp-main-stage' } as React.CSSProperties}
    >
      {children}
    </div>
  );
};
