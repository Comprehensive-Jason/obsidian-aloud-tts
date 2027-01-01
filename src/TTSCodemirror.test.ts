import { describe, it, expect, vi } from "vitest";
import { EditorState, Extension, type StateField } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { editorEditorField, editorInfoField } from "obsidian";
import { createTTSHighlightExtension } from "open-tts/ui";
import { TTSCodeMirror } from "./TTSCodemirror";
import {
  createTestAudioStore,
  createTestSettingsStore,
  FakeAudioSink,
  createMockObsidianBridge,
} from "./test-utils";

// Mock React and DOM utilities
vi.mock("react-dom/client", () => ({
  createRoot: vi.fn(() => ({
    render: vi.fn(),
    unmount: vi.fn(),
  })),
}));

// Obsidian attaches these state fields to every editor it creates
vi.mock("obsidian", async (importOriginal) => {
  const cm = await import("@codemirror/state");
  const passthrough = <T>(): StateField<T | undefined> =>
    cm.StateField.define<T | undefined>({
      create: () => undefined,
      update: (value) => value,
    });
  return {
    ...(await importOriginal<object>()),
    editorEditorField: passthrough(),
    editorInfoField: passthrough(),
  };
});

vi.mock("open-tts/ui", () => ({
  PlayerView: () => null,
  createDOM: vi.fn(() => document.createElement("div")),
  destroyDOM: vi.fn(),
  createLoadingSpinnerExtension: vi.fn(() => []),
  createTTSHighlightExtension: vi.fn(() => []),
  createWordHighlightExtension: vi.fn(() => []),
  createWidgetHighlightExtension: vi.fn(() => []),
  ObsidianLoadingWidgetFactory: vi.fn(),
}));

describe("TTSCodemirror", () => {
  it("should create extension without crashing", async () => {
    const mockAudioStore = createTestAudioStore();
    const mockSettings = await createTestSettingsStore();
    const mockSink = new FakeAudioSink();
    const mockBridge = createMockObsidianBridge();

    const extension = TTSCodeMirror(
      mockAudioStore,
      mockSettings,
      mockSink,
      mockBridge as any,
    );

    expect(extension).toBeDefined();
    expect(Array.isArray(extension)).toBe(true);
  });

  it("should work with EditorView", async () => {
    const mockAudioStore = createTestAudioStore();
    const mockSettings = await createTestSettingsStore();
    const mockSink = new FakeAudioSink();
    const mockBridge = createMockObsidianBridge();

    const extension = TTSCodeMirror(
      mockAudioStore,
      mockSettings,
      mockSink,
      mockBridge as any,
    );

    // Create a minimal editor state with the extension
    const state = EditorState.create({
      doc: "Hello world",
      extensions: extension,
    });

    // Just verify the state was created successfully
    expect(state).toBeDefined();
    expect(state.doc.toString()).toBe("Hello world");
  });

  describe("player panel", () => {
    async function createExtension(): Promise<Extension> {
      return TTSCodeMirror(
        createTestAudioStore(),
        await createTestSettingsStore(),
        new FakeAudioSink(),
        createMockObsidianBridge() as any,
      );
    }

    /** Mounts an editor the way Obsidian does: editorEditorField holds the
     * view itself, and editorInfoField holds the note whose editor is `owner`
     * (the view itself for a note editor, the outer view for a table cell). */
    function mountEditor(extension: Extension, owner?: EditorView): EditorView {
      const view = new EditorView({ parent: document.body });
      view.setState(
        EditorState.create({
          doc: "cell text",
          extensions: [
            extension,
            editorEditorField.init(() => view),
            editorInfoField.init(
              () => ({ editor: { cm: owner ?? view } }) as never,
            ),
          ],
        }),
      );
      return view;
    }

    it("is added to a note's editor", async () => {
      const note = mountEditor(await createExtension());

      expect(note.dom.querySelector(".tts-toolbar")).not.toBeNull();
    });

    it("is not added to a table cell's nested editor", async () => {
      const extension = await createExtension();
      const note = mountEditor(extension);
      const cell = mountEditor(extension, note);

      expect(cell.dom.querySelector(".cm-panels")).toBeNull();
    });
  });

  describe("autoscroll", () => {
    /** The text scrolled to when the chunk is read */
    async function scrolledText(
      doc: string,
      chunk: string,
      calloutTypeHandling: "read" | "skip" = "skip",
    ): Promise<string | null> {
      const settings = await createTestSettingsStore();
      await settings.updateSettings({ calloutTypeHandling });
      const scrollIntoView = vi.fn();
      const offsetToPos = (offset: number) => ({ line: 0, ch: offset });
      const bridge = {
        ...createMockObsidianBridge(),
        activeObsidianEditor: {
          offsetToPos,
          getRange: (from: { ch: number }, to: { ch: number }) =>
            doc.slice(from.ch, to.ch),
          scrollIntoView,
        },
      };
      TTSCodeMirror(
        createTestAudioStore(),
        settings,
        new FakeAudioSink(),
        bridge as any,
      );
      const onAutoscroll = vi.mocked(createTTSHighlightExtension).mock
        .lastCall![4]!;
      const from = doc.indexOf(chunk);
      onAutoscroll({ from, to: from + chunk.length });
      if (!scrollIntoView.mock.lastCall) {
        return null;
      }
      const [range, center] = scrollIntoView.mock.lastCall;
      expect(center).toBe(true);
      return doc.slice(range.from.ch, range.to.ch);
    }

    it("stops before a callout that follows the sentence", async () => {
      const doc = "One. Two.\n\n> [!note] Title\n> Text.";

      expect(await scrolledText(doc, "Two.\n\n")).toBe("Two.");
    });

    it("stops at a heading read together with the callout under it", async () => {
      const doc = "## Short\n\n> [!note] Title\n> Text.";

      expect(await scrolledText(doc, "## Short\n\n> [!note] Title\n")).toBe(
        "## Short",
      );
    });

    it("skips blank lines before the sentence", async () => {
      expect(await scrolledText("One.\n\nTwo.", "\n\nTwo.")).toBe("Two.");
    });

    it("skips an image above the sentence", async () => {
      const doc = "![[a.png]]\n\nBelow the image.  \nMore.";

      expect(await scrolledText(doc, doc)).toBe("Below the image.");
    });

    it("goes to an untitled callout when its type is read", async () => {
      const doc = "> [!success]-\n> Body.";

      expect(await scrolledText(doc, doc, "read")).toBe("> [!success]-");
    });

    it("stays put when nothing is left to read", async () => {
      const doc = "One. \n\n> [!note] Title";

      expect(await scrolledText(doc, " \n\n")).toBeNull();
    });
  });

  it("marks toolbar clicks as handled so hover popovers stay open", async () => {
    const extension = TTSCodeMirror(
      createTestAudioStore(),
      await createTestSettingsStore(),
      new FakeAudioSink(),
      createMockObsidianBridge() as any,
    );
    const view = new EditorView({
      state: EditorState.create({ doc: "Hello world", extensions: extension }),
      parent: document.body,
    });
    const button = document.createElement("button");
    view.dom.querySelector(".tts-toolbar")!.appendChild(button);

    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    button.dispatchEvent(click);

    expect(click.defaultPrevented).toBe(true);
    view.destroy();
  });
});
