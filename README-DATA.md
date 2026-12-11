# Dorian X Planner — shared data (`data/ideas.json`)

Single store of **content ideas for Dorian X music releases** — reference prompts, links,
thumbnails, notes, and per-stage progress. Owned by the stage-sliders workstream; the
calendar / Instagram-grid planner (`index.html`, `app.js`, `styles.css`) can import/export it.

## Files

| File | Owner | Purpose |
|------|-------|---------|
| `data/ideas.json` | stage-sliders | Canonical idea store (source of truth) |
| `stage-sliders.html` | stage-sliders | Stage sliders UI per idea + prompt viewer + add ideas |
| `assets/thumbs/*` | shared | Thumbnails referenced by ideas (relative paths) |
| `index.html`, `app.js`, `styles.css` | calendar/IG-grid workstream | Calendar + IG grid preview |

## Schema (v1)

```jsonc
{
  "version": 1,
  "artist": "Dorian X",
  "updatedAt": "2026-11-22",
  "stageDefinitions": [          // the slider stages, in pipeline order
    { "id": "idea",       "label": "Idea",                   "order": 1 },
    { "id": "script",     "label": "Script / Lyrics",        "order": 2 },
    { "id": "visual",     "label": "Visual Design",          "order": 3 },
    { "id": "production", "label": "Production / Generation","order": 4 },
    { "id": "editing",    "label": "Editing",                "order": 5 },
    { "id": "review",     "label": "Review / Approval",      "order": 6 },
    { "id": "scheduled",  "label": "Scheduled",              "order": 7 },
    { "id": "published",  "label": "Published",              "order": 8 }
  ],
  "ideas": [
    {
      "id": "respirarte-lyric-video-mv",     // stable slug, used as key everywhere
      "title": "Respirarte — Lyric Video [m/v]",
      "release": "Respirarte",               // release/album the content belongs to
      "song": "Respirarte",
      "artist": "Dorian X",
      "type": "Lyric video",                 // free text content type
      "isFirstRelease": true,
      "createdAt": "2026-11-22",
      "status": "reference-collected",       // free text status
      "tags": ["lyric-video", "opus-5.5"],
      "reference": {
        "label": "human-readable name of the reference",
        "url": "https://…",                  // inspiration/reference link
        "thumbnail": "assets/thumbs/…"       // path relative to project root
      },
      "tooling": {
        "model": "Opus 5.5",                 // AI tool/model to use
        "purpose": "what to generate with it"
      },
      "referencePrompt": "…",                // full generation prompt (plain text, \n line breaks)
      "stages": {                            // 0–100 per stageDefinition id — the sliders
        "idea": 100, "script": 20, "visual": 15, "production": 0,
        "editing": 0, "review": 0, "scheduled": 0, "published": 0
      },
      "notes": [ { "date": "2026-11-22", "text": "…" } ]
    }
  ]
}
```

## Mapping hints for the calendar / IG-grid planner

- `idea.title` → post title · `idea.referencePrompt` / `notes[].text` → caption source
- `idea.type` → post type · `idea.stages.published > 0` → published
- `idea.stages.scheduled` + a date field → scheduled posts
- `idea.reference.thumbnail` → media preview (path relative to project root)
- Round-trip safe: keep `id` stable; unknown fields must survive import → export.

## Usage notes

- `stage-sliders.html` edits are saved in the browser (localStorage). Use **Export ideas.json**
  to write changes back to `data/ideas.json`.
- Opened via `file://` the page falls back to an embedded snapshot (fetch of local JSON is
  blocked by the browser). Serve the folder (`npx serve`) or use Import/Export to sync.
- First stored idea: **Respirarte — Lyric Video [m/v]**, reference prompt for Opus 5.5,
  reference video <https://motionvideo.xyz/videos/anjmaxx-54da10>,
  thumbnail `assets/thumbs/respirarte-line-go-up.png`.