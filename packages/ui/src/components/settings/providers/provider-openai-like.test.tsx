import { describe, expect, it } from "vitest";
import { pluginSettingsStore, type TTSPluginSettings } from "open-tts";
import { loadOpenAICompatProfile, profileUpdate } from "./provider-openai-like";

const work = {
  id: "work",
  name: "Work",
  apiKey: "",
  secretName: "work-key",
  apiBase: "https://work.example",
  ttsModel: "tts",
  ttsVoice: "voice",
  responseFormat: "mp3" as const,
  generationSpeed: 1,
};
const local = {
  ...work,
  id: "local",
  secretName: undefined,
  apiBase: "http://localhost:8880",
};

async function setup(
  data: Partial<TTSPluginSettings>,
  keychain = true,
  setSecret?: () => never,
  secrets = new Map([["work-key", "sk-work"]]),
) {
  const saves: TTSPluginSettings[] = [];
  const store = await pluginSettingsStore(
    () => Promise.resolve({ version: 2, ...data }),
    (saved) => {
      saves.push(JSON.parse(JSON.stringify(saved)));
      return Promise.resolve();
    },
    keychain
      ? {
          secrets: {
            getSecret: (id) => secrets.get(id) ?? null,
            setSecret:
              setSecret ?? ((id, value) => void secrets.set(id, value)),
            listSecrets: () => [...secrets.keys()],
          },
        }
      : undefined,
  );
  return { store, saves, secrets };
}

describe("OpenAI-compatible profile keys", () => {
  it("never saves one profile's key next to another profile's server", async () => {
    const { store, saves } = await setup({
      openaicompat_profiles: [work, local],
    });

    await loadOpenAICompatProfile(store, local);
    await loadOpenAICompatProfile(store, work);
    expect(store.settings.openaicompat_apiKey).toBe("sk-work");
    await loadOpenAICompatProfile(store, local);
    store.refreshSecrets();
    expect(store.settings.openaicompat_apiKey).toBe("");

    expect(
      saves.map((s) => [
        s.openaicompat_apiBase,
        s.secretNames.openaicompat_apiKey,
      ]),
    ).toEqual([
      [local.apiBase, undefined],
      [work.apiBase, "work-key"],
      [local.apiBase, undefined],
    ]);
  });

  it.each([true, false])(
    "drops another profile's key left over from an earlier build (keychain: %s)",
    async (keychain) => {
      const { store, saves } = await setup(
        {
          openaicompat_profiles: [work, local],
          openaicompat_activeProfileId: "local",
          openaicompat_apiBase: local.apiBase,
          secretNames: { openaicompat_apiKey: "work-key" },
        },
        keychain,
      );

      expect(store.settings.openaicompat_apiKey).toBe("");
      expect(saves.at(-1)?.secretNames).toEqual({});
    },
  );

  it("keeps a profile's own key when it's the one loaded", async () => {
    const { store } = await setup({
      openaicompat_profiles: [work, local],
      openaicompat_activeProfileId: "work",
      openaicompat_apiBase: work.apiBase,
      secretNames: { openaicompat_apiKey: "work-key" },
    });

    expect(store.settings.openaicompat_apiKey).toBe("sk-work");
  });

  it("moves plaintext profile keys into the keychain", async () => {
    const { store, saves, secrets } = await setup({
      openaicompat_profiles: [{ ...local, apiKey: "sk-plain" }],
    });

    await loadOpenAICompatProfile(
      store,
      store.settings.openaicompat_profiles[0],
    );

    expect(store.settings.openaicompat_apiKey).toBe("sk-plain");
    expect([...secrets.values()]).toContain("sk-plain");
    expect(JSON.stringify(saves)).not.toContain("sk-plain");
  });

  it("doesn't store a key under a name another profile is waiting for", async () => {
    const synced = { ...work, secretName: "aloud-openaicompat-api-key" };
    const { store } = await setup(
      { openaicompat_profiles: [synced, { ...local, apiKey: "sk-private" }] },
      true,
      undefined,
      new Map(),
    );

    await loadOpenAICompatProfile(store, synced);

    expect(store.settings.openaicompat_apiKey).toBe("");
    expect(store.missingSecrets).toHaveLength(1);
  });

  it("doesn't restore the active profile's key once its server was edited", async () => {
    const other = { ...local, secretName: "other-key" };
    const { store } = await setup({
      openaicompat_profiles: [work, other],
      openaicompat_activeProfileId: "local",
      openaicompat_apiBase: "http://localhost:1234",
      secretNames: { openaicompat_apiKey: "work-key" },
    });

    expect(store.settings.secretNames).toEqual({});
    expect(store.settings.openaicompat_apiKey).toBe("");
  });

  it("saves a key typed while the keychain is unavailable in place of the old secret", async () => {
    const { store } = await setup({ openaicompat_profiles: [work] }, false);
    await loadOpenAICompatProfile(store, work);
    await store.updateModelSpecificSettings("openaicompat", {
      openaicompat_apiKey: "sk-new",
      openaicompat_apiBase: "https://new.example",
    });

    const update = profileUpdate(store, "work", "Work");

    expect(update.profile).toMatchObject({
      apiKey: "sk-new",
      secretName: undefined,
    });
    expect(update.secretNames).toEqual({});
  });

  it("doesn't save on load when the keychain refuses a profile's key", async () => {
    const { store, saves } = await setup(
      {
        openaicompat_profiles: [{ ...local, apiKey: "sk-plain" }],
        openaicompat_apiKey: "sk-top",
        secretNames: { openaicompat_apiKey: "gone" },
      },
      true,
      () => {
        throw new Error("locked");
      },
    );

    expect(store.settings.openaicompat_profiles[0].apiKey).toBe("sk-plain");
    expect(saves).toEqual([]);
  });

  it("loads settings whose profiles are null", async () => {
    const { store } = await setup({
      openaicompat_profiles: null as unknown as [],
    });

    expect(store.settings.openaicompat_profiles).toEqual([]);
  });

  it("doesn't give a new profile the old secret while the keychain is unavailable", async () => {
    const { store } = await setup({ openaicompat_profiles: [work] }, false);
    await loadOpenAICompatProfile(store, work);

    expect(profileUpdate(store, "new", "New").profile.secretName).toBe(
      undefined,
    );
  });

  it("keeps a typed key out of another profile's missing secret", async () => {
    const { store, secrets } = await setup(
      {
        openaicompat_profiles: [work],
        openaicompat_apiBase: "https://typed.example",
        openaicompat_apiKey: "sk-typed",
        secretNames: { openaicompat_apiKey: "work-key" },
      },
      true,
      undefined,
      new Map(),
    );

    expect(store.settings.openaicompat_apiKey).toBe("sk-typed");
    expect(secrets.get("work-key")).toBeUndefined();
  });

  it("moves a profile's key under a name other devices don't already use", async () => {
    const { store } = await setup(
      { openaicompat_profiles: [{ ...local, apiKey: "sk-plain" }] },
      true,
      undefined,
      new Map(),
    );

    const name = store.settings.openaicompat_profiles[0].secretName;
    expect(name).toMatch(/^aloud-openaicompat-api-key-[a-z0-9]+$/);
  });
});
