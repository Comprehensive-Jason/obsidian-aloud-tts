import { MarkdownView } from "obsidian";
import { AudioTextChunk } from "open-tts";
import {
  isSpeakable,
  startingTextOffset,
  startLimit,
  visibleTextOffset,
  visibleTop,
} from "./visibleText";

/**
 * Reading View's rendered sections. Obsidian doesn't publish this structure,
 * so only the fields used here are typed, and every one is treated as optional.
 */
interface PreviewSection {
  el?: HTMLElement;
  rendered?: boolean;
  start?: { line: number; offset: number };
  end?: { line: number; offset: number };
}

interface PreviewInternals {
  containerEl: HTMLElement;
  renderer?: { sections?: PreviewSection[]; sizerEl?: HTMLElement };
  applyScroll?: (line: number) => void;
  getScroll?: () => number;
}

type Section = Required<PreviewSection>;

function preview(view: MarkdownView): PreviewInternals {
  return view.previewMode;
}

/** Sections that come from the note's text (not the title or properties UI) */
function noteSections(view: MarkdownView): Section[] {
  return (preview(view).renderer?.sections ?? []).filter(
    (section): section is Section =>
      !!section.el &&
      !!section.start &&
      !!section.end &&
      !section.el.classList.contains("mod-ui") &&
      !section.el.classList.contains("mod-frontmatter"),
  );
}

export function isReadingView(view: MarkdownView | null): boolean {
  return !!view && view.getMode() === "preview";
}

/**
 * The rendered element showing a chunk in Reading View: its section, or the
 * embed inside that section for embedded text. Returns null until its
 * section has rendered, which `mayScroll` lets this scroll to.
 */
export function findReadingRoot(
  view: MarkdownView,
  chunk: AudioTextChunk,
  source: string,
  mayScroll: boolean,
): Element | null {
  if (!isReadingView(view)) {
    return null;
  }
  const overlapping = noteSections(view).filter(
    (section) =>
      section.end.offset > chunk.start && section.start.offset < chunk.end,
  );
  const first = overlapping[0];
  if (!first) {
    return null;
  }
  if (!first.rendered || !first.el.isConnected) {
    if (mayScroll) {
      preview(view).applyScroll?.(first.start.line);
    }
    return null;
  }
  if (chunk.embedded) {
    const embeds = Array.from(
      first.el.querySelectorAll(".internal-embed"),
    ).filter((embed) => !embed.parentElement?.closest(".internal-embed"));
    const index = (
      source.slice(first.start.offset, chunk.start).match(/!\[\[/g) ?? []
    ).length;
    const embed = embeds[index];
    return embed
      ? (embed.querySelector(".markdown-embed-content") ?? embed)
      : first.el;
  }
  return overlapping.length === 1
    ? first.el
    : (preview(view).renderer?.sizerEl ?? first.el);
}

/**
 * Source offset of the first paragraph that begins near the top of the screen,
 * or else of the first text that's at least partly on screen
 */
export function firstVisibleOffset(view: MarkdownView): number {
  const { containerEl } = preview(view);
  // the container also holds Aloud's own toolbar, above the note
  const noteEl =
    containerEl.querySelector(".markdown-preview-view") ?? containerEl;
  const top = visibleTop(view.containerEl, noteEl);
  const limit = startLimit(top, noteEl);
  const sections = noteSections(view);
  const onScreen = sections.filter(({ el }) => {
    const rect = el.getBoundingClientRect();
    return el.isConnected && rect.height > 0 && rect.bottom > top + 1;
  });
  for (const { el, start, end } of onScreen) {
    const sectionTop = el.getBoundingClientRect().top;
    if (sectionTop > limit) {
      break;
    }
    const source = view.data.slice(start.offset, end.offset);
    if (!isSpeakable(source)) {
      continue;
    }
    // Reading View doesn't show a comment that opens a section
    if (sectionTop >= top && !/^\s*(?:%%|<!--)/.test(source)) {
      return start.offset;
    }
    const inSection = startingTextOffset(el, top, limit, source);
    if (inSection !== null) {
      return start.offset + inSection;
    }
  }
  for (const { el, start, end } of onScreen) {
    if (el.getBoundingClientRect().top >= top) {
      return start.offset;
    }
    const source = view.data.slice(start.offset, end.offset);
    const inSection = visibleTextOffset(el, top, source);
    if (inSection !== null) {
      return start.offset + inSection;
    }
  }
  // nothing on screen has rendered yet, as right after a long jump
  const line = preview(view).getScroll?.() ?? 0;
  const next = sections.find((section) => section.end.line >= line);
  return (next ?? sections[sections.length - 1])?.start.offset ?? 0;
}

/**
 * The text selected in Reading View, if any, and the source offset of the
 * section it starts in
 */
export function selectedText(
  view: MarkdownView,
): { text: string; from: number } | null {
  const container = preview(view).containerEl;
  const selection = container.ownerDocument.getSelection();
  const text = selection?.toString() ?? "";
  if (!selection?.rangeCount || !text.trim()) {
    return null;
  }
  // not the anchor, which is the end of a selection dragged upward
  const first = selection.getRangeAt(0).startContainer;
  if (!container.contains(first)) {
    return null;
  }
  const section = noteSections(view).find(({ el }) => el.contains(first));
  return { text, from: section?.start.offset ?? 0 };
}
