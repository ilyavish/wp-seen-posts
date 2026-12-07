<?php
/**
 * Plugin Name:       WP Seen Posts
 * Plugin URI:        https://github.com/ilyavish/wp-seen-posts
 * Description:       Tracks Seen posts, anonymous public counters, Top Seen rankings, and first-party views/visitors analytics.
 * Version:           1.6.15
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            holdmyvodka.com
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       wp-seen-posts
 */

namespace HoldMyVodka\SeenPosts;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

const VERSION = '1.6.15';
const OPTION  = 'wp_seen_posts_selectors';
const HOME_INDEX_TRANSIENT = 'wp_seen_posts_home_index_v1';

require_once __DIR__ . '/includes/class-settings.php';
require_once __DIR__ . '/includes/class-public-counts.php';
require_once __DIR__ . '/includes/class-gamification.php';
require_once __DIR__ . '/includes/class-analytics.php';
require_once __DIR__ . '/includes/functions.php';
require_once __DIR__ . '/includes/saved-posts.php';

/** Load and register the widget only after WordPress initializes its widget API. */
function register_top_seen_widget(): void {
	require_once __DIR__ . '/includes/class-top-seen-widget.php';
	Top_Seen_Widget::register();
}
add_action( 'widgets_init', __NAMESPACE__ . '\\register_top_seen_widget' );

/** Load the small widget stylesheet only when a Top Seen widget is active. */
function enqueue_widget_assets(): void {
	if ( is_admin() || ! is_active_widget( false, false, Top_Seen_Widget::ID_BASE, true ) ) {
		return;
	}

	wp_enqueue_script( 'wp-seen-posts-top-widget', plugins_url( 'assets/js/top-widget.js', __FILE__ ), array(), VERSION, true );
	wp_add_inline_script( 'wp-seen-posts-top-widget', 'window.wpSeenTopConfig = ' . wp_json_encode( array( 'endpoint' => rest_url( 'wp-seen-posts/v1/top' ) ) ) . ';', 'before' );
	wp_enqueue_style(
		'wp-seen-posts-top-widget',
		plugins_url( 'assets/css/top-seen-widget.css', __FILE__ ),
		array(),
		VERSION
	);
}
add_action( 'wp_enqueue_scripts', __NAMESPACE__ . '\\enqueue_widget_assets' );

/**
 * Whether Seen Posts should enhance this front-end request.
 */
function is_supported_view(): bool {
	$supported = ! is_admin() && ( is_home() || is_archive() || is_search() );

	/**
	 * Filters whether Seen Posts assets are loaded for the current request.
	 *
	 * @param bool $supported Whether the current request is a feed-like view.
	 */
	return (bool) apply_filters( 'wp_seen_posts_is_supported_view', $supported );
}

/**
 * Whether this request is an individual blog post that should be recorded as Seen.
 */
function is_trackable_single_post(): bool {
	$track = ! is_admin() && is_singular( 'post' );

	/** Filters whether individual blog posts are recorded in Seen history. */
	return $track && (bool) apply_filters( 'wp_seen_posts_track_single_posts', $track );
}

/**
 * Return the filtered local history limits used by feed and single-post tracking.
 *
 * @return array{max_entries:int,retention_days:int}
 */
function history_limits(): array {
	$max_entries    = defined( 'WP_SEEN_POSTS_MAX_ENTRIES' ) ? (int) WP_SEEN_POSTS_MAX_ENTRIES : 3000;
	$retention_days = defined( 'WP_SEEN_POSTS_RETENTION_DAYS' ) ? (int) WP_SEEN_POSTS_RETENTION_DAYS : 365;

	/** Filters the maximum number of locally stored post IDs. */
	$max_entries = (int) apply_filters( 'wp_seen_posts_max_entries', $max_entries );
	/** Filters the local Seen history retention period in days. */
	$retention_days = (int) apply_filters( 'wp_seen_posts_retention_days', $retention_days );

	return array(
		'max_entries'    => max( 1, $max_entries ),
		'retention_days' => max( 1, $retention_days ),
	);
}

/** Return a locally bundled, versioned badge URL for long-lived browser caching. */
function badge_asset_url( string $filename ): string {
	return add_query_arg(
		'ver',
		VERSION,
		plugins_url( 'assets/images/badges/' . ltrim( $filename, '/' ), __FILE__ )
	);
}

/**
 * Return the lightweight local milestone artwork and thresholds.
 *
 * @return array<int,array<string,mixed>>
 */
function achievement_badge_definitions(): array {
	$badges = array(
		array(
			'key'         => 'beer',
			'type'        => 'seen_count',
			'threshold'   => 5,
			'label'       => __( 'Beer badge', 'wp-seen-posts' ),
			'requirement' => __( 'See 5 posts', 'wp-seen-posts' ),
			'description' => __( 'You earned the Beer badge for seeing 5 posts.', 'wp-seen-posts' ),
			'locked_description' => __( 'Locked. See 5 posts to unlock the Beer badge.', 'wp-seen-posts' ),
			'alt'         => __( 'Cute beer badge earned after 5 Seen posts', 'wp-seen-posts' ),
			'url'         => badge_asset_url( 'beer.png' ),
		),
		array(
			'key'         => 'vodka',
			'type'        => 'seen_count',
			'threshold'   => 10,
			'label'       => __( 'Vodka badge', 'wp-seen-posts' ),
			'requirement' => __( 'See 10 posts', 'wp-seen-posts' ),
			'description' => __( 'You earned the Vodka badge for seeing 10 posts.', 'wp-seen-posts' ),
			'locked_description' => __( 'Locked. See 10 posts to unlock the Vodka badge.', 'wp-seen-posts' ),
			'alt'         => __( 'Vodka bottle badge earned after 10 Seen posts', 'wp-seen-posts' ),
			'url'         => badge_asset_url( 'vodka.png' ),
		),
		array(
			'key'         => 'gopnik',
			'type'        => 'seen_count',
			'threshold'   => 50,
			'label'       => __( 'Gopnik badge', 'wp-seen-posts' ),
			'requirement' => __( 'See 50 posts', 'wp-seen-posts' ),
			'description' => __( 'You earned the Gopnik badge for seeing 50 posts.', 'wp-seen-posts' ),
			'locked_description' => __( 'Locked. See 50 posts to unlock the Gopnik badge.', 'wp-seen-posts' ),
			'alt'         => __( 'Gopnik character badge earned after 50 Seen posts', 'wp-seen-posts' ),
			'url'         => badge_asset_url( 'gopnik.png' ),
		),
		array(
			'key'         => 'bmw',
			'type'        => 'seen_count',
			'threshold'   => 100,
			'label'       => __( 'Black BMW badge', 'wp-seen-posts' ),
			'requirement' => __( 'See 100 posts', 'wp-seen-posts' ),
			'description' => __( 'You earned the Black BMW badge for seeing 100 posts.', 'wp-seen-posts' ),
			'locked_description' => __( 'Locked. See 100 posts to unlock the Black BMW badge.', 'wp-seen-posts' ),
			'alt'         => __( 'Black BMW badge earned after 100 Seen posts', 'wp-seen-posts' ),
			'url'         => badge_asset_url( 'bmw.png' ),
		),
	);

	if ( Settings::zapoi_enabled() ) {
		$badges[] = array(
			'key'         => 'zapoi',
			'type'        => 'streak',
			'threshold'   => 4,
			'label'       => __( 'Zapoi badge', 'wp-seen-posts' ),
			'requirement' => __( '4-Day Vodka Streak', 'wp-seen-posts' ),
			'description' => __( 'Four days straight. This is officially a zapoi.', 'wp-seen-posts' ),
			'locked_description' => __( 'Locked. Complete a 4-day reading streak to unlock the Zapoi badge.', 'wp-seen-posts' ),
			'alt'         => __( 'Zapoi badge earned for a four-day reading streak', 'wp-seen-posts' ),
			'url'         => badge_asset_url( 'zapoi.png' ),
		);
	}

	$badges[] = array(
		'key' => 'state_approved', 'type' => 'like_count', 'threshold' => 5,
		'label' => __( 'State Approved', 'wp-seen-posts' ),
		'requirement' => __( 'Like 5 different posts', 'wp-seen-posts' ),
		'description' => __( 'The committee approves! You liked 5 posts.', 'wp-seen-posts' ),
		'locked_description' => __( 'Locked. Like 5 different posts to unlock State Approved.', 'wp-seen-posts' ),
		'alt' => __( 'Pixel red star with golden wheat and a thumbs-up', 'wp-seen-posts' ),
		'url' => badge_asset_url( 'hmv_soviet_star_badge_64.png' ),
	);

	/** Filters all Seen achievement badge definitions, including streak badges. */
	$badges = apply_filters( 'wp_seen_posts_achievement_badges', $badges );
	if ( ! is_array( $badges ) ) {
		return array();
	}

	/* Barsetka was permanently retired in 1.3.1. Do not let stale extension
	 * data reintroduce a sixth badge into the shelf or unlock pipeline. */
	return array_values(
		array_filter(
			$badges,
			static function ( $badge ): bool {
				return ! is_array( $badge ) || 'barsetka' !== sanitize_key( (string) ( $badge['key'] ?? '' ) );
			}
		)
	);
}

/** Return badge definitions enriched from the cached aggregate rarity map. */
function achievement_badges(): array {
	$badges   = achievement_badge_definitions();
	$rarities = Gamification::rarities_for_badges( wp_list_pluck( $badges, 'key' ) );
	foreach ( $badges as &$badge ) {
		$key             = isset( $badge['key'] ) ? sanitize_key( $badge['key'] ) : '';
		$badge['rarity'] = $key && isset( $rarities[ $key ] ) ? $rarities[ $key ] : '';
	}
	unset( $badge );
	return $badges;
}

/** Discover the always-visible roadmap images before footer JavaScript builds the shelf. */
function preload_badge_assets(): void {
	if ( ! is_supported_view() && ! is_trackable_single_post() ) {
		return;
	}

	foreach ( achievement_badges() as $badge ) {
		printf(
			'<link rel="preload" as="image" href="%s">' . "\n",
			esc_url( $badge['url'] )
		);
	}
}
add_action( 'wp_head', __NAMESPACE__ . '\\preload_badge_assets', 2 );

/** Return the small browser-side streak configuration. */
function gamification_script_config(): array {
	return array(
		'enabled'          => Settings::streaks_enabled(),
		'showProgress'     => Settings::streak_progress_enabled(),
		'zapoiEnabled'     => Settings::zapoi_enabled(),
		'dailyRequirement' => Settings::streak_daily_requirement(),
		'storageKey'       => 'wp_seen_posts_gamification_v1',
		'votingEndpoint'   => admin_url( 'admin-ajax.php?action=hmv_vote_progress' ),
		'endpoint'         => Settings::rarity_enabled() ? rest_url( Gamification::REST_NAMESPACE . Gamification::REST_ROUTE ) : '',
		'siteTimeZone'     => wp_timezone_string(),
		'siteUtcOffset'    => current_datetime()->getOffset(),
		'serverDate'       => current_time( 'Y-m-d' ),
		'badges'           => achievement_badges(),
		'i18n'             => array(
			'streak'        => __( '🔥 %d-day vodka streak', 'wp-seen-posts' ),
			'progress'      => __( '🔥 %1$d / %2$d posts to keep your streak', 'wp-seen-posts' ),
			'progressStart' => __( '🔥 %1$d / %2$d posts toward a vodka streak', 'wp-seen-posts' ),
		),
	);
}

/** Enqueue streak state once; shortcode-only pages use the same lightweight file. */
function enqueue_gamification_assets(): void {
	static $configured = false;

	if ( is_admin() ) {
		return;
	}
	wp_enqueue_style( 'wp-seen-posts', plugins_url( 'assets/css/seen-posts.css', __FILE__ ), array(), VERSION );
	wp_enqueue_script( 'wp-seen-posts-gamification', plugins_url( 'assets/js/gamification.js', __FILE__ ), array(), VERSION, true );
	if ( ! $configured ) {
		wp_add_inline_script(
			'wp-seen-posts-gamification',
			'window.wpSeenGamificationConfig = ' . wp_json_encode( gamification_script_config() ) . ';',
			'before'
		);
		$configured = true;
	}
}

/**
 * Return a short-lived public ID index for the standard posts home.
 *
 * The browser compares these public IDs with local Seen history; history is
 * never sent back to WordPress. Client-side validation prevents this index
 * from skipping pages if a theme or query filter produces a different order.
 *
 * @return array<int,int>
 */
function home_post_index( $query, int $max_pages ): array {
	if ( ! is_home() || ! $query instanceof \WP_Query ) {
		return array();
	}

	$cached = get_transient( HOME_INDEX_TRANSIENT );
	if ( is_array( $cached ) ) {
		return array_values( array_map( 'intval', $cached ) );
	}

	$page_size = max( 1, (int) $query->get( 'posts_per_page' ) );
	$limit     = min( 500, max( $page_size, $page_size * max( 1, $max_pages ) ) );
	$args      = $query->query_vars;
	unset( $args['offset'] );
	$args['fields']                 = 'ids';
	$args['posts_per_page']         = $limit;
	$args['paged']                  = 1;
	$args['page']                   = 1;
	$args['nopaging']               = false;
	$args['no_found_rows']          = true;
	$args['update_post_meta_cache'] = false;
	$args['update_post_term_cache'] = false;

	$index_query = new \WP_Query( $args );
	$ids         = array();
	foreach ( (array) $index_query->posts as $indexed_post ) {
		$post_id = is_object( $indexed_post ) && isset( $indexed_post->ID ) ? (int) $indexed_post->ID : (int) $indexed_post;
		if ( $post_id > 0 ) {
			$ids[] = $post_id;
		}
	}
	set_transient( HOME_INDEX_TRANSIENT, $ids, 5 * MINUTE_IN_SECONDS );
	return $ids;
}

/** Invalidate the public home index when post membership or stickies change. */
function clear_home_post_index(): void {
	delete_transient( HOME_INDEX_TRANSIENT );
}
add_action( 'save_post_post', __NAMESPACE__ . '\\clear_home_post_index', 10, 0 );
add_action( 'deleted_post', __NAMESPACE__ . '\\clear_home_post_index', 10, 0 );
add_action( 'update_option_sticky_posts', __NAMESPACE__ . '\\clear_home_post_index', 10, 0 );

/** Return the public posts rendered by the current archive request. */
function current_archive_post_ids(): array {
	global $wp_query;

	if ( ! is_supported_view() || ! $wp_query instanceof \WP_Query ) {
		return array();
	}

	return array_values(
		array_filter(
			array_map(
				static function ( $post ): int {
					return is_object( $post ) && isset( $post->ID ) ? (int) $post->ID : (int) $post;
				},
				(array) $wp_query->posts
			)
		)
	);
}

/**
 * Expose current public archive membership without requiring a second DOM parse.
 *
 * The value contains only already-public post IDs and is identical for every visitor,
 * so it is safe for anonymous page caches. The browser still keeps Seen history local.
 */
function send_archive_post_ids_header(): void {
	if ( headers_sent() ) {
		return;
	}

	$post_ids = current_archive_post_ids();
	if ( $post_ids ) {
		header( 'X-WP-Seen-Post-Ids: ' . implode( ',', $post_ids ) );
	}
}
add_action( 'template_redirect', __NAMESPACE__ . '\\send_archive_post_ids_header', 0 );

/** Preserve archive membership inside static HTML caches that omit custom headers. */
function print_archive_post_ids_meta(): void {
	$post_ids = current_archive_post_ids();
	if ( $post_ids ) {
		printf( '<meta name="wp-seen-post-ids" content="%s">' . "\n", esc_attr( implode( ',', $post_ids ) ) );
	}
}
add_action( 'wp_head', __NAMESPACE__ . '\\print_archive_post_ids_meta', 3 );

/** Print the staged unseen bootstrap before render-blocking stylesheets. */
function print_early_unseen_bootstrap(): void {
	$bootstrap = $GLOBALS['wp_seen_posts_early_bootstrap'] ?? null;
	if ( ! is_array( $bootstrap ) || ! isset( $bootstrap['config'], $bootstrap['script'] ) ) {
		return;
	}

	unset( $GLOBALS['wp_seen_posts_early_bootstrap'] );
	wp_print_inline_script_tag(
		'window.wpSeenPostsEarlyConfig = ' . wp_json_encode( $bootstrap['config'] ) . ';' . "\n" . $bootstrap['script'],
		array( 'id' => 'wp-seen-posts-early-bootstrap' )
	);
}
add_action( 'wp_head', __NAMESPACE__ . '\\print_early_unseen_bootstrap', 2 );

/**
 * Enqueue the dependency-free feed enhancement.
 */
function enqueue_assets(): void {
	global $wp_query;

	$feed_view   = is_supported_view();
	$single_view = is_trackable_single_post();

	if ( ! $feed_view && ! $single_view ) {
		return;
	}

	$limits = history_limits();
	$theme = wp_get_theme();
	$style = strtolower( (string) $theme->get_stylesheet() );
	$is_holdmyvodka = 'holdmyvodka-p2' === $style;
	$initial_counts = $feed_view && isset( $wp_query->posts )
		? Public_Counts::counts_for_posts( (array) $wp_query->posts )
		: array();

	wp_enqueue_style(
		'wp-seen-posts',
		plugins_url( 'assets/css/seen-posts.css', __FILE__ ),
		array(),
		VERSION
	);
	enqueue_gamification_assets();

	wp_enqueue_script(
		'wp-seen-posts-public-counts',
		plugins_url( 'assets/js/public-counts.js', __FILE__ ),
		array(),
		VERSION,
		true
	);
	wp_add_inline_script(
		'wp-seen-posts-public-counts',
		'window.wpSeenPublicCountsConfig = ' . wp_json_encode(
			array(
				'endpoint'           => rest_url( Public_Counts::REST_NAMESPACE . Public_Counts::REST_ROUTE ),
				'readEndpoint'       => rest_url( Public_Counts::REST_NAMESPACE . Public_Counts::REST_READ_ROUTE ),
				'maxBatchSize'       => Public_Counts::MAX_BATCH_SIZE,
				'batchDelay'         => 100,
				'initialCounts'      => (object) $initial_counts,
				'weeklyHotPostIds'   => Public_Counts::weekly_hot_post_ids(),
				'ledgerStorageKey'   => 'wp_seen_posts_counted_v1',
				'historyStorageKey'  => 'wp_seen_posts_v1',
				'labelSingular'      => __( 'Seen by %s visitor', 'wp-seen-posts' ),
				'labelPlural'        => __( 'Seen by %s visitors', 'wp-seen-posts' ),
				'personalSeen'       => _x( 'Seen', 'personal post state', 'wp-seen-posts' ),
				'personalUnseen'     => _x( 'Unseen', 'personal post state', 'wp-seen-posts' ),
				'loadingLabel'       => __( 'Loading Seen count', 'wp-seen-posts' ),
				'weeklyHotLabel'     => __( 'Hot this week', 'wp-seen-posts' ),
			)
		) . ';',
		'before'
	);

	if ( $single_view ) {
		$config = array(
			'postId'        => get_queried_object_id(),
			'storageKey'    => 'wp_seen_posts_v1',
			'dwellTime'     => $is_holdmyvodka ? 0 : 1000,
			'early'         => $is_holdmyvodka,
			'maxEntries'    => $limits['max_entries'],
			'retentionDays' => $limits['retention_days'],
			'badges'        => achievement_badges(),
			'i18n'          => array(
				'achievementUnlocked' => __( 'Achievement unlocked!', 'wp-seen-posts' ),
			),
		);
		$inline_config = 'window.wpSeenSinglePostConfig = ' . wp_json_encode( $config ) . ';';
		$early_tracker = $is_holdmyvodka ? file_get_contents( __DIR__ . '/assets/js/single-post.js' ) : false;

		if ( false !== $early_tracker ) {
			// Persist the visit before assets or an early Back navigation can delay it.
			add_action(
				'wp_head',
				static function () use ( $inline_config, $early_tracker ): void {
					wp_print_inline_script_tag(
						$inline_config . "\n" . $early_tracker,
						array( 'id' => 'wp-seen-posts-single-early' )
					);
				},
				2
			);
			return;
		}

		wp_enqueue_script(
			'wp-seen-posts-single',
			plugins_url( 'assets/js/single-post.js', __FILE__ ),
			array( 'wp-seen-posts-public-counts', 'wp-seen-posts-gamification' ),
			VERSION,
			true
		);
		wp_add_inline_script( 'wp-seen-posts-single', $inline_config, 'before' );
		return;
	}

	$template = strtolower( (string) $theme->get_template() );
	$theme_id = 'generic';

	if ( 'p2' === $template || 'p2' === $style ) {
		$theme_id = 'p2';
	} elseif ( 'p2-resurrected' === $template || 'p2-resurrected' === $style ) {
		$theme_id = 'p2-resurrected';
	}

	// Use single-post history and optional visibility filtering on Hold My Vodka.
	$visit_visibility = $is_holdmyvodka ? ( is_search() ? 'show' : 'filter' ) : '';
	$current_page   = max( 1, (int) get_query_var( 'paged' ) );
	$max_pages      = isset( $wp_query->max_num_pages ) ? max( 1, (int) $wp_query->max_num_pages ) : 1;
	$has_more_pages = $current_page < $max_pages;
	$home_post_index = ! $visit_visibility && is_home() ? home_post_index( $wp_query, $max_pages ) : array();
	$initial_post_ids = array_values(
		array_filter(
			array_map(
				static function ( $post ): int {
					return is_object( $post ) && isset( $post->ID ) ? (int) $post->ID : (int) $post;
				},
				(array) $wp_query->posts
			)
		)
	);
	$next_page_url = $has_more_pages ? get_next_posts_page_link( $max_pages ) : '';

	wp_enqueue_script(
		'wp-seen-posts-adapters',
		plugins_url( 'assets/js/adapters.js', __FILE__ ),
		array(),
		VERSION,
		true
	);

	wp_enqueue_script(
		'wp-seen-posts',
		plugins_url( 'assets/js/seen-posts.js', __FILE__ ),
		array( 'wp-seen-posts-adapters', 'wp-seen-posts-public-counts', 'wp-seen-posts-gamification' ),
		VERSION,
		true
	);

	$config = array(
		'theme'                       => $theme_id,
		'visitVisibility'             => $visit_visibility,
		'selectors'                   => Settings::get_selectors(),
		'storageKey'                  => 'wp_seen_posts_v1',
		'archiveStartUrl'             => get_pagenum_link( 1, false ),
		'threshold'                   => 0.5,
		'dwellTime'                   => 1000,
		'reloadPreviewCount'          => 0,
		'loadingMessageDelay'         => 400,
		'previewLoadingDelay'         => 0,
		'unseenPrefetchPageLimit'     => 6,
		'unseenPrefetchConcurrency'   => 6,
		'unseenBatchSize'             => 5,
		'unseenMaxBatchSize'          => 12,
		'unseenViewportRatio'         => 0.9,
		'unseenSearchPageLimit'       => 8,
		'restPostIndexUrl'            => ! $visit_visibility && is_home() ? rest_url( 'wp/v2/posts' ) : '',
		'homePostIndex'               => $home_post_index,
		'maxPages'                    => $max_pages,
		'hasMorePages'                => $has_more_pages,
		'maxEntries'                  => $limits['max_entries'],
		'retentionDays'               => $limits['retention_days'],
		'badges'                      => achievement_badges(),
		'i18n'                        => array(
			'showSeen'       => __( 'Show seen', 'wp-seen-posts' ),
			'hideSeen'       => __( 'Hide seen', 'wp-seen-posts' ),
			'hideVisited'    => __( 'Hide visited', 'wp-seen-posts' ),
			'showVisited'    => __( 'Show visited', 'wp-seen-posts' ),
			'openPost'       => __( 'Open post', 'wp-seen-posts' ),
			'noVisitedHere'  => __( 'No visited posts here yet. Scroll through the feed to record visits.', 'wp-seen-posts' ),
			'visitStorageUnavailable' => __( 'This browser isn’t saving visit history. Posts will stay visible.', 'wp-seen-posts' ),
			'onePostHidden'  => __( '1 visited post hidden', 'wp-seen-posts' ),
			'visitedMarker'  => __( 'Visited', 'wp-seen-posts' ),
			'hideNewlyViewed' => __( 'Hide newly viewed (%d)', 'wp-seen-posts' ),
			'newlyViewedReady' => __( 'Newly viewed posts are ready to hide.', 'wp-seen-posts' ),
			'postsHidden'    => __( '%d visited posts hidden', 'wp-seen-posts' ),
			'visitedLoaded'  => __( 'You’ve visited all the posts loaded so far.', 'wp-seen-posts' ),
			'visitedAll'     => __( 'You’re all caught up. You’ve visited every post here.', 'wp-seen-posts' ),
			'openingSeen'    => __( 'Opening seen posts…', 'wp-seen-posts' ),
			'reset'          => __( 'Reset seen history', 'wp-seen-posts' ),
			'confirmReset'   => __( 'Reset your Seen history and mark the loaded posts as unseen?', 'wp-seen-posts' ),
			'loadingUnseen'  => __( 'Loading unseen posts…', 'wp-seen-posts' ),
			'findingUnseen'  => __( 'Finding unseen posts…', 'wp-seen-posts' ),
			'foundOneUnseenLoading' => __( '1 unseen post found — loading more…', 'wp-seen-posts' ),
			'foundUnseenLoading' => __( '%d unseen posts found — loading more…', 'wp-seen-posts' ),
			'previouslySeen' => __( 'Previously seen', 'wp-seen-posts' ),
			'noUnseenPage'   => __( 'No unseen posts on this page.', 'wp-seen-posts' ),
			'caughtUp'       => __( "You're all caught up.", 'wp-seen-posts' ),
			'achievements'   => __( 'Your badges', 'wp-seen-posts' ),
			'badgeHint'      => __( 'Tap a badge to see how it unlocks.', 'wp-seen-posts' ),
			'badgeLocked'    => __( 'Locked. See %1$d posts to unlock %2$s.', 'wp-seen-posts' ),
			'achievementUnlocked' => __( 'Achievement unlocked!', 'wp-seen-posts' ),
		),
	);

	/** Filters the public JavaScript configuration. */
	$config = apply_filters( 'wp_seen_posts_script_config', $config );
	$storage_key = isset( $config['storageKey'] ) && is_string( $config['storageKey'] ) ? $config['storageKey'] : 'wp_seen_posts_v1';
	$preview_count = isset( $config['reloadPreviewCount'] ) ? max( 0, (int) $config['reloadPreviewCount'] ) : 0;
	$preview_selector = in_array( $theme_id, array( 'p2', 'p2-resurrected' ), true )
		? '#postlist > li.post'
		: '.wp-block-post-template > .wp-block-post';

	$early_script = 'show' === $visit_visibility ? false : file_get_contents( __DIR__ . '/assets/js/early-hide.js' );
	if ( false !== $early_script ) {
		$GLOBALS['wp_seen_posts_early_bootstrap'] = array(
			'config' => array(
				'storageKey'          => $storage_key,
				'visitVisibility'     => $visit_visibility,
				'previewCount'        => $preview_count,
				'previouslySeenLabel' => isset( $config['i18n']['previouslySeen'] ) ? (string) $config['i18n']['previouslySeen'] : __( 'Previously seen', 'wp-seen-posts' ),
				'previewSelector'     => $preview_selector,
				'maxEntries'          => $limits['max_entries'],
				'retentionDays'       => $limits['retention_days'],
				'initialPostIds'      => $initial_post_ids,
				'homePostIndex'       => $home_post_index,
				'currentPage'         => $current_page,
				'maxPages'            => $max_pages,
				'nextPageUrl'         => $next_page_url,
			),
			'script' => $early_script,
		);
	}

	wp_add_inline_script(
		'wp-seen-posts',
		'window.wpSeenPostsConfig = ' . wp_json_encode( $config ) . ';',
		'before'
	);
}
add_action( 'wp_enqueue_scripts', __NAMESPACE__ . '\\enqueue_assets', 110 );

/** Load translations and the small settings screen. */
function bootstrap(): void {
	load_plugin_textdomain( 'wp-seen-posts', false, dirname( plugin_basename( __FILE__ ) ) . '/languages' );
	Public_Counts::maybe_upgrade_schema();
	Public_Counts::init();
	Gamification::maybe_upgrade_schema();
	Gamification::init();
	Analytics::maybe_upgrade_schema();
	Analytics::init();
	add_shortcode( 'seen_unseen_streak', __NAMESPACE__ . '\\streak_shortcode' );
	add_shortcode( 'wp_seen_posts_streak', __NAMESPACE__ . '\\streak_shortcode' );

	if ( is_admin() ) {
		Settings::init();
	}
}
add_action( 'plugins_loaded', __NAMESPACE__ . '\\bootstrap' );

/** Create the aggregate counter schema when the plugin is activated. */
function activate(): void {
	Public_Counts::install_schema();
	Gamification::install_schema();
	Analytics::install_schema();
}
register_activation_hook( __FILE__, __NAMESPACE__ . '\\activate' );

/** Remove the maintenance schedule while the plugin is inactive. */
function deactivate(): void {
	Public_Counts::unschedule_cleanup();
	Analytics::unschedule_cleanup();
}
register_deactivation_hook( __FILE__, __NAMESPACE__ . '\\deactivate' );
