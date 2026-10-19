# zcarr.dev

Sessions, tapes, photo rolls and thoughts. An Astro site with an embedded Sanity Studio.

## Stack

- Astro 6, server-rendered on Cloudflare Workers
- Sanity, with Studio at `/studio` and draft Presentation previews at `/preview`
- Tailwind CSS 4 and CSS cross-document View Transitions; no client-side router
- Self-hosted Host Grotesk and IBM Plex Mono; light-only paper/ink theme
- One shared WebGL renderer per page, with CPU fallback and reduced-motion static frames
- Better Auth and Cloudflare D1 for reader sessions; Resend for newsletters
- bun for dependency management and commands

Public routes are `/`, `/sessions`, `/sessions/[slug]`, `/rolls/[slug]`, `/timeline`, `/preferences` and `/rss.xml`. Rolls appear inside Sessions, not a separate `/rolls` index. Legacy `/blog` URLs redirect to `/sessions`; `/about` permanently redirects to `/`, preserving query parameters. Unmatched routes return a real 404 with the interactive terminal, including `/untitled-draft`.

## Development

```bash
bun install
bunx wrangler d1 migrations apply DB --local
bun dev
```

Use `http://localhost:4321` consistently when configuring OAuth and `BETTER_AUTH_URL`. Add the exact Studio development origin to the Sanity project's credentialed CORS allowlist. Studio uses Sanity's Google sign-in, separately from reader authentication.

| Command                       | Purpose                                                               |
| ----------------------------- | --------------------------------------------------------------------- |
| `bun dev`                     | Astro development server                                              |
| `bun run check`               | Astro and TypeScript contract checks                                  |
| `bun lint`                    | ESLint                                                                |
| `bun run build`               | Refresh GitHub data, generate cursor assets and build the Worker/site |
| `bun start`                   | Preview the production build locally                                  |
| `bun run format`              | Format Astro, TypeScript and CSS source                               |
| `bun scripts/migrate-data.ts` | Dry-run the redesign content migration                                |
| `bun test`                    | Run deterministic behavioral regressions                              |

Run development, Astro checks and builds sequentially: they share Vite's dependency cache. Brand/font regeneration is optional; committed assets need no Python dependencies at build time. `scripts/generate-brand-assets.py` uses fonttools, brotli, cairosvg and Pillow, with pinned upstream font hashes and bundled font licenses.

Astro styles are inlined into the server-rendered HTML so first paint does not wait for a separate CSS request. Fonts and module scripts remain external, cacheable assets.

Installed-app assets are declared in `public/manifest.json`, with a stable `/` app ID, separate standard and maskable icons, and desktop/mobile install previews. The outlined `zc` + pink node uses the bundled Host Grotesk font; maskable artwork stays inside the central 80%-diameter safe circle. Apple touch icons use the same centered mark with a versioned link.

To regenerate only installed-app icons without touching fonts or browser favicons:

```bash
uv run --with cairosvg --with 'fonttools[woff]' --with pillow python scripts/generate-brand-assets.py --app-icons-only
```

The committed `public/app-screenshots/` PNGs are actual signed-out site captures: Index at 1440×900, and Index, Sessions and Preferences at 390×844, all at 1× pixel density with reduced motion. Refresh these captures after visual changes; keep manifest dimensions and labels in sync. Existing installations may retain their previous icon until the browser/OS refreshes app metadata.

## Configuration

Public build variables:

```dotenv
PUBLIC_SANITY_PROJECT_ID=
PUBLIC_SANITY_DATASET=production
PUBLIC_SANITY_API_VERSION=2026-03-26
```

GitHub activity is build-only: `GITHUB_LOGIN=zacariec` and `GITHUB_TOKEN` are consumed by `scripts/fetch-github.ts`, never bundled into client code or deployed as Worker secrets. CI uses its ephemeral `github.token` with `contents: read`. Local tokenless builds reuse the checked-in, timestamped public snapshot; `bun scripts/fetch-github.ts --strict` requires an authenticated refresh. Never substitute a broad personal token in production configuration.

Keep runtime secrets in local `.env.local` for development and Cloudflare Worker secrets for deployment, never in `PUBLIC_*` variables:

```dotenv
SITE_URL=https://zcarr.dev
BETTER_AUTH_URL=https://zcarr.dev
BETTER_AUTH_SECRET=
SANITY_API_TOKEN=
SANITY_WEBHOOK_SECRET=
COMMENT_WEBHOOK_SECRET=

AUTH_GITHUB_ID=
AUTH_GITHUB_SECRET=
AUTH_X_ID=
AUTH_X_SECRET=
AUTH_LINKEDIN_ID=
AUTH_LINKEDIN_SECRET=

# Existing Google reader accounts remain usable in account preferences.
# This is not the Studio's Google configuration.
AUTH_GOOGLE_ID=
AUTH_GOOGLE_SECRET=

RESEND_API_KEY=
RESEND_AUDIENCE_ID=
RESEND_SESSIONS_TOPIC_ID=
RESEND_FROM_EMAIL=

SPOTIFY_CLIENT_ID=
SPOTIFY_CLIENT_SECRET=
SPOTIFY_REFRESH_TOKEN=
```

OAuth callback URLs are `/api/auth/callback/github`, `/api/auth/callback/twitter` (X), and `/api/auth/callback/linkedin` on the configured origin. Missing provider credentials leave the corresponding reader sign-in control unavailable; Google is not substituted for X or LinkedIn in the thread. `AUTH_SECRET` remains the existing alternative to `BETTER_AUTH_SECRET`.

`COMMENT_AUTHOR_IDENTITIES` is a JSON array of verified provider identities, for example `[{"provider":"github","providerId":"<actual-provider-id>"}]`. Use immutable provider IDs, not handles or email addresses. Studio author replies separately require Site Config's `authorSanityId` to match the actual signed-in Sanity user. Being an administrator alone does not grant an AUTHOR badge.

The server-side `SANITY_API_TOKEN` must permit comment creation/updates and `readerPreferences` document writes for posting, likes and anchor visibility. A read-only token can render draft previews but cannot support reader mutations. Keep this token server-only; Studio's signed-in browser credentials do not grant the Worker write access.

Site Config controls the headline, README copy, ticker, socials, display version, tone shift, newsletter copy and moderation default. New comments publish immediately by the chosen default. Thoughts, including X entries, are entered manually; public GitHub pushes are fetched separately.

## Content contracts

- Session numbers derive chronologically from publish dates; draft variants share the published document's number.
- Read time derives from the real body at 200 words/minute, unless `readTimeOverride` is explicitly set.
- Tape contents derive from h2 blocks; image GIFs retain the original Sanity asset URL.
- Tone order is pink, blue, sand, sage, lilac, apricot. Formula: `(number × 5 + shift) mod 6`, default shift 1. A document override beats the formula; `?tone` beats the document override on a detail page. Valid `?shift` and `?tone` persist through internal links.
- Reader highlights and board layouts persist locally. Studio's Thoughts board saves the canonical `board` fields; reader dragging never writes to Sanity.
- Reader comments use same-origin authenticated API routes, plain-text validation, per-user/IP rate limits and server-only Sanity writes. Public queries expose approved comments and explicit public author fields only.
- Optional `writtenTo` holds `{track, artist, spotifyUrl}`. The Studio input resolves a Spotify track URL through the rate-limited `/api/spotify-track` endpoint using server-only client credentials.
- Optional `tags` use the fixed vocabulary `code`, `systems`, `ai`, `work`, `design`; `related` holds up to three non-self session/tape references. Related cards prefer authored picks, then shared-tag overlap and recency, excluding the current document and its numbered neighbors. Empty metadata never generates invented picks, tags or songs.

### Photo rolls

Create a **Roll** in Studio → Rolls. Drop image files or a folder into Groups & frames, or use the file/folder picker. Each image becomes one frame, initially half-width at 3:2. Add descriptive alt text to every frame before publishing; images, alt text, nonempty groups and at least one group are required. A single untitled group is ungrouped. Otherwise use any singular group label (Day, Set, Stop, Part); dates and captions are optional.

The organizer supports dragging frames within or between groups, Earlier/Later buttons, a destination-group selector, and group ordering. Size/aspect visual pickers and Sanity's hotspot editor remain available in each frame. Camera, lens, ISO and original capture time are extracted into hidden EXIF fields; public queries omit this metadata.

Choose contact **sheet**, **stream**, film **strip**, or **route** under Appearance. The layout is editorial, not a reader preference. Rolls have their own chronology-derived `R.001` sequence, while Previous/Next and bracket shortcuts follow publication dates across sessions, tapes and rolls. Ungrouped route layouts generate approximately four numbered sets without changing CMS groups.

Rolls interleave by date in Sessions, Home, Timeline and search; the Sessions page has a Rolls filter. Only listing covers/thumbnails are dithered. Photo pages use responsive Sanity crops, while the modal viewer uses uncropped originals, wraps arrow navigation, supports mobile swipes, traps/restores focus, and suspends post shortcuts. Desktop strip wheel scrolling hands back to the page at either end.

Roll listing cards use the same 16:9 cover height as sessions and tapes. Roll thumbnails show a static, seeded dither cover while their photo loads, then replace it with the dithered photo without revealing the raw image. Failed image loads retain the generated cover; music artwork keeps its existing image fallback.

SEO uses the first frame unless overridden; RSS includes the first original image as its enclosure and the dek/captions as its description. Draft previews use `/preview/rolls/[slug]`. No content migration or sample publication is required. Roll publication does not trigger the existing session/tape newsletter webhook.


## Activity and v3 interactions

Home's Commits window reads the bundled public-only GitHub snapshot: 53 Sunday-first weeks on desktop, 22 on mobile, with Sanity publication marks and keyboard/tap day readouts. The static 2D Bayer renderer follows the latest session tone and reader palette precedence without joining the animation loop. Current streaks allow an unfinished zero-contribution today; future days do not count as activity.

The build fetches public events and complete compare-backed commit lists for the latest 12 pushes. Exact additions/deletions are shown only when the comparison is complete. Branch creation/deletion or an unavailable comparison retains the real event with “Commit details unavailable”, rather than inventing zero commits. Restricted/private contribution data and incomplete visibility audits stop refresh. Timeline filters synchronize `filter=all|sessions|thoughts|pushes`, preserve palette parameters and restore on browser history navigation; sessions/thoughts precede pushes on the same UTC day.

Spotify authorization requires the Authorization Code flow with `user-read-currently-playing` and `user-read-recently-played`. Store the resulting refresh token locally and as a Worker secret; revoked grants require reconnection. `/api/now-playing` shares a 30-second edge cache with SSR. It exposes music only, falls back to recently played music, and returns `null` on failure. One visible-tab polling loop updates both header and footer, advances progress locally, and suspends timers/requests while hidden. Real album artwork uses the shared cover renderer with plain-image fallback; idle, reduced-motion and Still states freeze it. The mobile bars disclose a compact strip with `aria-expanded`.

Desktop `/` and `Ctrl+K`/`⌘K` open the accessible find palette. Commands navigate to pushes/the terminal, shuffle the Home board and update the existing motion preference. `[` and `]` navigate chronological session/tape/roll neighbors; editing fields and incompatible open dialogs suppress global shortcuts. New page navigation resets document scroll while preserving hash destinations and browser history restoration. The terminal renders text only, keeps bounded in-memory history/output, and reads actual post, README and public-push data.

The footer contains the colophon, Preferences link and discoverable terminal link. Home glossary triggers support keyboard focus and Escape dismissal. Mobile navigation has three tabs; Preferences remains reachable from the footer.

Public navigation uses Astro's client router with a full-viewport, 1/6-resolution Bayer wipe instead of the default cross-fade. `src/lib/dither-wipe.ts` covers before fetching/swapping and holds until the destination is ready, then reveals and leaves focus on the new main region. Route scripts dispose page-owned listeners, observers and timers before each swap and initialize on `astro:page-load`; React islands retain an SSR-stable first render before reading cached account/newsletter state.

Sanity Site Config exposes `pageTransition`: `radial` (default), `sweep`, `dissolve` or `off`. Session links carry the destination tone and refresh it with palette preferences/URL overrides. Radial wipes start at the click/tap, or the viewport centre for keyboard navigation. Footer/pill Back to top uses an upward wipe and instant scrolling under cover. First loads, same-page anchors, external links, new-tab/modifier clicks, reduced motion, Still and `off` do not animate.

Inner scroll boxes use `src/components/OverlayScroll.astro` and the dependency-free `bindOverlayScroll` runtime. Set `axis` (`x`, `y` or `both`), `tone` (`paper` or `ink`), a descriptive `label`, and pass sizing classes/styles to the native scroller. Keep the complete scroll content in its first child so resize observation tracks appended lines, filtering and font changes. Hydrated React content uses the same `data-ov` / `data-ov-sc` / `data-ov-thumb` contract and calls the binder after mounting.

Overlay thumbs reserve no gutter, appear only on overflowing axes during scrolling/hover/drag, and hide after 900ms idle. Touch preserves native swiping; thumb drags temporarily suspend scroll snapping. Reduced motion and the Still preference disable fades. Native keyboard, wheel and touch scrolling remain available without JavaScript; decorative thumbs never receive focus. Binding is idempotent and removal disconnects per-box observers/listeners. The window scrollbar, comment thread and Studio are unchanged.

## Reader preferences

`/preferences` separates device settings from authenticated account and delivery settings. Device choices persist in `zc.prefs` and apply before first paint: text size, paragraph numbers, desktop reading panel, motion, social-link cycling, cursor accent and palette shift. Explicit URL parameters retain precedence; CMS tone overrides remain pinned. Untouched mobile body text stays 17px; selecting S/M/L explicitly applies 17/19/21px. Hidden paragraph labels retain keyboard-focusable actions. Personal settings never affect OG images.

Highlight and board resets are device-only and require confirmation; clearing all does not sign out, delete comments, or unsubscribe. Comment export requires sign-in and includes only the reader's own comments, including moderation states and original anchors. The public anchor-display choice masks paragraph labels without discarding stored relationships.

Apply D1 migrations `0006_reader_preferences.sql` and `0007_newsletter_preferences.sql` before deployment. Reply emails default off and require a verified email. Set `COMMENT_WEBHOOK_SECRET` on the Worker and a Sanity document webhook pointing to `/api/comments/notify`, API version `2026-03-26`, create/update events, projection `{_id}`, with this filter:

```groq
_type == "comment" && !(_id in path("drafts.**")) && !(_id in path("versions.**")) &&
status == "approved" && (delta::operation() == "create" || delta::changedAny(status))
```

Sanity's webhook retries use a persisted D1 delivery ledger and stable Resend idempotency keys. Only approved public replies to verified opted-in readers send mail; self-replies and pre-opt-in history do not. Ambiguous deliveries older than 23 hours or with changed payloads fail for operator review rather than risk duplicate mail. Existing owner moderation alerts remain separate.

Newsletter delivery uses the existing Resend segment (`RESEND_AUDIENCE_ID`) and a public **Sessions** topic with `default_subscription: opt_in`, identified by `RESEND_SESSIONS_TOPIC_ID`. Every session opts into that topic; tapes only opts out of it while staying in the segment; nothing globally unsubscribes the contact. Session broadcasts specify the topic, while tape broadcasts target the segment. Existing subscribers retain all updates. Provider state is authoritative; failed synchronization is an error, never a successful opt-out.

Anonymous new signup remains available. Delivery changes and deliberate re-subscription after opting out require the matching verified account; duplicate signup never broadens tapes-only delivery. Signed email unsubscribe links and RFC8058 POST work without sign-in. The middleware preserves Astro's form-origin protection, except for POST to the exact HMAC-verified unsubscribe endpoint so mail clients can omit `Origin`. Newsletter opt-out does not change separately opted-in reply emails.

Browser verification covered desktop/mobile controls, persisted navigation, keyboard paragraph access, live/static canvas frames, flipper behavior, palette precedence, data-clear confirmation, the downloaded comment export, signed-in newsletter saves/unsubscribe confirmation and canonical OG rendering. Isolated HTTP checks used real D1, a temporary Sanity dataset and Resend-owned test inboxes for ownership export, anchor masking, reply opt-in/delivery/deduplication, all/tapes/none provider state, signed-link and RFC8058 unsubscribe, and retained cross-origin form rejection. Headless browsers reported no fine pointer, so cursor bitmap appearance on physical pointer hardware was not verified.

## Redesign migration and rollout

The migration extends the existing document types and retains slugs, body content and references. It is dry-run by default, revision guarded and idempotent. It does **not** seed demonstration content.

V3 adds optional fields without assigning content, and migrates navigation to Index/Sessions/Timeline/Preferences. Existing authored biography data is retained even though the About route/editor section is removed.

1. Back up production, including assets, and import that backup into an isolated Sanity dataset. Dataset creation/import requires the corresponding Sanity permissions; a content-read token alone is insufficient.
2. Disable the production newsletter publication webhook before the eventual production migration: updates to historical sessions can otherwise trigger broadcasts.
3. Verify the migration on the copy, inspect the resulting content and run the dry-run again. The second run must report zero patches.

```bash
# Local NDJSON transformation; input is unchanged and output must not exist.
bun scripts/migrate-data.ts --input /path/export.ndjson --output /path/migrated.ndjson
bun scripts/migrate-data.ts --input /path/migrated.ndjson

# Remote isolated dataset, after backup import.
bun scripts/migrate-data.ts --dataset redesign-qa
bun scripts/migrate-data.ts --dataset redesign-qa --confirm-dataset redesign-qa --apply
bun scripts/migrate-data.ts --dataset redesign-qa
```

Known production session IDs have an explicit reviewed kind mapping: Ripcord and Osmose are tapes. Unknown unmigrated IDs require `--kinds /path/kinds.json`, mapping IDs to `session` or `tape`; runtime rendering does not guess from titles. Historical read-time strings are reported and replaced by computed counts, not silently converted into permanent overrides. Use `--read-time-overrides /path/overrides.json` only for deliberately reviewed numeric overrides.

Historical public comments remain approved; draft and explicit moderation states are retained. Legacy identities derive from canonical comment IDs, not hashes of private emails. Original display handles are retained, and legacy public email fields are removed from the transformed copy.

Only after a successful dataset-copy verification and explicit rollout approval:

```bash
bun scripts/migrate-data.ts --dataset production --confirm-dataset production --allow-production --apply
bunx wrangler d1 migrations apply DB --remote
```

The D1 migrations include reader provider profiles. Configure provider credentials and actual author identities before validating signed-in posting, liking and author replies. Review the broadcast ledger and re-enable the newsletter webhook after migration. Until migration, old documents have no tape/board fields: the site does not fabricate these values.

The newsletter publication webhook now identifies a document, and the server fetches its published content and computes the same read time as the site:

```groq
{"id": _id, "type": _type}
```

Use the existing `sessionTape` publication filter and webhook signature secret. Do not send stored `readingTime` as the authoritative value. The notification endpoint takes `{email, session}`, where `session` is a published document ID.

## Verification

The redesign was exercised locally against the built Cloudflare Worker at 390, 924, 1280 and 1920px. Checks covered the six public views, mobile overflow, stacked thread positioning, paragraph actions and saved highlights, keyboard board movement, two-column tablet layout, navigation dismissal, persistent tone parameters and reduced motion. Public views created one WebGL context each.

Mobile article metadata uses fixed grid columns and a reserved remaining-time field so changing digit counts do not shift neighbouring labels. Reading counters update only when their displayed values change, with geometry reads completed before DOM writes. Scroll checks covered forward/reverse progress across digit boundaries on sessions and tapes at 320, 390 and 720px, plus the desktop reading panel at 1280px; the mobile bar stayed 40px high and unchanged scroll events produced no counter mutations. Physical iOS browser-toolbar behaviour was not exercised.

Mobile Lighthouse measured 99 Performance / 100 Accessibility on the homepage (CLS 0.00002), and 98 / 100 on the long-form tape rendered from a migrated real-content copy (CLS 0.00003). The 19-document local migration copy produced zero patches on its second pass. Temporary verification routes were removed.

For browser mutation checks, Wrangler's local proxy normalizes the `Origin` header and removes the development port. The verified local-only invocation is `bunx wrangler dev --config dist/server/wrangler.json --port 4321 --ip 127.0.0.1 --local-upstream localhost:4321 --upstream-protocol http --var SITE_URL:http://localhost`. Do not copy that `SITE_URL` override into production; production must use its actual public origin. Both unauthenticated mutation routes returned JSON 401 from the browser under this local configuration.

Authenticated Studio acceptance used a temporary Sanity dataset containing the 19 already-public production documents and their referenced assets. The revision-guarded migration committed through the signed-in Studio account; the second remote dry run produced zero patches. Browser checks verified approve/hide, author replies with the actual Sanity identity, saved board movement and visibility, Cortex focus highlighting, searchable session previews, numbered paragraphs and anchored reply counts, draft-only colour/SEO edits, and connected Presentation navigation rendering those drafts. The temporary dataset was deleted afterward; all 19 production content revisions remained unchanged.

The signed-in pass fixed the Studio theme provider, rich session-list rendering and timeline date projection. It also exposed missing visual-editing dependency prebundling and mid-request SSR re-optimization; the Vite configuration now prebundles the browser integration and leaves Astro component entry points to Astro.

Production rollout on 2026-09-28 backed up D1 and exported Sanity with all 17 assets, applied D1 migration `0005_reader_profiles.sql`, and revision-guardedly migrated all 19 content documents. A second production migration pass returned zero patches. Protected backups are retained on the deployment workstation under `~/.local/state/zcarr/backups/20260928/`.

The deployed Worker uses a dedicated write-capable Sanity token, the verified Studio author identity, and a server-only mapping for the owner's verified Google reader identity. Production browser checks completed Google OAuth, posted an approved comment anchored to paragraph 1 with the AUTHOR badge, and verified likes remained at one across repeated requests. The temporary comment was deleted afterward. All six public views, RSS and Studio returned complete successful responses; desktop and 390px mobile rendering and tone-preserving navigation were checked. The authenticated production Studio loaded all 11 rich session previews.

Production verification corrected two integration failures: Better Auth requires an absolute same-origin callback to retain the thread fragment, and legacy `/blog` redirects run in middleware to avoid generated asset rules appending `/index.html` to SSR destinations. Legacy redirects return 301 and preserve query parameters.

## Social previews

`/og/*.png` and `/og/sessions/{slug}.png` are server-rendered endpoints, not build artifacts. The Worker's `BROWSER` binding uses Cloudflare Browser Run and `@cloudflare/puppeteer` to capture the existing Astro templates at 1200×630. The templates reuse the site's self-hosted fonts, seeded dither engine, canonical tones and published Sanity content. Capture waits for fonts, fitted text and painted canvases with reduced motion enabled. `bun run build` does not generate PNGs or install a capture browser.

The generated images cover the site default, Sessions, Timeline, 404, and every published session or tape. Pages emit matching absolute Open Graph, Twitter and JSON-LD image URLs; article metadata includes the session ID, read time, publication date, author and section. Reader `shift`/`tone` parameters do not affect social previews. Studio remains `noindex, nofollow` without a share image, and `/og/render/*` is excluded from indexing and edge HTML caching.

Every image request resolves current published content and hashes the resulting template HTML, including its versioned asset URLs. Matching images are reused from the Workers Cache API for up to 24 hours; changed visible content produces a new cache key immediately, without a rebuild or webhook. The browser receives the exact HTML used for that key. HTTP clients revalidate with a weak ETag; HEAD and unchanged conditional requests do not acquire a browser. New sessions and tapes render their own images on their first request; unknown routes/slugs return 404, never a default-image redirect. Browser Run usage and concurrency are subject to the account's [plan limits](https://developers.cloudflare.com/browser-run/limits/).

## Deployment

The existing GitHub Actions workflow runs lint and build on pushes to `main`, manual dispatch, and every three hours (minute 17 UTC), then deploys with Wrangler. A failed GitHub refresh fails the build, leaving the prior deployment intact rather than publishing fabricated or private activity. `wrangler.jsonc` defines the D1 and KV bindings; Astro emits the Worker deployment configuration under `dist/server`. Apply required D1 migrations and configure runtime secrets before release. Building or running the content migration in dry-run mode does not deploy or mutate production.

`SITE_URL` and `BETTER_AUTH_URL` are set to `https://zcarr.dev` in the Worker configuration. The deployment workflow removes Astro's generated `legacy_env` field, which current Wrangler no longer accepts, and retains the existing Durable Object migration history before deploying. Existing Worker secrets are preserved.

## License

MIT
