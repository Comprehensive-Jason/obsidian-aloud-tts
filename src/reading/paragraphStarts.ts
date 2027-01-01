import { isSpeakable, NEW_BLOCK } from "./visibleText";

const FENCE = /^(?:\s|>|[-*+]\s|\d+[.)]\s)*(`{3,}|~{3,})(.*)$/;
const RULE = /^[\s>]*([-*_])(?:\s*\1){2,}\s*$/;
const BLANK_OR_HEADING = /^[\s>]*(?:$|#{1,6}\s)/;
const QUOTED = /^\s*>/;
const COMMENTS = [
  { open: "%%", close: "%%" },
  { open: "<!--", close: "-->" },
];

/**
 * Offsets of the lines in a note that playback can start from: the first line
 * of each paragraph, item, heading, or code block. Starting inside a comment or
 * code block would hide its opening mark, and read it as ordinary text.
 */
export function paragraphStarts(source: string): Set<number> {
  const starts = new Set<number>();
  let fence: string | null = null;
  let commentClose: string | null = null;
  let inProperties = false;
  let previous: string | null = null;
  let offset = 0;
  for (const line of source.split("\n")) {
    const lineStart = offset;
    offset += line.length + 1;

    if (lineStart === 0 && /^---\s*$/.test(line)) {
      inProperties = true;
      continue;
    }
    if (inProperties) {
      inProperties = !/^---\s*$/.test(line);
      continue;
    }
    const mark = FENCE.exec(line);
    if (fence) {
      if (mark?.[1].startsWith(fence) && !mark[2].trim()) {
        fence = null;
        previous = null;
      }
      continue;
    }
    const startedInComment = commentClose !== null;
    if (!startedInComment) {
      const isStart =
        previous === null ||
        BLANK_OR_HEADING.test(previous) ||
        RULE.test(previous) ||
        NEW_BLOCK.test(line) ||
        (QUOTED.test(line) && !QUOTED.test(previous)) ||
        !!mark;
      if (isStart && !RULE.test(line) && (mark || isSpeakable(line))) {
        starts.add(lineStart);
      }
      if (mark) {
        fence = mark[1];
        continue;
      }
    }
    commentClose = openCommentAfter(line, commentClose);
    previous = startedInComment && !commentClose ? null : line;
  }
  return starts;
}

/** What closes the comment still open at the end of a line, if one is */
function openCommentAfter(line: string, close: string | null): string | null {
  let rest = close ? line : line.replace(/`[^`]*`/g, "");
  for (;;) {
    if (close) {
      const end = rest.indexOf(close);
      if (end < 0) {
        return close;
      }
      rest = rest.slice(end + close.length);
      close = null;
    }
    const next = COMMENTS.map((comment) => ({
      ...comment,
      at: rest.indexOf(comment.open),
    }))
      .filter(({ at }) => at >= 0)
      .sort((a, b) => a.at - b.at)[0];
    if (!next) {
      return null;
    }
    rest = rest.slice(next.at + next.open.length);
    close = next.close;
  }
}
