import { describe, expect, it } from "vitest";
import { pluginSettingsStore, type TTSPluginSettings } from "open-tts";
import { loadOpenAICompatProfile } from "./provider-openai-like";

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

async function setup(data: Partial<TTSPluginSettings>, keychain = true) {
  const secrets = new Map([["work-key", "sk-work"]]);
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
            setSecret: (id, value) => void secrets.set(id, value),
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
});
