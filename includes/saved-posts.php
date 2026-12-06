<?php
namespace HoldMyVodka\SeenPosts;

/** Public metadata only. Personal collections never leave browser storage. */
function saved_posts_routes(): void {
 register_rest_route('wp-seen-posts/v1', '/collection', array(
  'methods' => 'POST', 'permission_callback' => '__return_true',
  'callback' => __NAMESPACE__ . '\\saved_posts_metadata',
  'args' => array(
   'ids' => array('type'=>'array', 'required'=>true, 'items'=>array('type'=>'integer','minimum'=>1), 'maxItems'=>3000),
   'mode' => array('type'=>'string', 'enum'=>array('include','exclude'), 'default'=>'include'),
   'render' => array('type'=>'boolean','default'=>false),
   'page' => array('type'=>'integer','minimum'=>1,'maximum'=>10000,'default'=>1),
  ),
 ));
}
add_action('rest_api_init', __NAMESPACE__ . '\\saved_posts_routes');
function saved_posts_metadata( \WP_REST_Request $request ) {
 $ids = array_values(array_unique(array_map('absint', (array)$request['ids'])));
 if (count($ids)>3000) return new \WP_Error('too_many_ids','Too many posts.',array('status'=>400));
 if (!empty($request['render'])) return liked_posts_feed($ids);
 $exclude = 'exclude' === $request['mode'];
 if (!$exclude && !$ids) return new \WP_REST_Response(array('posts'=>array(),'more'=>false));
 $args = array('post_type'=>'post','post_status'=>'publish','has_password'=>false,'posts_per_page'=>21,'no_found_rows'=>true,'ignore_sticky_posts'=>true,'update_post_term_cache'=>false);
 if ($exclude) {
  $args['post__not_in']=$ids;
  $args['offset']=(max(1,(int)$request['page'])-1)*20;
  $args['orderby']=array('date'=>'DESC','ID'=>'DESC');
 } else {
  $args['post__in']=array_slice($ids,0,20);
  $args['orderby']='post__in';
 }
 $posts=get_posts($args); $more=count($posts)>20; $items=array();
 foreach(array_slice($posts,0,20) as $post) {
  $title=trim(wp_strip_all_tags(get_the_title($post)));
  if (!$title) $title=wp_trim_words(wp_strip_all_tags(strip_shortcodes($post->post_content)),14,'…');
  if (!$title) $title=__('Untitled post','wp-seen-posts');
  $image=get_the_post_thumbnail_url($post,'thumbnail');
  if (!$image && preg_match('/<img\b[^>]*src=["\x27]([^"\x27]+)["\x27]/i',$post->post_content,$m)) $image=esc_url_raw(html_entity_decode($m[1],ENT_QUOTES));
  if (!$image && function_exists('p2_video_posters_extract_video_sources') && function_exists('p2_video_posters_poster_for_url')) {
   $sources=\p2_video_posters_extract_video_sources($post->post_content);
   if ($sources) $image=\p2_video_posters_poster_for_url($sources[0],$post->ID,false);
  }
  $items[]=array('id'=>$post->ID,'title'=>html_entity_decode($title,ENT_QUOTES,get_bloginfo('charset')),'url'=>get_permalink($post),'image'=>$image ?: '');
 }
 $response=new \WP_REST_Response(array('posts'=>$items,'more'=>$more));
 $response->header('Cache-Control','private, no-store');
 return $response;
}
/** WP ULike intentionally skips automatic REST insertion; retain its real button. */
function liked_posts_content($content) {
 if (function_exists('wp_ulike') && false === strpos($content,'wpulike')) $content .= \wp_ulike('put');
 return $content;
}
/** Render a small public batch with the installed theme, without changing its files. */
function liked_posts_feed(array $ids) {
 $ids=array_slice(array_values(array_filter($ids)),0,5);
 $html=''; $found=array();
 if ($ids) {
  $names=array('wp_query','post','post_request_ajax','withcomments','more');
  $previous=array();
  foreach ($names as $name) $previous[$name]=array(array_key_exists($name,$GLOBALS),$GLOBALS[$name] ?? null);
  $query=new \WP_Query(array('post_type'=>'post','post_status'=>'publish','has_password'=>false,
   'post__in'=>$ids,'orderby'=>'post__in','posts_per_page'=>5,'no_found_rows'=>true,'ignore_sticky_posts'=>true));
  $GLOBALS['wp_query']=$query;
  $query->is_home=true;
  $GLOBALS['post_request_ajax']=true;
  $GLOBALS['withcomments']=false;
  $GLOBALS['more']=0;
  add_filter('the_content',__NAMESPACE__.'\\liked_posts_content',200);
  ob_start();
  try {
   while ($query->have_posts()) {
    $query->the_post(); $found[]=get_the_ID();
    if (function_exists('p2_load_entry')) \p2_load_entry(false);
    else {
     echo '<li id="post-'.get_the_ID().'" class="post"><h2><a href="'.esc_url(get_permalink()).'">'.esc_html(get_the_title()).'</a></h2>';
     the_post_thumbnail('medium',array('loading'=>'lazy'));
     the_excerpt();
     echo '</li>';
    }
   }
   $html=ob_get_contents();
  } finally {
   ob_end_clean();
   remove_filter('the_content',__NAMESPACE__.'\\liked_posts_content',200);
   foreach ($previous as $name=>$state) {if ($state[0]) $GLOBALS[$name]=$state[1];else unset($GLOBALS[$name]);}
   if (!empty($GLOBALS['post'])) setup_postdata($GLOBALS['post']);
  }
 }
 $response=new \WP_REST_Response(array('html'=>$html,'ids'=>$found));
 $response->header('Cache-Control','private, no-store');
 return $response;
}
function enqueue_saved_posts(): void {
 if (!is_supported_view() && !is_trackable_single_post()) return;
 wp_enqueue_script('wp-seen-posts-saved',plugins_url('assets/js/saved-posts.js',dirname(__DIR__).'/wp-seen-posts.php'),array(),VERSION,true);
 wp_add_inline_script('wp-seen-posts-saved','window.wpSeenSavedConfig = '.wp_json_encode(array(
  'nonce'=>is_user_logged_in() ? wp_create_nonce('wp_rest') : '', 'home'=>home_url('/'),'endpoint'=>rest_url('wp-seen-posts/v1/collection'),'historyKey'=>'wp_seen_posts_v1',
  'retentionDays'=>history_limits()['retention_days'],'maxEntries'=>history_limits()['max_entries'],
 )).';','before');
}
add_action('wp_enqueue_scripts',__NAMESPACE__.'\\enqueue_saved_posts',109);
