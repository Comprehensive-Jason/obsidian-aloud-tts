import { defaultSecretName, type SecretStore } from "./secretSettings";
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

/** Stores a profile's key, returning its secret's name, or undefined on failure */
function storeProfileKey(
  apiKey: string,
  secrets: SecretStore,
): string | undefined {
  try {
    const existing = secrets
      .listSecrets()
      .find((name) => secrets.getSecret(name) === apiKey);
    if (existing) {
      return existing;
    }
    // Settings sync but secrets don't, so the name must not match one that
    // holds a different key on another device
    const suffix = Math.random().toString(36).slice(2, 10);
    const name = `${defaultSecretName("openaicompat_apiKey")}-${suffix}`;
    secrets.setSecret(name, apiKey);
    return name;
  } catch (ex) {
    console.warn("Failed to move a profile's key to the secret store", ex);
    return undefined;
  }
}

/** Moves keys saved in plaintext inside profiles into the secret store. */
function migrateProfileKeys(
  settings: TTSPluginSettings,
  secrets: SecretStore,
): TTSPluginSettings {
  let changed = false;
  const openaicompat_profiles = settings.openaicompat_profiles.map(
    (profile) => {
      if (!profile.apiKey || profile.secretName) {
        return profile;
      }
      const secretName = storeProfileKey(profile.apiKey, secrets);
      if (!secretName) {
        return profile;
      }
      changed = true;
      return { ...profile, apiKey: "", secretName };
    },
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
  if (!name || active?.secretName === name) {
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
  // A saved plaintext key was typed for the current server. Otherwise the active
  // profile's own key is right, as long as its server is unedited.
  let openaicompat_apiKey = settings.openaicompat_apiKey;
  if (
    !openaicompat_apiKey &&
    active?.apiBase === settings.openaicompat_apiBase
  ) {
    openaicompat_apiKey = active.apiKey;
    if (active.secretName) {
      secretNames.openaicompat_apiKey = active.secretName;
    }
  }
  return { ...settings, secretNames, openaicompat_apiKey };
}

/** Repairs saved profiles' credentials. Returns `settings` itself if they're fine. */
export function reconcileProfileKeys(
  settings: TTSPluginSettings,
  secrets?: SecretStore,
): TTSPluginSettings {
  return dropOtherProfilesSecret(
    secrets ? migrateProfileKeys(settings, secrets) : settings,
  );
}
