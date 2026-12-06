# WP Seen Posts

A lightweight WordPress plugin that gives archive feeds local Seen/Unseen state. It is built for P2 first, works with conservative standard WordPress markup, and integrates with the separate [WP Progressive Infinite Scroll](https://github.com/ilyavish/wp-progressive-infinite-scroll) plugin through its existing `wpFeedPostsAdded` event.

## Behavior

- A card becomes Seen after at least 50% is visible for 1,000 ms while the tab is visible.
- For a post taller than the viewport, half of the viewport qualifies so long posts remain usable on phones and tablets.
- A post that becomes Seen stays visible for the rest of the current page session, preventing scroll-time layout shifts.
- Closing Show seen hides only posts that are already Seen at that moment; newly loaded posts remain stable until another Hide tap or page reload.
- Seen/hidden totals use constant-time counters, and storage writes are coalesced and merged with newer tab history so large feeds remain responsive without losing direct-post visits.
- Reloads reuse the early bootstrap's parsed history and perform no synchronous no-change localStorage write.
- A tiny head bootstrap validates retention and size limits before pre-hiding stored Seen cards during parsing, preventing both a full-feed flash and transient hiding from expired history.
- On an all-Seen P2 or Query Loop page, that same bootstrap keeps the two-card preview visible before footer scripts run.
- A compact caught-up status appears only after pagination is genuinely exhausted; the toolbar remains the single reveal control.
- On the standard posts home, a small cached public post-ID index is embedded with the page and locates the first archive page that can contain an Unseen post. The head bootstrap starts that exact page request immediately, then the full engine reuses its response. The index must exactly match the currently rendered page before any page is skipped; WordPress REST refreshes it only as a safe fallback.
- Seen history stays in the browser: the index contains only public post IDs, and the feed does not transmit personal history. Opening the collection panel sends selected IDs to a read-only metadata endpoint; it stores no personal collections.
- On other archives or whenever index validation fails, up to six same-origin archive pages are warmed in one bounded parallel batch; the companion loader still parses and inserts them in exact order until unseen content or the true end is reached.
- Failed or unsupported warm-up requests fall back to the companion loader's normal fetch, and no warm-up runs while an Unseen card is already available.
- Automatic unseen discovery observes temporarily disabled infinite-scroll controls and resumes as soon as the loader settles, rather than stopping between pages.
- During automatic discovery, one fixed “Finding unseen posts…” status replaces the companion loader's flashing Load More and intermediate status text; a prominent loader failure still restores its manual Continue fallback.
- If a reload would otherwise contain no visible cards, two recent Seen cards remain as a stable preview while unseen pages load, avoiding both blank waits and live removal.
- If background search behind the stable preview takes longer than 1,500 ms, the same compact fixed status appears without changing the feed height; normal warm loads never flash it.
- Each card uses only one bottom-right eye/count: a quiet gray eye means personally Unseen, and the same eye becomes fully opaque when Seen. No duplicate Seen word or post-level badge artwork is rendered.
- The top badge shelf shows five achievements: the 5, 10, 50, and 100-post Beer, Vodka, Gopnik, and Black BMW roadmap plus the optional 4-Day Zapoi streak badge; locked badges are muted in grayscale and earned badges switch to full color.
- Three genuinely new lifetime Seen posts complete one calendar day by default. Consecutive completed site-timezone dates grow a vodka streak, a missed date resets only the current streak, and the longest streak remains local.
- The compact streak chip never displays a misleading zero; it shows either the current streak or optional same-day progress. Use `[seen_unseen_streak]` (alias `[wp_seen_posts_streak]`) or `seen_unseen_get_streak_display()` in a template.
- Completing a four-day streak unlocks Zapoi once with the existing lightweight badge animation and the supplied local artwork.
- Badge tooltips can show a cached “Unlocked by … of readers” rarity line after the configured minimum sample (20 by default).
- Badge images have descriptive alternative text. Desktop hover/focus and mobile taps show a custom explanation below the badge so P2 and Safari cannot clip it above the feed.
- A newly unlocked milestone gets one short badge-pop animation and a compact explanatory toast, with motion disabled when the visitor requests reduced motion.
- Pixel-art badge artwork is bundled locally at a maximum 96 px; the small roadmap images load once at the top and use versioned URLs for reliable long-lived browser caching.
- Feed and single-post pages preload the badge images from the document head, eliminating late discovery on private-window and other cold-cache visits.
- On the next page load, previously Seen cards start hidden and can be revealed; the two-card preview is used only when hiding everything would leave the feed empty.
- Individual blog posts opened directly are recorded after one visible second and show only the eye/count inside the detected metadata row, right-aligned across from Like and pageviews and before newsletters or comments; WordPress pages are never tracked by default.
- Every rendered post includes a small, accessible eye counter for its public lifetime Seen total and personal Seen/Unseen state. It updates immediately at the local Seen transition, then reconciles to the confirmed server total.
- Cached pages show their embedded total immediately, then reconcile all visible counters through one delayed read-only batch so a successful view never appears stuck at an older value after reload.
- If a theme replaces filtered content and strips that markup (including P2 auto Read More cards), the feed restores it from prefetched totals; later infinite-scroll exceptions share one read-only batch that cannot increment analytics.
- A new local Unseen-to-Seen transition queues its post ID for one anonymous batched REST increment; existing local history is never retroactively submitted.
- A separate fixed-size anonymous browser ledger remembers public increments after personal Seen history is reset or pruned. Its encoded storage remains about 22 KB regardless of how many pages are revisited.
- Public count storage uses one lifetime row per post and one daily row per active post/site-local date. Rarity adds one compact salted anonymous-browser hash row and tiny aggregate stat rows; it stores no IP addresses, user agents, referrers, raw identity tokens, or individual view events.
- A separate first-party **Seen Analytics** dashboard counts qualified page views and anonymous visitors for posts, pages, the homepage, category/tag/taxonomy/author/date archives, searches, and 404 routes. It is independent from Seen state and public post counters.
- Analytics sends one small same-origin beacon after 1,000 visible milliseconds, ignores ordinary crawlers and site administrators, respects Do Not Track and Global Privacy Control by default, and suppresses repeat reloads of the same route for 30 minutes.
- Paginated and infinite-scroll entry points aggregate into their parent homepage or archive route, so `/page/2/` does not fragment reports. Search terms are never transmitted or stored.
- Analytics stores only salted anonymous-browser hashes: no IP addresses, raw browser tokens, referrers, or user agents. Exact visitor rows are retained for 45 days, realtime rows for two hours, and daily route aggregates for 400 days, keeping database growth bounded.
- The responsive admin report includes Today, 7-day, and 30-day views, exact unique visitors, views per visitor, live activity, daily bars, top destinations, and page-type totals.
- Analytics starts clean after the 1.4.0 upgrade. Existing public Seen totals are not backfilled because a lifetime unique Seen count cannot be truthfully converted into historical pageviews or archive visitors.
- Daily aggregate buckets are retained for 400 site-local days, supporting Today/Week/Month and year-over-year trend work; one indexed daily cleanup prunes older buckets while permanent lifetime totals remain unchanged.
- The bundled **Top Seen Posts** widget ranks published posts for Today, Last 7 Days, or Last 30 Days with text, image-list, or responsive image-grid layouts. Its visible eye uses the same reconciled lifetime total as the destination article, while a subtle label explains the selected ranking period. Multiple instances can show all three periods at once.
- The widget retains the objective weekly ranking. Its discovery-focused 🔥 marker skips the two newest posts, requires at least five Seen visitors during the week, and marks up to seven older weekly leaders on feeds, archives, and single-post action rows.
- WordPress-replaced fire emoji artwork is normalized to a square 20×20 px box so it stays aligned with the eye across themes and devices.
- Widget rankings use the WordPress site timezone, one indexed aggregate query cached for five minutes, server-rendered links/titles, and no visitor-level data.
- Resetting personal Seen history first commits the fixed-size lifetime ledger, including if reset is tapped before its normal idle migration, so it cannot make a prior visit count twice.
- Anonymous state is stored as `{ postId: unixTimestamp }` in `wp_seen_posts_v1`.
- Public-count deduplication is stored separately as a bounded probabilistic bitmap in `wp_seen_posts_counted_v1`; clearing site data or changing browser/device intentionally starts a new anonymous browser identity.
- History defaults to 365 days and 3,000 IDs. Use `WP_SEEN_POSTS_RETENTION_DAYS`, `WP_SEEN_POSTS_MAX_ENTRIES`, or their matching filters to change the limits.
- The server archive query remains untouched and cacheable. Cached HTML may show a slightly stale count until a visitor's own confirmed increment updates it.
- Full post markup remains server-rendered; hiding is a visitor-side interaction and does not remove content from the HTML response used by search engines.
- Achievement artwork is bundled locally and renders only in the top roadmap and short milestone-unlock toast.
- The visual counter updates before the fixed-size lifetime ledger is encoded and persisted; ledger writes are coalesced and forced on page exit.
- Feed controls retain 44 px touch targets even under P2 Resurrected's more specific button rules.

## Supported markup

- P2 / P2 Resurrected: `#postlist > li.post`, with `prologue-{ID}` or `post-{ID}`.
- Query Loop: one `.wp-block-post-template` containing direct `.wp-block-post` children.
- Classic themes: one unambiguous `.site-main`, `main`, `.posts`, or `.post-list` with direct post cards.
- Manual fallback: Settings > Seen Posts.

## Development

```bash
npm install
npm test
```

## Analytics controls and hooks

Settings > Seen Posts contains the enable switch, visible-time delay, reload-deduplication window, and browser-privacy-signal control. Reports appear under **Seen Analytics** in the WordPress admin menu.

- `wp_seen_posts_analytics_daily_retention_days`
- `wp_seen_posts_analytics_visitor_retention_days`
- `wp_seen_posts_analytics_is_bot`

## Streak and rarity hooks

- `wp_seen_posts_streak_daily_requirement`
- `wp_seen_posts_rarity_minimum_readers`
- `wp_seen_posts_badge_rarity`
- `wp_seen_posts_achievement_badges`
- `wp_seen_posts_badge_unlocked`
- `wp_seen_posts_reader_registered`
- `wp_seen_posts_streak_display`

The browser also dispatches `wpSeenPostsStreakUpdated` and `wpSeenPostsRaritiesUpdated` events.

## Show seen and saved history (1.4.3)

The “Show seen (N)” button counts retained entries in local browser history, including posts absent from the loaded page. It is not a site-wide visitor count or an account-synced history.

Show seen restarts the current archive at page 1, displays both seen and unseen posts, and lets ordinary pagination load every page in order. This restores access to pages skipped by unseen discovery. A one-navigation URL fragment selects this mode and is consumed on startup; it does not change server cache keys. Hide seen restores filtering, and an ordinary reload returns to unseen mode. Saved history is never cleared by either toggle.

## Top Seen refresh (1.4.4)

Active widgets refresh their complete ranked list through a public read-only REST route after page load and every five minutes while visible. Identical widget requests are shared. Ranking results retain the existing five-minute server cache; displayed counts remain lifetime totals. A failed refresh leaves the current list intact. Clear the full-page cache once after installing so pages include the refresh script and widget wrapper.

Weekly fire is intentionally rarer than the Top Seen list. A post becomes eligible after 24 hours and five weekly Seen events, must reach at least half the eligible weekly leader's total, and must be the strongest qualifying post from its publication date. At most three posts receive fire. The weekly widget retains its objective ranked list and lifetime eye totals, adds fire only to qualified entries, and sends the authoritative fire set to cached feed counters during its live refresh.

## Unseen viewport discovery (1.4.7)

When a returning reader's current archive page contains only Seen posts, discovery stays in one automatic run until roughly one viewport of Unseen content is ready, the feed ends, a loader fallback is required, or the eight-page safety limit is reached. The status remains visible for the entire run and reports partial results while additional pages load. Indexed jumps validate fetched archive HTML against current browser history, skip stale all-Seen cache pages, and prewarm the following page when the target result is sparse. One clearly labelled Previously seen card prevents a blank initial feed without presenting old content as new. Later Load More requests also continue automatically across Seen-only archive pages, so one user action produces new visible content instead of returning the same button.

### Large-history fetch path (1.4.9)

Since 1.4.10, the default returning feed hides all previously Seen cards, including the old preview. Discovery starts immediately, with a compact reserved area and a 400 ms delay before loading text appears. Partial results remain visible during discovery; exhaustion shows the caught-up message. The legacy preview setting remains available to integrations that explicitly enable it.

Since 1.4.11, Show/Hide Seen switches in place when the archive has no missing pages. Showing Seen after an indexed jump or a directly opened paginated archive still restarts at the archive beginning to recover omitted posts. In that case, loaded posts are revealed immediately and the button reads “Opening seen posts…” while navigation begins. This is not a background download of all history. Hiding Seen remains local; neither toggle itself registers public views. Server page-cache configuration is independent of this plugin release.

The exact indexed target request now begins in the early head bootstrap, ahead of ordinary render-blocking styles, with high fetch priority. Public archive responses expose only their already-public post IDs in `X-WP-Seen-Post-Ids` and a tiny cached HTML metadata tag; a matching warmed response bypasses the extra validation DOM parse, while missing or stale metadata retains the safe full-document fallback. Private Seen history remains browser-local. Browser-only diagnostics are available in `window.WPSeenPostsTiming` and as `wp-seen-posts:*` Performance marks; they are never sent to WordPress.

## Saved Posts (1.5.0)

A third toolbar button opens a private, browser-local panel with Saved, Seen and Unseen tabs. Confirmed WP ULike post votes add/remove saved IDs, using the existing anonymous visitor token. Seen reset does not clear saved likes. Single posts also offer the panel.

No WP ULike files are modified, no Pro license or login is required, and no private collection is stored on the server. Public metadata is fetched in pages of 20 only when the panel opens. Browser storage is required for persistence; clearing it resets this collection. Old guest votes are not imported by IP because an IP can represent multiple visitors. Tracking begins after installation.

Tested with WP ULike 5.2.4 native successful CounterUpdated events, including successful like/unlike, failed votes, reload persistence, independent seen reset, pagination, keyboard tabs, and a 390px mobile layout.

## 1.5.1

- Rename Saved Posts to Liked Posts while preserving existing visitor IDs and collections.
- Replace the modal/tabs with an inline native P2 feed, fetched five posts at a time on demand.
- Back to feed restores the original cards without reloading. Seen filters/history remain independent.
- Confirmed unlikes remove cards immediately. Existing Read more expansion and nearby video warming work in the liked feed.
- Public rendering excludes drafts, private posts, and password-protected content; responses are never publicly cached.

## 1.5.2

Restore the public eye/view counter on liked-feed excerpts using the existing counter service. Place it outside expandable content so Read more retains it. Preserve independent personal Seen state and batch count reads.

## 1.5.3

Show tapped badge descriptions outside the mobile scrolling shelf to avoid clipping. Re-tapping, tapping outside, or Escape dismisses the explanation. Desktop hover remains unchanged; no added requests or dependencies.
