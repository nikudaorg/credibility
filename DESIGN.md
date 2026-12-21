---
name: Log this call
description: A public record of falsifiable predictions, reviewed and resolved through a disclosed protocol.
colors:
  bg: "light-dark(oklch(0.993 0.002 80), oklch(0.168 0.005 80))"
  surface: "light-dark(oklch(0.968 0.004 80), oklch(0.205 0.006 80))"
  surface-raised: "light-dark(oklch(1 0 0), oklch(0.24 0.007 80))"
  ink: "light-dark(oklch(0.215 0.012 75), oklch(0.925 0.005 85))"
  ink-secondary: "light-dark(oklch(0.34 0.013 76), oklch(0.815 0.007 84))"
  muted: "light-dark(oklch(0.45 0.015 78), oklch(0.705 0.009 82))"
  rule: "light-dark(oklch(0.875 0.006 80), oklch(0.3 0.007 80))"
  rule-strong: "light-dark(oklch(0.68 0.01 80), oklch(0.44 0.008 80))"
  seal: "light-dark(oklch(0.545 0.115 75), oklch(0.79 0.112 80))"
  seal-tint: "light-dark(oklch(0.965 0.022 85), oklch(0.235 0.028 80))"
  stance: "light-dark(oklch(0.47 0.075 28), oklch(0.78 0.075 28))"
  stance-tint: "light-dark(oklch(0.972 0.012 28), oklch(0.235 0.022 28))"
  state-met: "light-dark(oklch(0.47 0.09 155), oklch(0.79 0.1 155))"
  state-not-met: "light-dark(oklch(0.47 0.095 33), oklch(0.77 0.09 33))"
typography:
  display:
    fontFamily: "Georgia, 'Times New Roman', serif"
    fontSize: "clamp(2rem, 1.35rem + 2.6vw, 3rem)"
    fontWeight: 560
    lineHeight: 1.12
    letterSpacing: "-0.01em"
  headline:
    fontFamily: "Georgia, 'Times New Roman', serif"
    fontSize: "clamp(1.4rem, 1.2rem + 0.8vw, 1.75rem)"
    fontWeight: 560
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Georgia, 'Times New Roman', serif"
    fontSize: "1.125rem"
    fontWeight: 560
    lineHeight: 1.2
  body:
    fontFamily: "-apple-system, 'Segoe UI', 'Helvetica Neue', sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "-apple-system, 'Segoe UI', 'Helvetica Neue', sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "0.08em"
rounded:
  sm: "2px"
spacing:
  2xs: "0.25rem"
  xs: "0.5rem"
  sm: "0.75rem"
  md: "1rem"
  lg: "1.5rem"
  xl: "2rem"
  2xl: "3rem"
  3xl: "clamp(3.5rem, 2.5rem + 4vw, 6rem)"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.bg}"
    rounded: "{rounded.sm}"
    padding: "0.5rem 1.25rem"
    height: "2.75rem"
    typography: "{typography.body}"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "0.5rem 1.25rem"
    height: "2.75rem"
  input-text:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "0.625rem 0.75rem"
  tag:
    backgroundColor: "transparent"
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.sm}"
    padding: "0.125rem 0.5rem"
    typography: "{typography.label}"
  tag-sealed:
    backgroundColor: "{colors.seal-tint}"
    textColor: "{colors.seal}"
    rounded: "{rounded.sm}"
    padding: "0.125rem 0.5rem"
---

# Design System: Log this call

## Overview

**Creative North Star: "The Museum Wall Label"**

A wall label does not argue. It states what the object is, who made it, when, and under what accession — and its authority comes entirely from the institution's willingness to be checked. This system is built the same way. Every surface is a record laid out for reading: the statement, the reading we took from it, the criteria fixed in advance, and what happened. Nothing raises its voice, because the argument is the procedure, not the presentation.

The register is institutional restraint. Serif headlines carry the weight of a newspaper of record or a legal filing's title block; a sans body carries the information without ornament. Surfaces sit flat at the same depth, separated by rules rather than cards and shadows. Neutrals are tinted faintly toward the seal's amber hue (chroma ≤ 0.015) so the system coheres without ever reading as warm SaaS-cream. Colour is procedural and rare: one amber seal spent only on certification, two muted resolution states, one rose marking the absence of an author's endorsement.

The stakes shape the restraint. These pages name real people and say whether their published criteria were met. Anything that reads as accusation — an alarm-red badge, an oversized verdict, a triumphant checkmark — would convert a narrow finding into a call-out. The visual system's job is to make a page about a named person feel like a record rather than a judgment.

**Key Characteristics:**
- Flat by default; one shadow token exists, and only for true overlays
- One amber seal, reserved for certification, on ≤8% of any screen
- Serif display, sans body, mono for identifiers and figures
- 2px radius throughout — near-square, printed rather than soft
- Hairline rules do the work cards and shadows do elsewhere
- Near-silent motion: 140ms ease-out state feedback throughout; the sole continuous motion is the case-history board's interpolated pan/zoom, which collapses to instant under `prefers-reduced-motion`
- Light and dark are one token set via `light-dark()`, not two themes

## Colors

Quiet neutrals carry all structure; every chromatic colour in the system is procedural and has exactly one job.

### Primary
- **The Seal** (amber/gold, chroma 0.115): certification only — a confirmed case, an authenticated author action, a verified protocol link. Never a link colour, never a hover state, never branding flourish. **Seal Tint** is its only surface form, sitting behind a sealed tag.

### Secondary
- **Criteria Met** (muted green, hue 155) and **Criteria Not Met** (muted red-orange, hue 33): resolution outcomes. Deliberately held at chroma ≤ 0.095 so neither reads as alarm or celebration. They appear as text and border colour on a tag, never as a fill.
- **Stance** (muted rose, hue 28): the author has not endorsed this reading. Held below the resolution reds — hue 28 sits just off Criteria Not Met (33) so the two read as related without this one looking like a verdict, and its chroma is roughly a third, so the surface is a wash rather than a badge. Warm, so it coheres with the amber-tinted neutrals; a cool blue was tried first and fought them while reading as a generic product notice.

### Neutral
- **Paper** and **Surface**: the dominant grounds, near-white with a 0.002–0.004 chroma tilt toward amber. **Raised** is pure white in light mode and is used for input fields, not for cards.
- **Ink**: body and headline text. **Ink Secondary**: tag text and supporting prose. **Muted**: timestamps, case identifiers, metadata, hints.
- **Rule** and **Rule Strong**: hairline dividers and structural borders. These carry the layout — where another system would reach for a card or a shadow, this one draws a line.

### Named Rules

**The Single Seal Rule.** Amber marks only certified truths — a confirmed case, an authenticated author response, a verified protocol link. Never branding flourish, hover decoration, or general accent, and never more than ~8% of a screen. If a use of the colour isn't vouching for something specific, it's the wrong colour.

**The No-Verdict-Fill Rule.** A resolution outcome is text and a border, never a filled badge. "Criteria not met" is a finding about one statement; styling it like an alert converts it into a finding about a person.

**The Chroma Ceiling.** Neutrals stay at chroma ≤ 0.015 and procedural colours at ≤ 0.115. If the stance rose ever starts reading as an alert, the chroma has crept.

## Typography

**Display Font:** Georgia, with 'Times New Roman' and a generic serif fallback (overridable via `--font-serif`)
**Body Font:** system sans — `-apple-system`, 'Segoe UI', 'Helvetica Neue' (overridable via `--font-sans`)
**Mono Font:** `ui-monospace`, 'SF Mono', 'Cascadia Mono', Menlo

**Character:** A newspaper's front page crossed with a court filing. Serif headlines carry institutional weight at 560 with a −0.01em tightening; the sans body carries case data and dense procedural text without fatigue. Mono is not decorative — it marks the things that are identifiers rather than prose.

### Hierarchy
- **Display** (560, `clamp(2rem, 1.35rem + 2.6vw, 3rem)`, 1.12): page titles and the case statement. `text-wrap: balance` throughout.
- **Headline** (560, `clamp(1.4rem, 1.2rem + 0.8vw, 1.75rem)`, 1.2): section headings.
- **Title** (560, 1.125rem, 1.2): card and row titles, register entries.
- **Body** (400, 1rem, 1.6): all prose, constrained to 68ch.
- **Label** (600, 0.75rem, 0.08em tracking, uppercase): tags, kickers, metadata keys.

### Named Rules

**The Measure Rule.** Prose is capped at 68ch regardless of container width. A protocol page running the full 68rem would be unreadable, and the point of these pages is that people read them.

**The Tabular Rule.** Anything countable — case IDs, dates, costs, counts — is mono with `font-variant-numeric: tabular-nums`, so columns align and figures stop looking like prose.

## Layout

A single centred column, not a grid of cards. The page maximum (68rem) governs index and register pages; the document maximum (46rem) governs case pages and protocol prose, which are reading surfaces. Both add a fluid `clamp(1.25rem, 4vw, 2.5rem)` gutter.

Spacing runs on a 4pt base from 0.25rem to 3rem, with a fluid step for section separation. Density is deliberately low: the anti-reference is an analytical dashboard, so each page does one job and leaves air around it.

The register is a three-column baseline-aligned grid (`7.5rem minmax(0, 1fr) auto`) — identifier, statement, status — collapsing to stacked rows on narrow viewports. There are no declared breakpoints in the token layer; the system leans on `clamp()`, `minmax()` and intrinsic sizing, so it reflows continuously rather than at steps.

## Elevation & Depth

**This system is flat.** There is exactly one shadow token (`0 8px 28px oklch(0.2 0.01 80 / 0.16)`), and it exists only for true overlays — the modal dialog. Nothing else casts a shadow.

Depth, where needed at all, comes from three tonal grounds (paper, surface, raised) and from hairline rules. The masthead is separated by a 3px double rule — a scotch rule, borrowed from newspaper mastheads — rather than by a shadow or a colour block.

### Named Rules

**The Flat-By-Default Rule.** Surfaces sit at the same visual depth at rest. Elevation is a response to interaction state, never decorative. If a card needs a shadow to be legible, it needs a rule instead.

## Shapes

Near-square: a single 2px radius on every button, tag, and input. Nothing is pill-shaped, nothing circular except the history board's node marks. The form language is printed rather than soft — a 2px corner reads as a trimmed edge, not a rounded UI chip.

Borders are the primary structural device. Tags carry a 1px border and no fill (except the sealed variant); inputs carry a 1px strong-rule border on a raised ground; sections divide on 1px hairlines.

## Components

### Buttons
- **Shape:** near-square (2px radius), minimum 2.75rem tall for touch
- **Primary:** solid ink on paper — ink background, paper text, 1px ink border, `0.5rem 1.25rem` padding, 560 weight
- **Hover / Active:** background lightens toward paper via `color-mix(in oklch, var(--ink) 86%, var(--bg))` then 78%, 140ms ease-out
- **Focus:** 2px ink outline at 1px offset
- **Secondary:** transparent with a strong-rule border; hover fills with a 4% ink wash and firms the border to ink
- **Disabled:** 0.45 opacity, `not-allowed` cursor. No colour change — the state is legibility, not alarm

### Tags
- **Style:** uppercase label type (0.75rem, 600, 0.08em tracking), 1px border, no fill, `0.125rem 0.5rem` padding
- **Variants:** met and not-met recolour text and border to the resolution states at 55% border opacity; muted drops to the hairline rule; **sealed** is the only filled variant, carrying seal-tint behind seal text — the one place the seal appears on a tag

### Inputs / Fields
- **Style:** raised ground, 1px strong-rule border, 2px radius, `0.625rem 0.75rem` padding, inherited font
- **Focus:** 2px ink outline at 1px offset *and* the border firms to ink — the outline alone was not enough against an already-bordered field
- **Hover:** border firms to ink, 140ms ease-out
- **Field group:** label (0.875rem, 600), hint (0.875rem, muted, capped at 68ch), then control, on a 0.25rem grid, max 34rem wide

### Navigation
- **Masthead:** separated by a 3px double scotch rule. Links are body-weight sans, underlined on hover via a `text-decoration-color` transition rather than a border
- **Active:** marked with `aria-current`, distinguished structurally rather than by colour

### The Register (signature component)
The case index is a baseline-aligned three-column table, not a card grid: mono identifier, serif statement, status tag. Rows divide on hairlines and wash with 4% ink on hover. It is the clearest expression of the north star — a list of accession numbers and what they refer to.

### The History Board (signature component)
Case history renders as a horizontal board, not a stacked list: read left to right, oldest first, and opened at the right-hand end where the record currently stands. Each entry is a node-marked card coloured by the stage it belongs to, and long entries collapse behind a "More" control. Panning is interpolated toward a target with a little release momentum, and the view zooms between 0.5× and 1.6×; both collapse to instant under `prefers-reduced-motion`. Author-comment revisions stay in the stored log but off the board — a changing comment is the author's speech, not a change in the record's state.

## Do's and Don'ts

### Do:
- **Do** reserve amber for certification signals only — confirmed cases, verified protocol links, authenticated author actions. See the Single Seal Rule.
- **Do** keep the protocol link visible near case status and interpretation, not only in the footer.
- **Do** use serif for headlines and titles only; sans for everything functional; mono for anything countable.
- **Do** cap prose at 68ch and use the 46rem document column for reading surfaces.
- **Do** keep motion to 140ms ease-out state feedback — the case-history board's interpolated pan/zoom is the one sanctioned exception — and give everything animated a `prefers-reduced-motion` path.
- **Do** separate structure with hairline rules rather than cards or shadows.
- **Do** let confirmed and unconfirmed cases stay structurally distinguishable — type treatment and label, not colour-coded alarm.

### Don't:
- **Don't** use tabloid or gossip visual language — no alarm-red, no shame-and-blame styling, nothing that reads as a call-out account.
- **Don't** fill a resolution state. "Criteria not met" is text and a border; a filled red badge turns a narrow finding into an accusation.
- **Don't** add a second shadow token. If something needs elevation to read, it needs a rule.
- **Don't** default to the generic SaaS-cream template — no warm-neutral card grids, no gradient text, no hero-metric blocks.
- **Don't** borrow visual identity from any partisan news outlet, left or right.
- **Don't** build an overloaded analytical dashboard — each page keeps one clear focus and a visible link back to the protocol.
- **Don't** reach for crypto/Web3 tropes — no dark-neon gradients, no glassmorphism, no rocket-ship energy. The audit-trail language in the spec invites them; the product has no chain in it.
- **Don't** echo a call-out/cancel thread screenshot — no red badges, no oversized accusatory type.
- **Don't** raise chroma past the ceiling: neutrals ≤ 0.015, procedural colours ≤ 0.115.
