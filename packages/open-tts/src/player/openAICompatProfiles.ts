import { migrateToSecrets, type SecretStore } from "./secretSettings";
import type { TTSPluginSettings } from "./TTSPluginSettings";

/**
 * `secrets`, but with every name the settings use counted as taken. A name synced
 * from another device may be missing here, and must not be given another key.
 */
export function withUsedNamesTaken(
  settings: TTSPluginSettings,
  secrets: SecretStore,
): SecretStore {
  const names = [
    ...Object.values(settings.secretNames),
    ...settings.openaicompat_profiles.flatMap((profile) =>
      profile.secretName ? [profile.secretName] : [],
    ),
  ];
  return {
    getSecret: (id) => secrets.getSecret(id),
    setSecret: (id, value) => secrets.setSecret(id, value),
    listSecrets: () => [...new Set([...secrets.listSecrets(), ...names])],
  };
}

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
  const changed = openaicompat_profiles.some(
    (profile, i) => profile !== settings.openaicompat_profiles[i],
  );
  return changed ? { ...settings, openaicompat_profiles } : settings;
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
  delete secretNames.openaicompat_apiKey;
  // the active profile's own key is only right while its server is unedited
  const unedited = active.apiBase === settings.openaicompat_apiBase;
  if (unedited && active.secretName) {
    secretNames.openaicompat_apiKey = active.secretName;
  }
  return {
    ...settings,
    secretNames,
    openaicompat_apiKey: unedited ? active.apiKey : "",
  };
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
