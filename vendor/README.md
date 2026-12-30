# Vendored open-tts

This branch needs engine and UI changes that aren't in a published `open-tts` release yet, so it installs its own build.

- `open-tts-fork.patch`: the changes, as a diff against [open-tts](https://github.com/adrianlyjak/open-tts) at `4eb7a6f` (v0.3.0 plus CI and test changes).
- `open-tts-0.3.0-fork.1.tgz`: the package built from that patch, with its version set to `0.3.0-fork.1`.

To rebuild, check out `4eb7a6f` in an `open-tts` clone, run `git apply` on the patch, set the version in `package.json`, then run `pnpm install`, `pnpm build`, and `npm pack`.
