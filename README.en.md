# SillyTavern Novel Assistant

**A third-party SillyTavern extension suite for long-form fiction**

[中文](README.md) · [Installation](#install) · [Demo data](examples/harbor.json) · [Module credits](NOTICE.md)

Four independently installable SillyTavern extensions for long-form fiction. The Chinese interface lets writers organize source material, control scene chronology, configure narrative style and append a Simplified Chinese translation to Japanese prose.

## Try the offline demo

With Node.js 24, run these commands from the repository root. No package installation, API key or running SillyTavern instance is needed.

```bash
npm run demo
npm test
```

The [harbor example](examples/harbor.json) assembles a prompt for a scene in 2024. The characters' partnership is established history. The letter handoff is supplied verbatim for expansion. The 2025 departure stays out of the timeline prompt. The demo prints the assembled input without generating prose.

## Install

> [!IMPORTANT]
> The writing tools run inside [SillyTavern](https://github.com/SillyTavern/SillyTavern). Install individual extension folders manually. Pasting the collection URL into the extension installer will not work.

Back up existing installations. Copy the desired folders inside `extensions/` directly into `SillyTavern/public/scripts/extensions/third-party/`. Keep the names unchanged, remove duplicate installations and reload the browser. The repository root is a collection without a single extension manifest.

| Folder | Version | Role |
| --- | --- | --- |
| [text-to-lore](extensions/text-to-lore/) | 3.1.0 | Split notes, create cards and lore, retrieve background locally or with embeddings |
| [novel-timeline](extensions/novel-timeline/) | 1.1.0 | Open the calendar drawer, set a year, mark completed events and select source passages |
| [sillytavern-story-preset](extensions/sillytavern-story-preset/) | 0.24.0 | Adjust voice, perspective, length and optional memory updates |
| [polish-rewrite](extensions/polish-rewrite/) | 2.7.0 | Append Chinese translations using the active model and preferred names |

Standalone timelines use chat metadata. With a bound collection the calendar edits its shared events while progress remains chat-specific. Chronology filters cannot guarantee that other prompt sources omit future facts. Inspect the assembled prompt and review inferred labels. Pinned events and original passages consume additional context.

Remote processing sends relevant text to configured providers. Keep credentials, caches and private manuscripts out of version control. See [credits and licensing](NOTICE.md) before redistribution.


## Updating existing installations

Upgrade the calendar and retrieval extensions together. Reorder same-year events using the slider, mark completed events consecutively from the start and expand only the next event. Bound chats share the order but track progress separately.

Translation 2.7.0 adds a browser-local glossary shared by chats bound to the same collection. Unbound chats keep separate glossaries. Terms are extracted locally. Relevant names and translation pairs may be included in model requests.
