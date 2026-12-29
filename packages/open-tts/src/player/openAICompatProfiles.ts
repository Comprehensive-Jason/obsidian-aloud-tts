import { migrateToSecrets, type SecretStore } from "./secretSettings";
import type { TTSPluginSettings } from "./TTSPluginSettings";

/** Moves keys saved in plaintext inside profiles into the secret store. */
function migrateProfileKeys(
  settings: TTSPluginSettings,
  secrets: SecretStore,
): TTSPluginSettings {
  const openaicompat_profiles = settings.openaicompat_profiles.map(
    (profile) => {
      if (!profile.apiKey || profile.secretName) {
        return profile;
      }
      const secretName = migrateToSecrets(
        { ...settings, openaicompat_apiKey: profile.apiKey, secretNames: {} },
        secrets,
        ["openaicompat_apiKey"],
      ).settings.secretNames.openaicompat_apiKey;
      // without a name the keychain write failed, so the plaintext key stays
      return secretName ? { ...profile, apiKey: "", secretName } : profile;
    },
  );
  return { ...settings, openaicompat_profiles };
}

/**
 * Earlier builds could load a profile but keep naming the previous profile's
 * secret, which would send that key to the loaded profile's server.
 */
function dropOtherProfilesSecret(
  settings: TTSPluginSettings,
): TTSPluginSettings {
  const name = settings.secretNames.openaicompat_apiKey;
  const active = settings.openaicompat_profiles.find(
    (profile) => profile.id === settings.openaicompat_activeProfileId,
  );
  if (!name || !active || active.secretName === name) {
    return settings;
  }
  const owners = settings.openaicompat_profiles.filter(
    (profile) => profile.secretName === name,
  );
  if (
    !owners.length ||
    owners.some((owner) => owner.apiBase === settings.openaicompat_apiBase)
  ) {
    return settings;
  }
  const secretNames = { ...settings.secretNames };
  if (active.secretName) {
    secretNames.openaicompat_apiKey = active.secretName;
  } else {
    delete secretNames.openaicompat_apiKey;
  }
  return { ...settings, secretNames, openaicompat_apiKey: active.apiKey };
}

/** Repairs saved profiles' credentials. Returns `settings` itself if they're fine. */
export function reconcileProfileKeys(
  settings: TTSPluginSettings,
  secrets?: SecretStore,
): TTSPluginSettings {
  const hasPlaintext = settings.openaicompat_profiles.some(
    (profile) => profile.apiKey && !profile.secretName,
  );
  return dropOtherProfilesSecret(
    secrets && hasPlaintext ? migrateProfileKeys(settings, secrets) : settings,
  );
}
