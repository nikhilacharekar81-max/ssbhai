import { GameTuning } from '../game/tuning';

export type MotorAction = 'left' | 'right' | 'jump' | 'slide';

interface BufferedAction {
  action: MotorAction;
  expiresAt: number;
}

/**
 * Event-driven gesture & keyboard recognizer with a 0.45s input buffer.
 * Zero polling delays: discrete swipes fire immediately and queue cleanly if mid-transition.
 */
export class InputManager {
  private target: HTMLElement;
  private tuning: GameTuning;
  private onAction: (action: MotorAction) => void;
  private onAnyStartTap: () => void;
  private onHoverboardTrigger?: () => void;

  private activePointerId: number | null = null;
  private startX = 0;
  private startY = 0;
  private startTime = 0;
  private lastTapTime = 0;
  private triggeredThisGesture = false;

  private buffer: BufferedAction | null = null;
  private enabled = true;

  private handleKeyDownBound: (e: KeyboardEvent) => void;
  private handlePointerDownBound: (e: PointerEvent) => void;
  private handlePointerMoveBound: (e: PointerEvent) => void;
  private handlePointerUpBound: (e: PointerEvent) => void;
  private handlePointerCancelBound: (e: PointerEvent) => void;
  private handleTouchMoveBound: (e: TouchEvent) => void;

  constructor(
    target: HTMLElement,
    tuning: GameTuning,
    onAction: (action: MotorAction) => void,
    onAnyStartTap: () => void,
    onHoverboardTrigger?: () => void,
  ) {
    this.target = target;
    this.tuning = tuning;
    this.onAction = onAction;
    this.onAnyStartTap = onAnyStartTap;
    this.onHoverboardTrigger = onHoverboardTrigger;

    this.handleKeyDownBound = this.handleKeyDown.bind(this);
    this.handlePointerDownBound = this.handlePointerDown.bind(this);
    this.handlePointerMoveBound = this.handlePointerMove.bind(this);
    this.handlePointerUpBound = this.handlePointerUp.bind(this);
    this.handlePointerCancelBound = this.handlePointerCancel.bind(this);
    this.handleTouchMoveBound = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
    };

    window.addEventListener('keydown', this.handleKeyDownBound);
    this.target.addEventListener('pointerdown', this.handlePointerDownBound);
    window.addEventListener('pointermove', this.handlePointerMoveBound);
    window.addEventListener('pointerup', this.handlePointerUpBound);
    window.addEventListener('pointercancel', this.handlePointerCancelBound);
    this.target.addEventListener('touchmove', this.handleTouchMoveBound, { passive: false });
  }

  setEnabled(val: boolean): void {
    this.enabled = val;
    if (!val) this.buffer = null;
  }

  queueAction(action: MotorAction, nowSec: number): void {
    if (!this.enabled) return;
    this.buffer = {
      action,
      expiresAt: nowSec + this.tuning.inputBufferWindow,
    };
  }

  consumeBuffer(nowSec: number, canExecute: (action: MotorAction) => boolean): MotorAction | null {
    if (!this.buffer) return null;
    if (nowSec > this.buffer.expiresAt) {
      this.buffer = null;
      return null;
    }
    if (canExecute(this.buffer.action)) {
      const act = this.buffer.action;
      this.buffer = null;
      return act;
    }
    return null;
  }

  clearBuffer(): void {
    this.buffer = null;
  }

  private dispatch(action: MotorAction): void {
    if (!this.enabled) return;
    this.onAction(action);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (!this.enabled) return;

    switch (e.code) {
      case 'ArrowLeft':
      case 'KeyA':
        e.preventDefault();
        if (!e.repeat) this.dispatch('left');
        break;
      case 'ArrowRight':
      case 'KeyD':
        e.preventDefault();
        if (!e.repeat) this.dispatch('right');
        break;
      case 'ArrowUp':
      case 'KeyW':
      case 'Space':
        e.preventDefault();
        if (!e.repeat) this.dispatch('jump');
        break;
      case 'ArrowDown':
      case 'KeyS':
        e.preventDefault();
        if (!e.repeat) this.dispatch('slide');
        break;
      case 'KeyH':
      case 'KeyE':
        e.preventDefault();
        if (!e.repeat) this.onHoverboardTrigger?.();
        break;
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    if ((e.target as HTMLElement | null)?.closest('[data-ui-interactive="true"]')) return;
    if (this.activePointerId !== null) return;
    this.activePointerId = e.pointerId;
    this.startX = e.clientX;
    this.startY = e.clientY;
    this.startTime = performance.now();
    this.triggeredThisGesture = false;
  }

  private handlePointerMove(e: PointerEvent): void {
    if (this.activePointerId !== e.pointerId || this.triggeredThisGesture) return;

    const dx = e.clientX - this.startX;
    const dy = e.clientY - this.startY;
    const dist = Math.hypot(dx, dy);
    const dt = Math.max(0.008, (performance.now() - this.startTime) / 1000);
    const velocity = dist / dt;

    // 37px & 123px/s swipe gesture detection thresholds
    if (dist >= this.tuning.swipeDistanceThresholdPx && velocity >= this.tuning.swipeVelocityThresholdPx) {
      this.triggeredThisGesture = true;
      if (Math.abs(dx) > Math.abs(dy)) {
        this.dispatch(dx > 0 ? 'right' : 'left');
      } else {
        this.dispatch(dy < 0 ? 'jump' : 'slide');
      }
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    if (this.activePointerId !== e.pointerId) return;
    if (!this.triggeredThisGesture) {
      const dx = e.clientX - this.startX;
      const dy = e.clientY - this.startY;
      const dist = Math.hypot(dx, dy);
      const dt = Math.max(0.016, (performance.now() - this.startTime) / 1000);
      const velocity = dist / dt;
      if (dist >= this.tuning.swipeDistanceThresholdPx * 0.85 && velocity >= this.tuning.swipeVelocityThresholdPx * 0.65) {
        if (Math.abs(dx) > Math.abs(dy)) {
          this.dispatch(dx > 0 ? 'right' : 'left');
        } else {
          this.dispatch(dy < 0 ? 'jump' : 'slide');
        }
      } else {
        const now = performance.now();
        if (now - this.lastTapTime < 300) {
          this.lastTapTime = 0;
          this.onHoverboardTrigger?.();
        } else {
          this.lastTapTime = now;
          this.onAnyStartTap();
        }
      }
    }
    this.activePointerId = null;
  }

  private handlePointerCancel(e: PointerEvent): void {
    if (this.activePointerId !== e.pointerId) return;
    this.activePointerId = null;
    this.triggeredThisGesture = false;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDownBound);
    this.target.removeEventListener('pointerdown', this.handlePointerDownBound);
    window.removeEventListener('pointermove', this.handlePointerMoveBound);
    window.removeEventListener('pointerup', this.handlePointerUpBound);
    window.removeEventListener('pointercancel', this.handlePointerCancelBound);
    this.target.removeEventListener('touchmove', this.handleTouchMoveBound);
  }
}
