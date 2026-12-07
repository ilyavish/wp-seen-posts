(function () {
 'use strict';
 var config=window.wpSeenSavedConfig || {}, key='wp_seen_saved_v1', memory={}, persistent=true;
 // Reuse the existing random visitor token, never WP ULike's shared IP identity.
 try {
  var visitor=localStorage.getItem('wp_seen_analytics_visitor_v1');
  if(!/^[a-f0-9]{32,64}$/.test(visitor||'')){var bytes=new Uint8Array(16);crypto.getRandomValues(bytes);visitor=Array.from(bytes,function(b){return b.toString(16).padStart(2,'0');}).join('');localStorage.setItem('wp_seen_analytics_visitor_v1',visitor);}
  key+='_'+visitor;
 } catch(e) {persistent=false;}
 var original, list, header, status, more, active=false, serial=0, controller, opener, buttons=[], queue=[], mediaObserver, mediaMutations;
 function read(storageKey) {
  if(storageKey===key && !persistent)return memory;
  try { var value=JSON.parse(localStorage.getItem(storageKey)||'{}'); return value && !Array.isArray(value) && typeof value==='object' ? value : {}; }
  catch(e) { persistent=false; return storageKey===key ? memory : {}; }
 }
 function valid(map) {
  var clean={}; Object.keys(map).forEach(function(id){ if (/^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) && Number.isFinite(map[id]) && map[id]>0) clean[id]=map[id]; }); return clean;
 }
 function saved() { return valid(read(key)); }
 function ids(map) { return Object.keys(map).sort(function(a,b){return map[b]-map[a];}).map(Number); }
 function updateButtons() { var count=Object.keys(saved()).length; buttons.forEach(function(b){b.textContent='Liked Posts ('+count+')';b.setAttribute('aria-pressed',String(active));}); }
 function saveVote(id,liked) {
  var map=saved(); if(Boolean(map[id])===liked)return; if(liked) {if(!map[id]) map[id]=Date.now();} else delete map[id];
  memory=map;
  try { localStorage.setItem(key,JSON.stringify(map)); } catch(e) {persistent=false;}
  updateButtons();
  if(active) { if(!liked){ var card=list.querySelector('[data-liked-post-id="'+id+'"]');if(card){pause(card);card.remove();}queue=queue.filter(function(value){return String(value)!==String(id);});emptyState(); }else load(true); }
 }
 // This event fires from WP ULike's successful markup update, after wrapper state changes.
 // The ordinary Updated event also fires on network failures; do not use it to save votes.
 document.addEventListener('WordpressUlikeCounterUpdated',function(event){
  var detail=event.detail, button=Array.isArray(detail)?detail[0]:detail;
  if(!button || !button.getAttribute || button.getAttribute('data-ulike-type')!=='post') return;
  var id=button.getAttribute('data-ulike-id'), wrapper=button.closest('.wp_ulike_general_class');
  if(!/^[1-9]\d*$/.test(id||'') || !wrapper) return;
  var liked;
  if(wrapper.classList.contains('wp_ulike_is_unliked')) liked=false;
  else if(wrapper.classList.contains('wp_ulike_is_liked')) liked=button.getAttribute('data-ulike-factor')!=='down';
  else return;
  // The regular feed is detached while browsing likes; synchronize its existing hearts too.
  if(active && original)original.querySelectorAll('[data-ulike-type="post"][data-ulike-id="'+id+'"]').forEach(function(old){
   old.classList.toggle('wp_ulike_btn_is_active',liked);
   var general=old.closest('.wp_ulike_general_class');
   if(general){general.classList.remove('wp_ulike_is_not_liked');general.classList.toggle('wp_ulike_is_liked',liked);general.classList.toggle('wp_ulike_is_unliked',!liked);
    var counter=general.querySelector('.count-box'),current=wrapper.querySelector('.count-box');
    if(counter && current){counter.textContent=current.textContent;counter.setAttribute('data-ulike-counter-value',current.getAttribute('data-ulike-counter-value')||'0');}
   }
  });
  saveVote(id,liked);
 });
 function element(tag,text,cls){var el=document.createElement(tag);if(text)el.textContent=text;if(cls)el.className=cls;return el;}
 function prepareCounter(card,id){
  var counts=window.WPSeenPublicCounts;if(!counts || !counts.ensure)return;
  var counter=counts.ensure(card,id);if(!counter)return;
  var group=card.querySelector(':scope > .wp-seen-posts-card-status');
  if(!group){group=element('div',null,'wp-seen-posts-card-status');card.prepend(group);}
  card.classList.add('wp-seen-posts-position-context');group.append(counter);
  var history=valid(read(config.historyKey||'wp_seen_posts_v1'));
  var seen=Number(history[id])>=Date.now()/1000-(config.retentionDays||365)*86400;
  card.dataset.seenPostState=seen?'seen':'unseen';
  if(counts.setPersonalState)counts.setPersonalState(card,seen);
 }
 function pause(root){root.querySelectorAll('video,audio').forEach(function(media){media.pause();});}
 function emptyState(){if(!list.children.length) status.textContent='No liked posts to show. Tap a post’s heart to add it here.';}
 function watchMedia(root){
  root.querySelectorAll('video[data-p2-preload]').forEach(function(video){
   if(mediaObserver)mediaObserver.observe(video);
   else {video.preload=video.dataset.p2Preload;video.removeAttribute('data-p2-preload');}
  });
 }
 function closeFeed(){
  if(!active)return;active=false;serial++;if(controller)controller.abort();
  pause(list);if(mediaObserver)mediaObserver.disconnect();if(mediaMutations)mediaMutations.disconnect();
  list.replaceWith(original);if(window.WPSeenPublicCounts)window.WPSeenPublicCounts.register(original);header.remove();status.remove();more.remove();
  document.documentElement.classList.remove('wp-liked-active');updateButtons();
  document.dispatchEvent(new CustomEvent('wpLikedViewChanged',{detail:{active:false}}));
  if(opener && opener.isConnected)opener.focus({preventScroll:true});
 }
 function openFeed(button){
  if(active){closeFeed();return;}
  original=document.getElementById('postlist');
  if(!original){location.assign((config.home||'/')+'#liked-posts');return;}
  active=true;opener=button;pause(original);
  document.documentElement.classList.add('wp-liked-active');
  header=element('div',null,'wp-liked-header');
  var title=element('h2','Liked Posts');title.id='wp-liked-title';
  var back=element('button','Back to feed','wp-seen-posts-saved');back.type='button';back.addEventListener('click',closeFeed);
  header.append(title,back);
  status=element('p',null,'wp-liked-status');status.setAttribute('role','status');
  list=element('ul');list.id='postlist';list.className=original.className+' wp-liked-feed';list.setAttribute('aria-labelledby','wp-liked-title');
  more=element('button','Load more liked posts','wp-seen-posts-saved wp-liked-more');more.type='button';more.hidden=true;more.addEventListener('click',function(){load(false);});
  original.replaceWith(list);list.before(header,status);list.after(more);
  // Keep the regular feed and its live players intact for an instant return.
  // Its infinite-scroll container is detached, so an in-flight page cannot enter this view.
  if('IntersectionObserver' in window)mediaObserver=new IntersectionObserver(function(entries){entries.forEach(function(entry){if(!entry.isIntersecting)return;var video=entry.target;video.preload=video.dataset.p2Preload==='auto'?'auto':'metadata';video.removeAttribute('data-p2-preload');mediaObserver.unobserve(video);if(video.paused && video.readyState===0)video.load();});},{rootMargin:'800px 0px'});
  mediaMutations=new MutationObserver(function(){watchMedia(list);});mediaMutations.observe(list,{childList:true,subtree:true});
  updateButtons();document.dispatchEvent(new CustomEvent('wpLikedViewChanged',{detail:{active:true}}));load(true);
 }
 function load(reset){
  if(reset){pause(list);list.replaceChildren();queue=ids(saved());}
  if(controller)controller.abort();controller=new AbortController();var requestController=controller, request=++serial;
  // A queue snapshot prevents unlikes from skipping later entries.
  var batch=queue.slice(0,5);
  if(!batch.length){emptyState();more.hidden=true;list.removeAttribute('aria-busy');return;}
  status.textContent='Loading liked posts…';list.setAttribute('aria-busy','true');more.disabled=true;more.hidden=true;
  var body=new URLSearchParams();body.set('render','true');batch.forEach(function(id){body.append('ids[]',id);});
  var timer=setTimeout(function(){requestController.abort();},12000);
  // Form encoding retains P2's normal archive excerpts and video preload policy.
  fetch(config.endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',headers:config.nonce?{'X-WP-Nonce':config.nonce}:{},body:body,signal:controller.signal})
   .then(function(response){if(!response.ok)throw new Error('request');return response.json();})
   .then(function(data){
    if(request!==serial || !active)return;if(!data || typeof data.html!=='string')throw new Error('response');
    var template=document.createElement('template');template.innerHTML=data.html;
    template.content.querySelectorAll('script').forEach(function(script){script.remove();});
    var current=saved();
    Array.from(template.content.children).forEach(function(card){
     var match=card.id.match(/(?:prologue-|post-)([1-9]\d*)$/);if(!match || !current[match[1]])return;
     card.dataset.likedPostId=match[1];list.append(card);prepareCounter(card,match[1]);
    });
    queue=queue.filter(function(id){return batch.indexOf(id)===-1;});
    more.hidden=!queue.length;more.textContent='Load more liked posts';
    status.textContent=persistent?'':'Browser storage is unavailable. Likes will be remembered only for this visit.';
    emptyState();watchMedia(list);
   }).catch(function(){if(request!==serial)return;status.textContent='Could not load liked posts. Please try again.';more.textContent='Try again';more.hidden=false;})
   .finally(function(){clearTimeout(timer);if(request===serial){list.removeAttribute('aria-busy');more.disabled=false;}});
 }
 function mount(parent){
  if(parent.querySelector('.wp-seen-posts-saved'))return;
  var button=element('button','Liked Posts','wp-seen-posts-saved');button.type='button';button.setAttribute('aria-pressed','false');
  button.addEventListener('click',function(){openFeed(button);});
  parent.append(button);buttons.push(button);updateButtons();
 }
 window.WPSeenSaved={mount:mount,getIds:function(){return ids(saved());}};
 window.addEventListener('storage',function(event){if(event.key===key || event.key===null){updateButtons();if(active)load(true);}});
 function init(){
  var actions=document.querySelector('.wp-seen-menu-slot .wp-seen-posts-actions, .wp-seen-posts-controls:not(.p2-seen-placeholder) .wp-seen-posts-actions');
  if(actions)mount(actions);
  else if(window.wpSeenSinglePostConfig){var content=document.querySelector('#main .postcontent, article .entry-content, main');if(content){var row=element('div',null,'wp-saved-single');content.insertAdjacentElement('beforebegin',row);mount(row);}}
  if(location.hash==='#liked-posts' && document.getElementById('postlist')){openFeed(buttons[0]);window.history.replaceState(window.history.state,'',location.pathname+location.search);}
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
