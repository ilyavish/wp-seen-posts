<?php
/**
 * Top Seen Posts sidebar widget.
 *
 * @package WP_Seen_Posts
 */

namespace HoldMyVodka\SeenPosts;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** Displays posts ranked by this plugin's anonymous daily Seen aggregates. */
final class Top_Seen_Widget extends \WP_Widget {
	public const ID_BASE       = 'wp_seen_posts_top';
	public const DEFAULT_LIMIT = 5;
	public const MAX_LIMIT     = 10;

	/** Configure the legacy widget, which also appears in the block Widgets screen. */
	public function __construct() {
		parent::__construct(
			self::ID_BASE,
			__( 'Top Seen Posts', 'wp-seen-posts' ),
			array(
				'classname'                   => 'widget_wp_seen_posts_top',
				'description'                 => __( 'Popular posts ranked by this plugin’s anonymous Seen analytics.', 'wp-seen-posts' ),
				'customize_selective_refresh' => true,
			)
		);
	}

	/** Register the widget with WordPress. */
	public static function register(): void {
		register_widget( __CLASS__ );
		add_action( 'rest_api_init', array( __CLASS__, 'register_routes' ) );
	}

	/** Render one configured widget instance. */
	public static function register_routes(): void {
		register_rest_route( Public_Counts::REST_NAMESPACE, '/top', array(
			'methods' => 'GET',
			'permission_callback' => '__return_true',
			'callback' => array( __CLASS__, 'refresh' ),
			'args' => array(
				'period' => array( 'type' => 'string', 'enum' => array( 'today', 'week', 'month' ), 'default' => 'week' ),
				'limit' => array( 'type' => 'integer', 'minimum' => 1, 'maximum' => 10, 'default' => 5 ),
				'display' => array( 'type' => 'string', 'enum' => array( 'text', 'image', 'grid' ), 'default' => 'text' ),
			),
		) );
	}

	/** Public rendered rankings only; reuses the bounded five-minute ranking cache. */
	public static function refresh( \WP_REST_Request $request ) {
		$settings = self::sanitize_instance( array(
			'period' => $request->get_param( 'period' ),
			'limit' => $request->get_param( 'limit' ),
			'display' => $request->get_param( 'display' ),
			'title' => '',
		) );
		$widget = new self();
		ob_start();
		$widget->render_content( array( 'before_widget' => '', 'after_widget' => '', 'before_title' => '', 'after_title' => '' ), $settings );
		$response = rest_ensure_response(
			array(
				'html'                => ob_get_clean(),
				'weekly_hot_post_ids' => Public_Counts::weekly_hot_post_ids(),
			)
		);
		$response->header( 'Cache-Control', 'no-store, max-age=0' );
		return $response;
	}

	public function widget( $args, $instance ): void {
		$settings = self::sanitize_instance( is_array( $instance ) ? $instance : array() );
		$title = apply_filters( 'widget_title', $settings['title'], $instance, $this->id_base );
		echo $args['before_widget'];
		if ( '' !== $title ) echo $args['before_title'] . esc_html( $title ) . $args['after_title'];
		printf( '<div class="wp-seen-posts-top-live" data-period="%s" data-limit="%d" data-display="%s">', esc_attr( $settings['period'] ), $settings['limit'], esc_attr( $settings['display'] ) );
		$settings['title'] = '';
		$this->render_content( array( 'before_widget' => '', 'after_widget' => '', 'before_title' => '', 'after_title' => '' ), $settings );
		echo '</div>' . $args['after_widget'];
	}

	private function render_content( $args, $instance ): void {
		$settings = self::sanitize_instance( is_array( $instance ) ? $instance : array() );
		$rows     = self::get_ranked_rows( $settings['period'], $settings['limit'] );
		if ( ! $rows ) {
			return;
		}

		$post_ids = wp_list_pluck( $rows, 'post_id' );
		$posts    = get_posts(
			array(
				'post_type'              => 'post',
				'post_status'            => 'publish',
				'post__in'               => $post_ids,
				'orderby'                => 'post__in',
				'posts_per_page'         => count( $post_ids ),
				'ignore_sticky_posts'    => true,
				'no_found_rows'          => true,
				'update_post_meta_cache' => 'text' !== $settings['display'],
				'update_post_term_cache' => false,
				'suppress_filters'       => false,
			)
		);
		if ( ! $posts ) {
			return;
		}
		$lifetime_counts = Public_Counts::counts_for_posts( $posts );
		$weekly_hot_ids  = 'week' === $settings['period'] ? Public_Counts::weekly_hot_post_ids() : array();

		$scores = array();
		foreach ( $rows as $row ) {
			$scores[ $row['post_id'] ] = $row['seen_count'];
		}

		$title = apply_filters( 'widget_title', $settings['title'], $instance, $this->id_base );
		echo $args['before_widget']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		if ( '' !== $title ) {
			echo $args['before_title'] . esc_html( $title ) . $args['after_title']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		}
		$periods = self::period_options();
		printf(
			'<p class="wp-seen-posts-top-period">%s</p>',
			esc_html( $periods[ $settings['period'] ] )
		);
		printf(
			'<ul class="wp-seen-posts-top-list wp-seen-posts-top-list-%s">',
			esc_attr( $settings['display'] )
		);

		foreach ( $posts as $post ) {
			$post_id = (int) $post->ID;
			if ( ! isset( $scores[ $post_id ] ) ) {
				continue;
			}
			/* The period total determines rank. The visible eye uses the same
			 * lifetime total as the destination article, avoiding a false mismatch. */
			$lifetime_count = isset( $lifetime_counts[ $post_id ] ) ? (int) $lifetime_counts[ $post_id ] : 0;
			$this->render_item( $post, $lifetime_count, $settings, in_array( $post_id, $weekly_hot_ids, true ) );
		}

		echo '</ul>';
		echo $args['after_widget']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	}

	/** Render the administration form. */
	public function form( $instance ): void {
		$settings = self::sanitize_instance( is_array( $instance ) ? $instance : array() );
		?>
		<p>
			<label for="<?php echo esc_attr( $this->get_field_id( 'title' ) ); ?>"><?php esc_html_e( 'Title:', 'wp-seen-posts' ); ?></label>
			<input class="widefat" id="<?php echo esc_attr( $this->get_field_id( 'title' ) ); ?>" name="<?php echo esc_attr( $this->get_field_name( 'title' ) ); ?>" type="text" value="<?php echo esc_attr( $settings['title'] ); ?>">
		</p>
		<p>
			<label for="<?php echo esc_attr( $this->get_field_id( 'period' ) ); ?>"><?php esc_html_e( 'Time range:', 'wp-seen-posts' ); ?></label>
			<select class="widefat" id="<?php echo esc_attr( $this->get_field_id( 'period' ) ); ?>" name="<?php echo esc_attr( $this->get_field_name( 'period' ) ); ?>">
				<?php foreach ( self::period_options() as $value => $label ) : ?>
					<option value="<?php echo esc_attr( $value ); ?>" <?php selected( $settings['period'], $value ); ?>><?php echo esc_html( $label ); ?></option>
				<?php endforeach; ?>
			</select>
		</p>
		<p>
			<label for="<?php echo esc_attr( $this->get_field_id( 'limit' ) ); ?>"><?php esc_html_e( 'Number of posts:', 'wp-seen-posts' ); ?></label>
			<input class="tiny-text" id="<?php echo esc_attr( $this->get_field_id( 'limit' ) ); ?>" name="<?php echo esc_attr( $this->get_field_name( 'limit' ) ); ?>" type="number" min="1" max="<?php echo esc_attr( (string) self::MAX_LIMIT ); ?>" step="1" value="<?php echo esc_attr( (string) $settings['limit'] ); ?>">
		</p>
		<p>
			<label for="<?php echo esc_attr( $this->get_field_id( 'display' ) ); ?>"><?php esc_html_e( 'Display:', 'wp-seen-posts' ); ?></label>
			<select class="widefat" id="<?php echo esc_attr( $this->get_field_id( 'display' ) ); ?>" name="<?php echo esc_attr( $this->get_field_name( 'display' ) ); ?>">
				<?php foreach ( self::display_options() as $value => $label ) : ?>
					<option value="<?php echo esc_attr( $value ); ?>" <?php selected( $settings['display'], $value ); ?>><?php echo esc_html( $label ); ?></option>
				<?php endforeach; ?>
			</select>
		</p>
		<?php
	}

	/** Sanitize settings saved by the Widgets screen. */
	public function update( $new_instance, $old_instance ): array {
		return self::sanitize_instance( is_array( $new_instance ) ? $new_instance : array() );
	}

	/**
	 * Query cached rankings for a supported period.
	 *
	 * @return array<int,array{post_id:int,seen_count:int}>
	 */
	public static function get_ranked_rows( string $period, int $limit ): array {
		return Public_Counts::ranked_posts( $period, $limit );
	}

	/** Normalize all widget settings, including defaults. */
	private static function sanitize_instance( array $instance ): array {
		$periods  = self::period_options();
		$displays = self::display_options();
		$period   = isset( $instance['period'] ) && array_key_exists( $instance['period'], $periods ) ? $instance['period'] : 'week';
		$display  = isset( $instance['display'] ) && array_key_exists( $instance['display'], $displays ) ? $instance['display'] : 'text';
		$limit    = isset( $instance['limit'] ) ? (int) $instance['limit'] : self::DEFAULT_LIMIT;

		return array(
			'title'   => isset( $instance['title'] ) ? sanitize_text_field( $instance['title'] ) : __( 'Top Seen Posts', 'wp-seen-posts' ),
			'period'  => $period,
			'limit'   => max( 1, min( self::MAX_LIMIT, $limit ) ),
			'display' => $display,
		);
	}

	/** Supported ranking windows. */
	private static function period_options(): array {
		return array(
			'today' => __( 'Today', 'wp-seen-posts' ),
			'week'  => __( 'Last 7 days', 'wp-seen-posts' ),
			'month' => __( 'Last 30 days', 'wp-seen-posts' ),
		);
	}

	/** Familiar Jetpack-style presentation choices. */
	private static function display_options(): array {
		return array(
			'text'  => __( 'Text list', 'wp-seen-posts' ),
			'image' => __( 'Image list', 'wp-seen-posts' ),
			'grid'  => __( 'Image grid', 'wp-seen-posts' ),
		);
	}

	/** Render one ranked post link. */
	private function render_item( \WP_Post $post, int $seen_count, array $settings, bool $is_hot ): void {
		$title       = get_the_title( $post );
		$url         = get_permalink( $post );
		$show_image  = 'text' !== $settings['display'];
		$count_label = ( $is_hot ? __( 'Hot this week', 'wp-seen-posts' ) . '. ' : '' ) . self::count_label( $seen_count );
		?>
		<li class="wp-seen-posts-top-item">
			<a class="wp-seen-posts-top-link" href="<?php echo esc_url( $url ); ?>">
				<?php if ( $show_image ) : ?>
					<span class="wp-seen-posts-top-media" aria-hidden="true">
						<?php
						if ( has_post_thumbnail( $post ) ) {
							echo get_the_post_thumbnail( $post, 'thumbnail', array( 'class' => 'wp-seen-posts-top-thumbnail', 'loading' => 'lazy', 'decoding' => 'async', 'alt' => '' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
						} else {
							echo '<span class="wp-seen-posts-top-placeholder">' . Public_Counts::eye_svg_markup() . '</span>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
						}
						?>
					</span>
				<?php endif; ?>
				<span class="wp-seen-posts-top-copy">
					<span class="wp-seen-posts-top-title"><?php echo esc_html( $title ); ?></span>
					<span class="wp-seen-posts-top-count" data-seen-post-id="<?php echo esc_attr( (string) $post->ID ); ?>" data-seen-count="<?php echo esc_attr( (string) $seen_count ); ?>" data-weekly-hot="<?php echo $is_hot ? 'true' : 'false'; ?>" aria-label="<?php echo esc_attr( $count_label ); ?>" title="<?php echo esc_attr( $count_label ); ?>">
						<?php if ( $is_hot ) : ?><span class="wp-seen-posts-weekly-hot" aria-hidden="true">🔥</span><?php endif; ?>
						<?php echo Public_Counts::eye_svg_markup(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
						<span class="wp-seen-posts-public-value" aria-hidden="true"><?php echo esc_html( Public_Counts::format_compact( $seen_count ) ); ?></span>
					</span>
				</span>
			</a>
		</li>
		<?php
	}

	/** Accessible exact lifetime-count label matching the destination article. */
	private static function count_label( int $count ): string {
		$number = number_format_i18n( $count );
		$template = _n( 'Seen by %s visitor', 'Seen by %s visitors', $count, 'wp-seen-posts' );
		return sprintf( $template, $number );
	}
}
