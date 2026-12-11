import type { OnboardingStatus, User } from '@koda/contracts/entities/profile';
import type { Principal } from '@koda/contracts/principal';
import type { SettingsAll } from '@koda/contracts/rpc/settings';
import { notImplemented, type Implementer, type MaybePromise } from './shared';

/**
 * Package P5 (L26): `settings.*`, `profile.*`, `onboarding.status`, `onboarding.complete`,
 * `app.about`, `app.revealPath`, `app.chooseFolder`. `undefined` until `core/settings` lands. The
 * three members below are also `system.boot`'s `settings`, `profile` and `onboarding` parts.
 */
export interface SettingsFacade {
  /** `settings.all` for `principal` (device keys are per principal, L26 §5.1). */
  all(principal: Principal): MaybePromise<SettingsAll>;
  /** `onboarding.status`. */
  onboardingStatus(): MaybePromise<OnboardingStatus>;
  /** `profile.get`. */
  profile(): MaybePromise<User>;
}

export function settingsRoutes(os: Implementer, settings: SettingsFacade | undefined) {
  void settings; // unused until the stubs below are replaced
  return {
    settings: {
      all: os.settings.all.handler(notImplemented('settings.all')),
      set: os.settings.set.handler(notImplemented('settings.set')),
      reset: os.settings.reset.handler(notImplemented('settings.reset')),
      shortcuts: os.settings.shortcuts.handler(notImplemented('settings.shortcuts')),
      setShortcut: os.settings.setShortcut.handler(notImplemented('settings.setShortcut')),
      importLegacy: os.settings.importLegacy.handler(notImplemented('settings.importLegacy')),
      legacyReview: os.settings.legacyReview.handler(notImplemented('settings.legacyReview')),
      dismissLegacyReview: os.settings.dismissLegacyReview.handler(
        notImplemented('settings.dismissLegacyReview'),
      ),
    },
    profile: {
      get: os.profile.get.handler(notImplemented('profile.get')),
      update: os.profile.update.handler(notImplemented('profile.update')),
      clearAvatar: os.profile.clearAvatar.handler(notImplemented('profile.clearAvatar')),
    },
    onboarding: {
      status: os.onboarding.status.handler(notImplemented('onboarding.status')),
      complete: os.onboarding.complete.handler(notImplemented('onboarding.complete')),
    },
    app: {
      about: os.app.about.handler(notImplemented('app.about')),
      revealPath: os.app.revealPath.handler(notImplemented('app.revealPath')),
      chooseFolder: os.app.chooseFolder.handler(notImplemented('app.chooseFolder')),
    },
  };
}
