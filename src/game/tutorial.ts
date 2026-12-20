export type TutorialStep = 'left' | 'right' | 'jump' | 'slide' | 'hoverboard' | 'done';

export const TUTORIAL_STEP_ORDER: readonly Exclude<TutorialStep, 'done'>[] = [
  'left',
  'right',
  'jump',
  'slide',
  'hoverboard',
];

export type TutorialInputEvent = 'left' | 'right' | 'jump' | 'slide' | 'hoverboard';

export interface TutorialPrompt {
  step: Exclude<TutorialStep, 'done'>;
  stepNumber: number;
  totalSteps: number;
  title: string;
  subtitle: string;
  arrow: 'left' | 'right' | 'up' | 'down' | 'shield';
}

export function getTutorialPrompt(step: TutorialStep): TutorialPrompt | null {
  switch (step) {
    case 'left':
      return {
        step: 'left',
        stepNumber: 1,
        totalSteps: TUTORIAL_STEP_ORDER.length,
        title: 'SWIPE LEFT',
        subtitle: 'Press ← or A to dodge left',
        arrow: 'left',
      };
    case 'right':
      return {
        step: 'right',
        stepNumber: 2,
        totalSteps: TUTORIAL_STEP_ORDER.length,
        title: 'SWIPE RIGHT',
        subtitle: 'Press → or D to dodge right',
        arrow: 'right',
      };
    case 'jump':
      return {
        step: 'jump',
        stepNumber: 3,
        totalSteps: TUTORIAL_STEP_ORDER.length,
        title: 'SWIPE UP TO JUMP',
        subtitle: 'Press ↑, W, or Space over the barricade',
        arrow: 'up',
      };
    case 'slide':
      return {
        step: 'slide',
        stepNumber: 4,
        totalSteps: TUTORIAL_STEP_ORDER.length,
        title: 'SWIPE DOWN TO SLIDE',
        subtitle: 'Press ↓ or S under the VIP arch',
        arrow: 'down',
      };
    case 'hoverboard':
      return {
        step: 'hoverboard',
        stepNumber: 5,
        totalSteps: TUTORIAL_STEP_ORDER.length,
        title: 'DOUBLE-TAP FOR SHIELD',
        subtitle: 'Double-tap or press H / E for 24K Hoverboard',
        arrow: 'shield',
      };
    default:
      return null;
  }
}

export function advanceTutorialStep(current: TutorialStep, event: TutorialInputEvent): TutorialStep {
  if (current === 'done' || current !== event) return current;
  const idx = TUTORIAL_STEP_ORDER.indexOf(current);
  if (idx < 0 || idx >= TUTORIAL_STEP_ORDER.length - 1) return 'done';
  return TUTORIAL_STEP_ORDER[idx + 1];
}
