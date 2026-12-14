# Rabbit Hole brand: how it's built

This page explains how the site follows the founder's **Rabbit Hole Visual Identity & Implementation Guide v1.0**. The guide is the source of truth; this page only records how the code applies it.

## The logo files

The founder's logo kit is in `brand/`, unchanged. It holds the wordmark, the rabbit mark, horizontal and stacked lockups in nine colours, app icons and favicons (see `brand/README.txt`).

- Never redraw the rabbit or retype the wordmark with live text.
- Pick the file that suits the background.

| Where | File |
| --- | --- |
| Top bar (periwinkle) | `brand/horizontal/horizontal-ink.svg`, 44px tall (about 163px wide; minimum 150px) |
| Top bar on phones (560px wide or less) | `brand/logomark/logomark-ink.svg` |
| Studio header | `brand/horizontal/horizontal-ink.svg`, 36px tall |
| Browser tab icon | `brand/favicons/favicon-ink.svg` |
| Phone home-screen icon | `brand/app-icons/icon-periwinkle-ink-180.png`. Made from `icon-periwinkle-ink.svg` with square corners, because phones round them. |

The home link's accessible name is "Rabbit Hole home". The logo image itself has empty alt text.

## Colours

All colours are set once, at the top of `style.css` (and repeated at the top of `studio.css`):

- **Brand colours:** periwinkle `#9299DE`, custard `#EED36D`, dusty red `#C44D43`, deep periwinkle `#353D83`, deep red `#A73530`, ink `#242129`, paper `#FAF8F0`, muted ink `#595661`, pale periwinkle `#E8E9F8`.
- **Semantic roles:** components use these, not the brand colours directly.
  - `--background`, `--surface`, `--text`, `--text-muted`
  - `--action` / `--action-text`
  - `--secondary-action` / `--secondary-action-text`
  - `--link`, `--error`, `--selected`, `--focus`
  - `--control-line`: outlines on forms and buttons, 3:1 or more
  - `--rule`: decorative dividers
  - `--overlay`: buttons that sit on pictures
- **Older names:** `--lobby-*` still exist and point at the new roles, so older rules follow the brand.

How each role is used:

| Element | Look |
| --- | --- |
| Top bar and home-page splash | Periwinkle with ink text |
| Primary buttons (Search, Send, Sign in) | Deep periwinkle with white text |
| Contribute (top bar) and `.btn.secondary` | Custard with ink text and an ink outline |
| Quiet buttons (Cancel and similar) | White with an ink outline |
| Destructive buttons | Deep red with white text, and an explicit label |
| Selected filters, letters and pages | Pale periwinkle with a deep periwinkle outline, plus a ✓ or underline |
| Saved / Appreciated on cards | Custard with ink |
| Links | Deep periwinkle on paper, underlined. On periwinkle, links are ink. |
| Focus | 3px deep periwinkle ring with a white inner ring |
| Status messages | Text plus a sign (✓, ⚠, !), never colour alone |
| Section headings | Fraunces, with a custard highlighter stripe (home page shelves) |

## Type

The site keeps its existing fonts, so nothing new was added. Both are open-source (SIL Open Font License) and load from Google Fonts as before.

- **Fraunces** (upright, not italic) for display headings.
- **Bricolage Grotesque** for the interface and body text.

Studio keeps the system font, because its security settings allow no outside fonts. The guide says final typefaces aren't approved yet; changing them is a later decision.

## Aesthetic worlds keep their own look

Each aesthetic page (Rococo, Gothic, Cottagecore…) keeps its own palette, fonts and decorations. Only the top bar is Rabbit Hole's.

Shared controls inside a world use that world's own text and background colours (`.world .dfilter`), so they always match it.

### The modern look (Phase 1, from 2026-12-12)

The founder's rule: **every rabbit hole should feel different, but they should all feel like the same beautifully designed product.** Each aesthetic is a **modern reinterpretation of its era, not a costume of it**:

- 90s Butter Mom reads as a 90s catalogue, art-directed today, not rounded "old school 90s".
- City Pop reads as contemporary Japanese design that remembers the 80s, not neon-grid retro clichés.

**How it works:**
- The interface is shared: plain canvas, sans-serif controls and captions, rectangular buttons, 10px cards, 6px pictures and a compact title area (`.world.modern` in `style.css`).
- Each aesthetic brings only its title type, palette and content, and opts in with `"layout": "modern"` in `themes.json`.
- Optional title settings: `titleWeight` (300–800) and `titleTracking` (in em, −0.05 to 0.1).
- `nativeTitle` (with `nativeLang`, default `ja`) shows the aesthetic's real name in its own language under the title. City Pop uses シティ・ポップ.
- `accentActions: true` lets the accent colour the Follow button, the chosen filter and the play buttons. City Pop uses its pink this way.
- **Type needs character.** A neutral font makes every aesthetic look the same. Pick a typeface that carries the era in a current way: City Pop uses Unbounded (wide and rounded, like brochures and signs of the period, as a studio would draw it today).
- Avoid patterns, gradients, glows, neon, drop shadows and novelty display fonts. Let the pictures carry the era.
- **Backgrounds may change** (founder, 2026-12-13: "goth can be black"), as long as the page still looks modern. Dark aesthetics get dark pages.

**Every aesthetic now uses the modern look by default** (from 2026-12-13). `js/designer.js` is the house designer:
- It sorts each aesthetic name into a **family** (goth, dark academia, cottagecore, kawaii, cyber, noir, art deco, Japanese, Y2K chrome and about 40 more) by matching words in the name, plus a hand-made list for names the words get wrong.
- Each family has two or three palettes (background, text, accent, secondary, surface) and two or three type pairings from Google Fonts (free). The aesthetic's name picks one, so related aesthetics look related but not identical, and each always gets the same look.
- Names that fit no family (about 30 of 1,161, mostly obscure) get a neutral editorial look.
- A hand-written entry in `themes.json` always wins over the designer (City Pop, 90s Butter Mom and Rococo have one).
- To fix one aesthetic that looks wrong, add its name to `NAMES` in `js/designer.js` with a better family, or write it a `themes.json` entry.
- Optional extra fields: `titleStyle` (`italic`) and `leadFont` (`heading` or `body`, for the first paragraph).
- The old look is still there: `?look=classic` shows it, and `"layout": "classic"` in a theme keeps it for one aesthetic.

### For You v2 cards (from 2026-12-13, `docs/FORYOU-CREATIVE.md` §12)

Pictures sit on plain white cards. Mini discovery and connection cards are gone. Each card has a text label, so colour is never the only signal:

| Card | Look |
| --- | --- |
| Picture | White, image-led, caption below |
| Rabbit hole invitation | White, led by a picture, label "Rabbit hole", "Fall into …" link |
| Editor's pick | Pale periwinkle caption, label "Editor’s pick" |
| Song | White, label "Listen" |
| Take by a member | Custard with ink text, label "Take" |
| Take by Rabbit Hole Editorial | Periwinkle with ink text, label "Take · Editorial" |
| Manifesto | Deep red with white text, larger serif headline, label "Manifesto" |
| Edit | White, a collage of up to four pictures above the caption, label "Edit" |
| Find | White, cover picture (if any), the source's web address in the caption, label "Find" |
| Original | White, led by the member's picture, label "Original" |
| Upvote button (on every published post card and page) | White pill with an ink outline, "▲ count"; deep periwinkle with white text once you've upvoted. On your own posts, just "N upvotes" as text |
| **+ Create** (top menu) | Custard (`--secondary-action`) with an ink outline: the signature primary action. The only "make something" button; it opens the Create page (`#contribute`) |
| Create page kind picker | White tiles with an ink outline; the Take tile custard, the Manifesto tile deep red with white text |

Serif only for headlines; body text is sans. A written card is never only colour: the format is always named in words.

**Publication pages** (`#p-…`): paper background, a small badge naming the format (ink for most; deep periwinkle for Takes; deep red for Manifestos) with a plain description beside it ("an opinion", "a curated selection" …), a large serif headline, sans body text with serif subheadings, and pictures with their caption, credit, licence and source link beneath each.

## Checks

These were run on a local copy only:

- **Automated:** axe-core (WCAG 2.0 to 2.2 A/AA rules) on the home page, All rabbit holes, Sign in, Join, Discover, Library, Contribute, Settings, Suggest an edit and three Studio tabs. No violations remain.
- **By eye:** keyboard focus, a 320px-wide screen, 200% text size, a dark world (Gothic), a light world (Cottagecore), Rococo, the save and report boxes.

Automated checks alone don't prove WCAG compliance. A person using a screen reader and a keyboard on real devices should still try the site.
