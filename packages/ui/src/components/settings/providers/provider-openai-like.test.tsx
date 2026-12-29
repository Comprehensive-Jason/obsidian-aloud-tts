import { describe, expect, it } from "vitest";
import { pluginSettingsStore } from "open-tts";
import { loadOpenAICompatProfile } from "./provider-openai-like";

describe("loadOpenAICompatProfile", () => {
  it("doesn't carry one profile's keychain key over to a profile without a key", async () => {
    const secrets = new Map([["work-key", "sk-work"]]);
    const store = await pluginSettingsStore(
      () => Promise.resolve({}),
      () => Promise.resolve(),
      {
        secrets: {
          getSecret: (id) => secrets.get(id) ?? null,
          setSecret: (id, value) => void secrets.set(id, value),
          listSecrets: () => [...secrets.keys()],
        },
      },
    );
    const profile = {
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

    await loadOpenAICompatProfile(store, profile);
    expect(store.settings.openaicompat_apiKey).toBe("sk-work");

    await loadOpenAICompatProfile(store, {
      ...profile,
      id: "local",
      secretName: undefined,
      apiBase: "http://localhost:8880",
    });
    store.refreshSecrets();
    expect(store.settings.openaicompat_apiKey).toBe("");
  });
});
