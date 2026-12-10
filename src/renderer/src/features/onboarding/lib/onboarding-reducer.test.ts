import { describe, expect, it } from 'vitest';
import {
  initialOnboarding,
  isKeyValid,
  LAST_STEP,
  onboardingReducer as reduce,
  type OnboardingState,
} from './onboarding-reducer';

const at = (step: number): OnboardingState => ({ ...initialOnboarding, step });

describe('onboardingReducer: steps', () => {
  it('moves forward and back with a direction', () => {
    const next = reduce(initialOnboarding, { type: 'next' });
    expect(next).toMatchObject({ step: 1, direction: 1 });
    expect(reduce(next, { type: 'back' })).toMatchObject({ step: 0, direction: -1 });
  });

  it('stops at both ends', () => {
    expect(reduce(initialOnboarding, { type: 'back' })).toBe(initialOnboarding);
    const last = at(LAST_STEP);
    expect(reduce(last, { type: 'next' })).toBe(last);
  });

  it('jumps to a step, clamped, with the right direction', () => {
    expect(reduce(at(3), { type: 'goto', step: 1 })).toMatchObject({ step: 1, direction: -1 });
    expect(reduce(at(0), { type: 'goto', step: 99 })).toMatchObject({
      step: LAST_STEP,
      direction: 1,
    });
  });
});

describe('onboardingReducer: provider key', () => {
  it('resets the key when switching providers', () => {
    let state = reduce(initialOnboarding, { type: 'selectProvider', provider: 'openai' });
    state = reduce(state, { type: 'setKey', key: 'sk-test-123456' });
    state = reduce(state, { type: 'selectProvider', provider: 'anthropic' });
    expect(state).toMatchObject({ provider: 'anthropic', key: '', keyStatus: 'idle' });
  });

  it('tests a key: testing, then ok or invalid', () => {
    let state = reduce(initialOnboarding, { type: 'selectProvider', provider: 'anthropic' });
    state = reduce(state, { type: 'setKey', key: 'short' });
    state = reduce(state, { type: 'testStart' });
    expect(state.keyStatus).toBe('testing');
    expect(reduce(state, { type: 'testDone' }).keyStatus).toBe('invalid');

    state = reduce(state, { type: 'setKey', key: 'sk-ant-api03-abcdef' });
    expect(state.keyStatus).toBe('idle');
    state = reduce(reduce(state, { type: 'testStart' }), { type: 'testDone' });
    expect(state.keyStatus).toBe('ok');
  });

  it('ignores a late test result after the key changed', () => {
    let state = reduce(initialOnboarding, { type: 'selectProvider', provider: 'xai' });
    state = reduce(state, { type: 'testStart' });
    state = reduce(state, { type: 'setKey', key: 'x' });
    expect(reduce(state, { type: 'testDone' }).keyStatus).toBe('idle');
  });

  it('cannot test without a provider', () => {
    expect(reduce(initialOnboarding, { type: 'testStart' }).keyStatus).toBe('idle');
  });

  it('accepts local providers without a key', () => {
    expect(isKeyValid('ollama', '')).toBe(true);
    expect(isKeyValid('openai', '   ')).toBe(false);
    expect(isKeyValid('openai', 'sk-proj-12345678')).toBe(true);
  });
});

describe('onboardingReducer: templates', () => {
  it('starts with three teammates and toggles', () => {
    expect(initialOnboarding.templates).toHaveLength(3);
    let state = reduce(initialOnboarding, { type: 'toggleTemplate', id: 't-builder' });
    expect(state.templates).toEqual(['t-lead', 't-reviewer']);
    state = reduce(state, { type: 'toggleTemplate', id: 't-docs' });
    expect(state.templates).toEqual(['t-lead', 't-reviewer', 't-docs']);
  });
});
