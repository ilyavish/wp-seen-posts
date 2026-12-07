'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const adapters = require('../assets/js/adapters.js');

const earlyHide = fs.readFileSync(path.join(__dirname, '../assets/js/early-hide.js'), 'utf8');
const engine = fs.readFileSync(path.join(__dirname, '../assets/js/seen-posts.js'), 'utf8');

function strings() {
	return {
		showSeen: 'Show seen', hideSeen: 'Hide seen', seen: 'Seen', reset: 'Reset seen history',
		confirmReset: 'Reset?', loadingUnseen: 'Loading unseen posts…', findingUnseen: 'Finding unseen posts…', noUnseenPage: 'No unseen posts on this page.',
		foundOneUnseenLoading: '1 unseen post found — loading more…', foundUnseenLoading: '%d unseen posts found — loading more…', previouslySeen: 'Previously seen',
		caughtUp: "You're all caught up.", achievements: 'Your badges',
		badgeHint: 'Tap a badge to see how it unlocks.', badgeLocked: 'Locked. See %1$d posts to unlock %2$s.',
		achievementUnlocked: 'Achievement unlocked!'
	};
}

function badges() {
	return [
		{ key: 'beer', threshold: 5, label: 'Beer badge', description: 'You earned the Beer badge for seeing 5 posts.', alt: 'Cute beer badge', url: 'https://example.com/badges/beer.png' },
		{ key: 'vodka', threshold: 10, label: 'Vodka badge', description: 'You earned the Vodka badge for seeing 10 posts.', alt: 'Vodka bottle badge', url: 'https://example.com/badges/vodka.png' },
		{ key: 'gopnik', threshold: 50, label: 'Gopnik badge', description: 'You earned the Gopnik badge for seeing 50 posts.', alt: 'Gopnik character badge', url: 'https://example.com/badges/gopnik.png' },
		{ key: 'bmw', threshold: 100, label: 'Black BMW badge', description: 'You earned the Black BMW badge for seeing 100 posts.', alt: 'Black BMW badge', url: 'https://example.com/badges/bmw.png' },
		{ key: 'zapoi', type: 'streak', threshold: 4, label: 'Zapoi badge', requirement: '4-Day Vodka Streak', description: 'Four days straight. This is officially a zapoi.', alt: 'Zapoi badge', url: 'https://example.com/badges/zapoi.png' }
	];
}

async function boot(history = {}, options = {}) {
	const postCount = options.postCount ?? 2;
	const postMarkup = Array.from({ length: postCount }, (_, index) => {
		const id = (options.postStartId ?? 1) + index;
		const like = options.includeWpULike ? `<div class="wpulike"><button class="wp_ulike_btn">Like ${id}</button></div>` : '';
		const publicCounter = options.includePublicCounts !== false
			? `<div class="postcontent">Post ${id}${like}<div class="wp-seen-posts-public-count-wrap"><span class="wp-seen-posts-public-count" data-seen-post-id="${id}" data-seen-count="9"><span class="wp-seen-posts-public-value">9</span></span></div></div>`
			: `<div class="postcontent">Post ${id}<p class="p2-auto-read-more-wrap"><a class="p2-auto-read-more">Read more →</a></p></div>`;
		return `<li id="prologue-${id}" class="post post-${id}">${publicCounter}</li>`;
	}).join('');
	const dom = new JSDOM(`<!doctype html><html><body><main id="main">
		<ul id="postlist">
			${postMarkup}
		</ul>
		<div class="wp-pfis-controls"><a href="${options.nextPageUrl || 'https://example.com/page/2/'}" class="wp-pfis-load-more">Load more</a><p class="wp-pfis-status">More posts loaded.</p><div class="wp-pfis-sentinel"></div></div>
	</main></body></html>`, { url: options.url || 'https://example.com/', runScripts: 'outside-only' });
	const { window } = dom;
	Object.defineProperty(window.document, 'visibilityState', { value: 'visible', configurable: true });
	window.localStorage.setItem('wp_seen_posts_v1', JSON.stringify(history));
	let loadMoreClicks = 0;
	window.document.querySelector('.wp-pfis-load-more').addEventListener('click', (event) => {
		event.preventDefault();
		loadMoreClicks += 1;
	});
	const observers = [];
	window.IntersectionObserver = class {
		constructor(callback) { this.callback = callback; this.observed = new Set(); observers.push(this); }
		observe(element) { this.observed.add(element); }
		unobserve(element) { this.observed.delete(element); }
		trigger(element, ratio, bottom = 100, height = 300, visibleHeight = ratio * height) {
			this.callback([{
				target: element,
				isIntersecting: ratio > 0,
				intersectionRatio: ratio,
				boundingClientRect: { top: bottom - height, bottom, height },
				intersectionRect: { height: visibleHeight }
			}]);
		}
	};
	window.WPSeenPostsAdapters = adapters;
	window.WPSeenPublicCounts = options.publicCounts || {
		queue() {},
		register() {},
		setPersonalState(root, seen) {
			root.querySelectorAll('.wp-seen-posts-public-count').forEach((node) => {
				node.dataset.personalSeenState = seen ? 'seen' : 'unseen';
				node.classList.toggle('wp-seen-posts-public-count-is-seen', seen);
			});
		}
	};
	if (options.gamification) window.WPSeenGamification = options.gamification;
	window.wpSeenPostsConfig = {
		theme: 'p2', selectors: {}, storageKey: 'wp_seen_posts_v1', threshold: 0.5,
		dwellTime: 5, readingEndDwellTime: 5, hasMorePages: options.hasMorePages ?? false, visitVisibility: options.visitVisibility,
		reloadPreviewCount: options.reloadPreviewCount ?? 1,
		previewLoadingDelay: options.previewLoadingDelay ?? 1500,
		unseenPrefetchPageLimit: options.unseenPrefetchPageLimit ?? 0,
		unseenPrefetchConcurrency: options.unseenPrefetchConcurrency ?? 6,
		unseenBatchSize: options.unseenBatchSize ?? 5,
		unseenMaxBatchSize: options.unseenMaxBatchSize ?? 12,
		unseenViewportRatio: options.unseenViewportRatio ?? 0.9,
		unseenSearchPageLimit: options.unseenSearchPageLimit ?? 8,
		restPostIndexUrl: options.restPostIndexUrl || '',
		homePostIndex: options.homePostIndex || [],
		maxPages: options.maxPages ?? 1,
		maxEntries: 3000, retentionDays: 365, badges: badges(), i18n: strings()
	};
	window.confirm = () => true;
	if (options.beforeEval) options.beforeEval(window);
	window.eval(engine);
	window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
	await new Promise((resolve) => window.setTimeout(resolve, 0));
	return { dom, window, observer: observers[0], loadMoreClicks: () => loadMoreClicks };
}

test('pre-hides stored cards before the engine takes ownership on reload', async () => {
	const now = Math.floor(Date.now() / 1000);
	let hiddenBeforeEngine = false;
	let historyReads = 0;
	let historyWrites = 0;
	const { window } = await boot({ 1: now }, {
		beforeEval(currentWindow) {
			const getItem = currentWindow.Storage.prototype.getItem;
			const setItem = currentWindow.Storage.prototype.setItem;
			currentWindow.Storage.prototype.getItem = function (...args) {
				historyReads += 1;
				return getItem.apply(this, args);
			};
			currentWindow.Storage.prototype.setItem = function (...args) {
				historyWrites += 1;
				return setItem.apply(this, args);
			};
			currentWindow.wpSeenPostsEarlyConfig = {
				storageKey: 'wp_seen_posts_v1', previewCount: 2, previewSelector: '#postlist > li.post', seenLabel: 'Seen'
			};
			currentWindow.eval(earlyHide);
			hiddenBeforeEngine = currentWindow.document.querySelector('#prologue-1').classList.contains('wp-seen-posts-prehidden');
		}
	});
	const oldCard = window.document.querySelector('#prologue-1');
	assert.equal(hiddenBeforeEngine, true);
	assert.equal(oldCard.classList.contains('wp-seen-posts-prehidden'), false);
	assert.equal(oldCard.classList.contains('wp-seen-posts-is-hidden'), true);
	assert.equal(historyReads, 1);
	assert.equal(historyWrites, 0);
	assert.equal(window.WPSeenPostsEarlyHide.history, null);
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-prebadge').length, 0);
});

test('starts the exact 100-post home-feed warm-up from the head bootstrap', async () => {
	const now = Math.floor(Date.now() / 1000);
	const history = Object.fromEntries(Array.from({ length: 100 }, (_, index) => [String(index + 1), now]));
	const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.com/', runScripts: 'outside-only' });
	const { window } = dom;
	window.localStorage.setItem('wp_seen_posts_v1', JSON.stringify(history));
	const requests = [];
	function responseFor(url) {
		return { ok: true, clone: () => responseFor(url), text: () => Promise.resolve(url) };
	}
	window.fetch = (input) => {
		const url = String(input);
		requests.push(url);
		return Promise.resolve(responseFor(url));
	};
	window.wpSeenPostsEarlyConfig = {
		storageKey: 'wp_seen_posts_v1',
		maxEntries: 3000,
		retentionDays: 365,
		initialPostIds: Array.from({ length: 10 }, (_, index) => index + 1),
		homePostIndex: Array.from({ length: 160 }, (_, index) => index + 1),
		currentPage: 1,
		maxPages: 16,
		nextPageUrl: 'https://example.com/page/2/'
	};
	window.eval(earlyHide);
	await new Promise((resolve) => window.setTimeout(resolve, 0));
	assert.deepEqual(requests, ['https://example.com/page/11/']);
	assert.equal(window.WPSeenPostsEarlyHide.targetWarm.requestedUrl, 'https://example.com/page/2/');
	assert.equal(window.WPSeenPostsEarlyHide.targetWarm.targetUrl, 'https://example.com/page/11/');
	assert.equal(await (await window.WPSeenPostsEarlyHide.targetWarm.promise).text(), 'https://example.com/page/11/');
});

test('asks the public counter layer to restore markup stripped by Read More', async () => {
	const ensured = [];
	const { window } = await boot({}, {
		postCount: 1,
		includePublicCounts: false,
		publicCounts: {
			ensure(card, id) {
				ensured.push(id);
				const wrap = card.ownerDocument.createElement('div');
				wrap.className = 'wp-seen-posts-public-count-wrap';
				wrap.innerHTML = `<span class="wp-seen-posts-public-count" data-seen-post-id="${id}" data-seen-count="9"><span class="wp-seen-posts-public-value">9</span></span>`;
				card.appendChild(wrap);
			},
			register() {},
			setPersonalState() {}
		}
	});
	assert.deepEqual(ensured, ['1']);
	assert.equal(window.document.querySelector('#prologue-1 > .wp-seen-posts-card-status .wp-seen-posts-public-value').textContent, '9');
});

test('keeps the feed eye at the bottom-right instead of placing it inline with WP ULike', async () => {
	const { window } = await boot({}, { postCount: 1, includeWpULike: true });
	const card = window.document.querySelector('#prologue-1');
	const content = card.querySelector('.postcontent');
	const status = card.querySelector(':scope > .wp-seen-posts-card-status');
	assert.equal(card.querySelector('.wp-seen-posts-card-action-row'), null);
	assert.equal(content.querySelector(':scope > .wpulike') !== null, true);
	assert.equal(status.querySelector('.wp-seen-posts-public-count') !== null, true);
	assert.equal(card.classList.contains('wp-seen-posts-position-context'), true);
});

test('keeps one clearly labelled preview visible before the footer engine starts', async () => {
	const now = Math.floor(Date.now() / 1000);
	let previewsBeforeEngine = 0;
	let hiddenBeforeEngine = 0;
	const { window } = await boot({ 1: now, 2: now, 3: now, 4: now }, {
		postCount: 4,
		beforeEval(currentWindow) {
			currentWindow.wpSeenPostsEarlyConfig = {
				storageKey: 'wp_seen_posts_v1', previewCount: 1, previewSelector: '#postlist > li.post', previouslySeenLabel: 'Previously seen'
			};
			currentWindow.eval(earlyHide);
			previewsBeforeEngine = currentWindow.document.querySelectorAll('.wp-seen-posts-prepreview').length;
			hiddenBeforeEngine = currentWindow.document.querySelectorAll('.wp-seen-posts-prehidden').length;
				assert.equal(currentWindow.document.querySelectorAll('.wp-seen-posts-prebadge').length, 0);
		}
	});
	assert.equal(previewsBeforeEngine, 1);
	assert.equal(hiddenBeforeEngine, 3);
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-prepreview, .wp-seen-posts-prehidden').length, 0);
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-prebadge').length, 0);
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-badge').length, 0);
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-reload-preview > .wp-seen-posts-card-status .wp-seen-posts-public-count').length, 1);
	assert.equal(window.document.querySelector('.wp-seen-posts-reload-preview').dataset.seenPreviewLabel, 'Previously seen');
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-reload-preview').length, 1);
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-is-hidden').length, 3);
});

test('does not hide a reserved card when the parser reports it again', async () => {
	const dom = new JSDOM('<!doctype html><html><body><ul id="postlist"><li id="prologue-1" class="post post-1"></li><li id="prologue-2" class="post post-2"></li><li id="prologue-3" class="post post-3"></li></ul></body></html>', {
		url: 'https://example.com/', runScripts: 'outside-only'
	});
	const { window } = dom;
	window.document.documentElement.classList.add('wp-seen-posts-active');
	const now = Math.floor(Date.now() / 1000);
	window.localStorage.setItem('wp_seen_posts_v1', JSON.stringify({ 1: now, 2: now, 3: now }));
	window.wpSeenPostsEarlyConfig = {
		storageKey: 'wp_seen_posts_v1', previewCount: 2, previewSelector: '#postlist > li.post', seenLabel: 'Seen'
	};
	window.eval(earlyHide);
	const first = window.document.querySelector('#prologue-1');
	first.parentElement.appendChild(first);
	await new Promise((resolve) => window.setTimeout(resolve, 0));
	assert.equal(first.classList.contains('wp-seen-posts-prepreview'), true);
	assert.equal(first.classList.contains('wp-seen-posts-prehidden'), false);
	assert.equal(first.querySelectorAll(':scope > .wp-seen-posts-prebadge').length, 0);
});

test('never pre-hides an expired history entry before the full engine starts', async () => {
	const expired = Math.floor(Date.now() / 1000) - 366 * 86400;
	const { window } = await boot({ 1: expired, 2: expired }, {
		beforeEval(currentWindow) {
			currentWindow.wpSeenPostsEarlyConfig = {
				storageKey: 'wp_seen_posts_v1', previewCount: 2, previewSelector: '#postlist > li.post',
				maxEntries: 3000, retentionDays: 365, seenLabel: 'Seen'
			};
			currentWindow.eval(earlyHide);
			assert.equal(currentWindow.document.querySelectorAll('.wp-seen-posts-prebadge').length, 0);
			assert.equal(currentWindow.document.querySelectorAll('.wp-seen-posts-prepreview, .wp-seen-posts-prehidden').length, 0);
		}
	});
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-badge').length, 0);
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-is-seen, .wp-seen-posts-is-hidden, .wp-seen-posts-reload-preview').length, 0);
});

test('releases early-hidden cards if the full engine never activates', () => {
	const dom = new JSDOM('<!doctype html><html><body><article id="post-1" class="post post-1">Post</article></body></html>', {
		url: 'https://example.com/', runScripts: 'outside-only'
	});
	const { window } = dom;
	window.localStorage.setItem('wp_seen_posts_v1', JSON.stringify({ 1: Math.floor(Date.now() / 1000) }));
	window.wpSeenPostsEarlyConfig = { storageKey: 'wp_seen_posts_v1' };
	window.eval(earlyHide);
	const card = window.document.querySelector('#post-1');
	assert.equal(card.classList.contains('wp-seen-posts-prehidden'), true);
	window.dispatchEvent(new window.Event('load'));
	assert.equal(card.classList.contains('wp-seen-posts-prehidden'), false);
	assert.equal(window.WPSeenPostsEarlyHide.history, null);
});

test('initializes a large Seen history without calculating post-level badge layouts', async () => {
	const now = Math.floor(Date.now() / 1000);
	const history = Object.fromEntries(Array.from({ length: 500 }, (_, index) => [String(index + 1), now]));
	let computedStyleCalls = 0;
	const { window } = await boot(history, {
		postCount: 500,
		reloadPreviewCount: 0,
		beforeEval(currentWindow) {
			const getComputedStyle = currentWindow.getComputedStyle.bind(currentWindow);
			currentWindow.getComputedStyle = (...args) => {
				computedStyleCalls += 1;
				return getComputedStyle(...args);
			};
		}
	});
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-is-hidden').length, 500);
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-badge').length, 0);
	assert.equal(window.document.querySelector('.wp-seen-posts-toggle').textContent, 'Show seen (500)');
	assert.equal(computedStyleCalls, 0);

	window.document.querySelector('.wp-seen-posts-toggle').click();
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-badge').length, 0);
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-card-status .wp-seen-posts-public-count').length, 500);
	assert.equal(computedStyleCalls, 0);
});

test('coalesces simultaneous Seen history writes', async () => {
	let historyWrites = 0;
	const { window, observer } = await boot({}, {
		postCount: 3,
		beforeEval(currentWindow) {
			const setItem = currentWindow.Storage.prototype.setItem;
			currentWindow.Storage.prototype.setItem = function (...args) {
				historyWrites += 1;
				return setItem.apply(this, args);
			};
		}
	});
	assert.equal(historyWrites, 0);
	window.document.querySelectorAll('#postlist > li').forEach((card) => observer.trigger(card, 0.5));
	await new Promise((resolve) => window.setTimeout(resolve, 30));
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-is-seen').length, 3);
	assert.equal(historyWrites, 1);
});

test('queues a public increment only for a new local Unseen to Seen transition', async () => {
	const queued = [];
	const now = Math.floor(Date.now() / 1000);
	const { window, observer } = await boot({ 1: now }, {
		postCount: 2,
		reloadPreviewCount: 0,
		publicCounts: { queue: (id) => queued.push(id), register: () => {} }
	});
	observer.trigger(window.document.querySelector('#prologue-2'), 0.5);
	await new Promise((resolve) => window.setTimeout(resolve, 15));
	assert.deepEqual(queued, ['2']);
	assert.equal(window.document.querySelector('#prologue-1').classList.contains('wp-seen-posts-is-seen'), true);
});

test('advances streak progress only when the lifetime ledger accepts a new post', async () => {
	const qualified = [];
	const rejected = await boot({}, {
		postCount: 1,
		publicCounts: { queue: () => false, register() {}, setPersonalState() {} },
		gamification: { mount() {}, recordSeen: (id) => qualified.push(id), isBadgeEarned: () => false }
	});
	rejected.observer.trigger(rejected.window.document.querySelector('#prologue-1'), 0.5);
	await new Promise((resolve) => rejected.window.setTimeout(resolve, 10));
	assert.deepEqual(qualified, []);

	const accepted = await boot({}, {
		postCount: 1,
		publicCounts: { queue: () => true, register() {}, setPersonalState() {} },
		gamification: { mount() {}, recordSeen: (id, total) => qualified.push([id, total]), isBadgeEarned: () => false }
	});
	accepted.observer.trigger(accepted.window.document.querySelector('#prologue-1'), 0.5);
	await new Promise((resolve) => accepted.window.setTimeout(resolve, 10));
	assert.deepEqual(qualified, [['1', 1]]);
});

test('uses only the public eye total at the bottom-right and changes its personal state immediately', async () => {
	const { window, observer } = await boot({}, { postCount: 1, includePublicCounts: true });
	const card = window.document.querySelector('#prologue-1');
	const statusBefore = card.querySelector(':scope > .wp-seen-posts-card-status');
	assert.equal(statusBefore.querySelector(':scope > .wp-seen-posts-public-count-wrap') !== null, true);
	assert.equal(statusBefore.querySelector('.wp-seen-posts-badge'), null);
	assert.equal(statusBefore.querySelector('.wp-seen-posts-public-count').dataset.personalSeenState, 'unseen');
	assert.equal(card.classList.contains('wp-seen-posts-position-context'), true);

	observer.trigger(card, 0.5);
	await new Promise((resolve) => window.setTimeout(resolve, 15));
	const statusAfter = card.querySelector(':scope > .wp-seen-posts-card-status');
	assert.equal(statusAfter.children[0].classList.contains('wp-seen-posts-public-count-wrap'), true);
	assert.equal(statusAfter.children.length, 1);
	assert.equal(statusAfter.querySelector('.wp-seen-posts-public-count').dataset.personalSeenState, 'seen');
	assert.equal(statusAfter.querySelector('.wp-seen-posts-public-count').classList.contains('wp-seen-posts-public-count-is-seen'), true);
});

test('cancels both local Seen and public counting when a card leaves before the dwell', async () => {
	const queued = [];
	const { window, observer } = await boot({}, {
		postCount: 1,
		publicCounts: { queue: (id) => queued.push(id), register: () => {} }
	});
	const card = window.document.querySelector('#prologue-1');
	observer.trigger(card, 0.5);
	observer.trigger(card, 0, -1);
	await new Promise((resolve) => window.setTimeout(resolve, 15));
	assert.equal(card.dataset.seenPostState, 'unseen');
	assert.deepEqual(queued, []);
	assert.equal(window.localStorage.getItem('wp_seen_posts_v1'), '{}');
});

test('merges a post recorded in another tab before writing feed history', async () => {
	const now = Math.floor(Date.now() / 1000);
	const { window, observer } = await boot({}, { postCount: 2 });
	window.localStorage.setItem('wp_seen_posts_v1', JSON.stringify({ 99: now }));
	observer.trigger(window.document.querySelector('#prologue-1'), 0.5);
	await new Promise((resolve) => window.setTimeout(resolve, 15));
	const stored = JSON.parse(window.localStorage.getItem('wp_seen_posts_v1'));
	assert.deepEqual(Object.keys(stored).sort(), ['1', '99']);
});

test('does not resurrect history reset by another tab when the feed writes', async () => {
	const now = Math.floor(Date.now() / 1000);
	const { window, observer } = await boot({ 1: now }, { postCount: 2 });
	window.localStorage.removeItem('wp_seen_posts_v1');
	observer.trigger(window.document.querySelector('#prologue-2'), 0.5);
	await new Promise((resolve) => window.setTimeout(resolve, 15));
	const stored = JSON.parse(window.localStorage.getItem('wp_seen_posts_v1'));
	assert.deepEqual(Object.keys(stored), ['2']);
});

test('reconciles another tab without collapsing a currently visible feed card', async () => {
	const now = Math.floor(Date.now() / 1000);
	const { window, observer } = await boot({}, { postCount: 2 });
	const secondCard = window.document.querySelector('#prologue-2');
	window.localStorage.setItem('wp_seen_posts_v1', JSON.stringify({ 2: now }));
	window.dispatchEvent(new window.StorageEvent('storage', {
		key: 'wp_seen_posts_v1',
		newValue: JSON.stringify({ 2: now })
	}));
	assert.equal(secondCard.dataset.seenPostState, 'unseen');
	assert.equal(secondCard.classList.contains('wp-seen-posts-is-hidden'), false);
	observer.trigger(window.document.querySelector('#prologue-1'), 0.5);
	await new Promise((resolve) => window.setTimeout(resolve, 15));
	const stored = JSON.parse(window.localStorage.getItem('wp_seen_posts_v1'));
	assert.deepEqual(Object.keys(stored).sort(), ['1', '2']);
});

test('keeps a newly Seen card visible after it is scrolled past and reveals prior history on request', async () => {
	const now = Math.floor(Date.now() / 1000);
	const { window, observer } = await boot({ 1: now });
	const oldCard = window.document.querySelector('#prologue-1');
	const newCard = window.document.querySelector('#prologue-2');
	assert.equal(oldCard.classList.contains('wp-seen-posts-is-hidden'), true);
	assert.equal(observer.observed.has(newCard), true);

	observer.trigger(newCard, 0.5);
	await new Promise((resolve) => window.setTimeout(resolve, 10));
	assert.equal(newCard.classList.contains('wp-seen-posts-is-seen'), true);
	assert.equal(newCard.classList.contains('wp-seen-posts-is-hidden'), false);
	assert.equal(observer.observed.has(newCard), false);
	assert.equal(newCard.classList.contains('wp-seen-posts-position-context'), true);
	assert.equal(newCard.querySelector(':scope > .wp-seen-posts-card-status .wp-seen-posts-public-count').dataset.personalSeenState, 'seen');
	assert.equal(newCard.querySelector('.wp-seen-posts-badge'), null);
	assert.equal(JSON.parse(window.localStorage.getItem('wp_seen_posts_v1'))['2'] > 0, true);
	assert.equal(window.document.querySelector('.wp-seen-posts-toggle').textContent, 'Show seen (2)');

	observer.trigger(newCard, 0, -1);
	assert.equal(newCard.classList.contains('wp-seen-posts-is-hidden'), false);
	window.document.querySelector('.wp-seen-posts-toggle').click();
	assert.equal(oldCard.classList.contains('wp-seen-posts-is-hidden'), false);
	assert.equal(newCard.classList.contains('wp-seen-posts-is-hidden'), false);
});

test('does not hide posts that become Seen after Show seen is closed', async () => {
	const now = Math.floor(Date.now() / 1000);
	const { window, observer } = await boot({ 1: now }, { postCount: 2, hasMorePages: true });
	const secondCard = window.document.querySelector('#prologue-2');
	observer.trigger(secondCard, 0.5);
	await new Promise((resolve) => window.setTimeout(resolve, 10));

	const toggle = window.document.querySelector('.wp-seen-posts-toggle');
	toggle.click();
	toggle.click();
	assert.equal(secondCard.classList.contains('wp-seen-posts-is-hidden'), true);

	const thirdCard = window.document.createElement('li');
	thirdCard.id = 'prologue-3';
	thirdCard.className = 'post post-3';
	thirdCard.textContent = 'Post 3';
	window.document.querySelector('#postlist').appendChild(thirdCard);
	window.document.dispatchEvent(new window.CustomEvent('wpFeedPostsAdded', {
		detail: { container: window.document.querySelector('#postlist'), posts: [thirdCard] }
	}));
	await new Promise((resolve) => window.setTimeout(resolve, 0));
	observer.trigger(thirdCard, 0.5);
	await new Promise((resolve) => window.setTimeout(resolve, 10));

	assert.equal(thirdCard.dataset.seenPostState, 'seen');
	assert.equal(thirdCard.classList.contains('wp-seen-posts-is-hidden'), false);
	assert.equal(thirdCard.getAttribute('aria-hidden'), 'false');
});

test('Show and Hide Seen never queue public analytics increments', async () => {
	const now = Math.floor(Date.now() / 1000);
	const queued = [];
	const { window } = await boot({ 1: now, 2: now }, {
		publicCounts: {
			queue: (id) => queued.push(id),
			register() {},
			setPersonalState() {}
		}
	});
	const toggle = window.document.querySelector('.wp-seen-posts-toggle');
	toggle.click();
	toggle.click();
	assert.deepEqual(queued, []);
});

test('Show Seen is temporary and a reload returns to hidden history with previews', async () => {
	const now = Math.floor(Date.now() / 1000);
	const history = { 1: now, 2: now, 3: now, 4: now };
	const first = await boot(history, { postCount: 4 });
	first.window.document.querySelector('.wp-seen-posts-toggle').click();
	assert.equal(first.window.document.querySelector('.wp-seen-posts-toggle').textContent, 'Hide seen');
	assert.equal(first.window.document.querySelectorAll('.wp-seen-posts-is-hidden').length, 0);

	const reloaded = await boot(history, { postCount: 4 });
	const toggle = reloaded.window.document.querySelector('.wp-seen-posts-toggle');
	assert.equal(toggle.textContent, 'Show seen (4)');
	assert.equal(toggle.getAttribute('aria-expanded'), 'false');
	assert.equal(reloaded.window.document.querySelectorAll('.wp-seen-posts-reload-preview').length, 1);
	assert.equal(reloaded.window.document.querySelectorAll('.wp-seen-posts-is-hidden').length, 3);
});

test('unlocks the beer milestone in the top shelf with a brief, explained achievement', async () => {
	const now = Math.floor(Date.now() / 1000);
	const { window, observer } = await boot({ 1: now, 2: now, 3: now, 4: now }, { postCount: 5 });
	const achievements = window.document.querySelector('.wp-seen-posts-achievements');
	assert.equal(achievements.hidden, false);
	assert.equal(achievements.querySelectorAll('.wp-seen-posts-achievement-locked').length, 5);
	assert.equal(achievements.querySelector('[data-badge-key="beer"] .wp-seen-posts-achievement-tooltip-name').textContent, 'Beer badge');
	assert.equal(achievements.querySelector('[data-badge-key="beer"] .wp-seen-posts-achievement-tooltip-requirement').textContent, 'Locked. See 5 posts to unlock Beer badge.');
	const fifth = window.document.querySelector('#prologue-5');
	observer.trigger(fifth, 0.5);
	await new Promise((resolve) => window.setTimeout(resolve, 10));
	assert.equal(achievements.hidden, false);
	assert.deepEqual([...achievements.querySelectorAll('.wp-seen-posts-achievement')].map((item) => item.dataset.badgeKey), ['beer', 'vodka', 'gopnik', 'bmw', 'zapoi']);
	assert.equal(achievements.querySelector('[data-badge-key="beer"]').dataset.badgeState, 'earned');
	assert.equal(achievements.querySelector('[data-badge-key="vodka"]').dataset.badgeState, 'locked');
	assert.equal(achievements.querySelector('img').src, 'https://example.com/badges/beer.png');
	assert.equal(achievements.querySelector('img').alt, 'Cute beer badge');
	assert.equal(achievements.querySelector('img').decoding, 'sync');
	assert.equal(achievements.querySelector('.wp-seen-posts-achievement-tooltip-requirement').textContent, 'You earned the Beer badge for seeing 5 posts.');
	const achievementButton = achievements.querySelector('.wp-seen-posts-achievement-button');
	assert.equal(achievementButton.getAttribute('title'), null);
	assert.equal(achievementButton.getAttribute('aria-describedby'), 'wp-seen-posts-tooltip-beer');
	achievementButton.click();
	assert.equal(achievementButton.getAttribute('aria-expanded'), 'true');
	window.document.body.click();
	assert.equal(achievementButton.getAttribute('aria-expanded'), 'false');
	assert.equal(fifth.querySelector('.wp-seen-posts-badge'), null);
	assert.equal(fifth.querySelector('.wp-seen-posts-public-count').dataset.personalSeenState, 'seen');
	assert.equal(window.document.querySelector('.wp-seen-posts-unlock-toast').textContent.includes('Achievement unlocked!'), true);
});

test('accumulates earned milestones only in the top roadmap', async () => {
	const now = Math.floor(Date.now() / 1000);
	const history = Object.fromEntries(Array.from({ length: 100 }, (_, index) => [String(index + 1), now]));
	const { window } = await boot(history);
	const achievements = window.document.querySelector('.wp-seen-posts-achievements');
	assert.deepEqual([...achievements.querySelectorAll('.wp-seen-posts-achievement')].map((item) => item.dataset.badgeKey), ['beer', 'vodka', 'gopnik', 'bmw', 'zapoi']);
	assert.equal(achievements.querySelectorAll('img').length, 5);
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-badge').length, 0);
	window.document.querySelector('.wp-seen-posts-reset').click();
	assert.equal(achievements.hidden, false);
	assert.equal(achievements.querySelector('.wp-seen-posts-achievements-list').children.length, 5);
	assert.equal(achievements.querySelectorAll('.wp-seen-posts-achievement-locked').length, 5);
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-badge').length, 0);
});

test('unlocks the 100-post Black BMW milestone with animation and toast', async () => {
	const now = Math.floor(Date.now() / 1000);
	const history = Object.fromEntries(Array.from({ length: 99 }, (_, index) => [String(index + 1), now]));
	const { window, observer } = await boot(history, { postCount: 100 });
	const hundredth = window.document.querySelector('#prologue-100');
	observer.trigger(hundredth, 0.5);
	await new Promise((resolve) => window.setTimeout(resolve, 10));
	const bmw = window.document.querySelector('.wp-seen-posts-achievement[data-badge-key="bmw"]');
	assert.equal(bmw.classList.contains('wp-seen-posts-achievement-unlocked'), true);
	assert.equal(bmw.querySelector('img').src, 'https://example.com/badges/bmw.png');
	assert.equal(window.document.querySelector('.wp-seen-posts-unlock-toast').textContent.includes('Black BMW badge'), true);
	assert.equal(hundredth.querySelector('.wp-seen-posts-badge'), null);
});

test('has no Barsetka definition or 20-post unlock behavior', async () => {
	const now = Math.floor(Date.now() / 1000);
	const history = Object.fromEntries(Array.from({ length: 19 }, (_, index) => [String(index + 1), now]));
	const { window, observer } = await boot(history, { postCount: 20 });
	const twentieth = window.document.querySelector('#prologue-20');
	observer.trigger(twentieth, 0.5);
	await new Promise((resolve) => window.setTimeout(resolve, 10));
	assert.equal(window.document.querySelector('[data-badge-key="barsetka"]'), null);
	assert.equal(window.document.querySelector('.wp-seen-posts-unlock-toast'), null);
	assert.equal(twentieth.querySelector('.wp-seen-posts-badge'), null);
});

test('initializes only supplied infinite-scroll posts without advancing while visible content remains', async () => {
	const now = Math.floor(Date.now() / 1000);
	const { window } = await boot({ 1: now, 3: now });
	let clicks = 0;
	window.document.querySelector('.wp-pfis-load-more').addEventListener('click', () => { clicks += 1; });
	const feed = window.document.querySelector('#postlist');
	const added = window.document.createElement('li');
	added.id = 'prologue-3';
	added.className = 'post post-3';
	feed.appendChild(added);
	window.document.dispatchEvent(new window.CustomEvent('wpFeedPostsAdded', {
		detail: { container: feed, posts: [added], sourceUrl: 'https://example.com/page/2/' }
	}));
	await new Promise((resolve) => window.setTimeout(resolve, 5));
	assert.equal(added.dataset.seenPostInitialized, 'true');
	assert.equal(added.classList.contains('wp-seen-posts-is-hidden'), true);
	assert.equal(clicks, 0);
});

test('allows half a viewport to qualify an exceptionally tall post', async () => {
	const { window, observer } = await boot();
	const tallCard = window.document.querySelector('#prologue-2');
	observer.trigger(tallCard, 0.3, 100, 2000, window.innerHeight * 0.5);
	await new Promise((resolve) => window.setTimeout(resolve, 10));
	assert.equal(tallCard.dataset.seenPostState, 'seen');
});

test('warms consecutive Seen archive pages in one bounded parallel batch', async () => {
	const now = Math.floor(Date.now() / 1000);
	const history = Object.fromEntries(Array.from({ length: 60 }, (_, index) => [String(index + 1), now]));
	const requests = [];
	const resolvers = new Map();
	function responseFor(url) {
		return {
			ok: true,
			clone: () => responseFor(url),
			text: () => Promise.resolve(`<html data-source="${url}"></html>`)
		};
	}
	const { window } = await boot(history, {
		postCount: 10,
		hasMorePages: true,
		unseenPrefetchPageLimit: 6,
		unseenPrefetchConcurrency: 6,
		beforeEval(currentWindow) {
			currentWindow.fetch = (input) => {
				const url = String(input);
				requests.push(url);
				return new Promise((resolve) => { resolvers.set(url, resolve); });
			};
		}
	});

	assert.deepEqual(requests, [
		'https://example.com/page/2/',
		'https://example.com/page/3/',
		'https://example.com/page/4/',
		'https://example.com/page/5/',
		'https://example.com/page/6/',
		'https://example.com/page/7/'
	]);
	const warmed = window.fetch('https://example.com/page/2/', { method: 'GET' });
	assert.equal(requests.length, 6);
	resolvers.get('https://example.com/page/2/')(responseFor('https://example.com/page/2/'));
	const response = await warmed;
	assert.equal(await response.text(), '<html data-source="https://example.com/page/2/"></html>');
	resolvers.get('https://example.com/page/3/')(responseFor('https://example.com/page/3/'));
	resolvers.get('https://example.com/page/4/')(responseFor('https://example.com/page/4/'));
	resolvers.get('https://example.com/page/5/')(responseFor('https://example.com/page/5/'));
	resolvers.get('https://example.com/page/6/')(responseFor('https://example.com/page/6/'));
	resolvers.get('https://example.com/page/7/')(responseFor('https://example.com/page/7/'));
	assert.equal(requests.length, 6);
});

test('uses the embedded validated home index to warm only the target page for 100 Seen posts', async () => {
	const now = Math.floor(Date.now() / 1000);
	const history = Object.fromEntries(Array.from({ length: 100 }, (_, index) => [String(index + 1), now]));
	const requests = [];
	function responseFor(url) {
		return { ok: true, clone: () => responseFor(url), text: () => Promise.resolve(url) };
	}
	const { window } = await boot(history, {
		postCount: 10,
		hasMorePages: true,
		unseenPrefetchPageLimit: 6,
		homePostIndex: Array.from({ length: 160 }, (_, index) => index + 1),
		maxPages: 16,
		beforeEval(currentWindow) {
			currentWindow.fetch = (input) => {
				const url = String(input);
				requests.push(url);
				return Promise.resolve(responseFor(url));
			};
		}
	});

	assert.deepEqual(requests, ['https://example.com/page/11/']);
	const response = await window.fetch('https://example.com/page/2/', { method: 'GET' });
	assert.equal(await response.text(), 'https://example.com/page/11/');
	assert.deepEqual(requests, ['https://example.com/page/11/']);
});

test('skips a stale all-Seen indexed response before handing the page to the loader', async () => {
	const now = Math.floor(Date.now() / 1000);
	const history = Object.fromEntries(Array.from({ length: 87 }, (_, index) => [String(index + 1), now]));
	const requests = [];
	function archiveHtml(ids, nextPage) {
		return `<!doctype html><html><body><ul id="postlist">${ids.map((id) => `<li id="prologue-${id}" class="post post-${id}">Post ${id}</li>`).join('')}</ul><nav><a class="next" href="https://example.com/page/${nextPage}/">Older</a></nav></body></html>`;
	}
	function responseFor(html) {
		return { ok: true, clone: () => responseFor(html), text: () => Promise.resolve(html) };
	}
	const { window } = await boot(history, {
		postCount: 10,
		hasMorePages: true,
		unseenPrefetchPageLimit: 6,
		homePostIndex: Array.from({ length: 160 }, (_, index) => index + 1),
		maxPages: 16,
		beforeEval(currentWindow) {
			currentWindow.WPPFISAdapters = {
				detect(document) {
					const feedContainer = document.querySelector('#postlist');
					const next = document.querySelector('a.next');
					return {
						name: 'p2',
						feedContainer,
						posts: Array.from(feedContainer.querySelectorAll(':scope > li.post')),
						nextPageUrl: next ? next.href : ''
					};
				}
			};
			currentWindow.fetch = (input) => {
				const url = String(input);
				requests.push(url);
				if (url.endsWith('/page/9/')) return Promise.resolve(responseFor(archiveHtml(Array.from({ length: 10 }, (_, index) => index + 78), 10)));
				if (url.endsWith('/page/10/')) return Promise.resolve(responseFor(archiveHtml(Array.from({ length: 10 }, (_, index) => index + 88), 11)));
				throw new Error(`Unexpected request: ${url}`);
			};
		}
	});

	const response = await window.fetch('https://example.com/page/2/', { method: 'GET' });
	const html = await response.text();
	assert.match(html, /prologue-88/);
	assert.equal(requests.length, 2);
	assert.deepEqual(requests.slice().sort(), ['https://example.com/page/10/', 'https://example.com/page/9/'].sort());
});

test('reuses the target response already started by the head bootstrap', async () => {
	const now = Math.floor(Date.now() / 1000);
	const history = Object.fromEntries(Array.from({ length: 100 }, (_, index) => [String(index + 1), now]));
	function responseFor(url) {
		return { ok: true, clone: () => responseFor(url), text: () => Promise.resolve(url) };
	}
	const { window } = await boot(history, {
		postCount: 10,
		hasMorePages: true,
		unseenPrefetchPageLimit: 6,
		homePostIndex: Array.from({ length: 160 }, (_, index) => index + 1),
		maxPages: 16,
		beforeEval(currentWindow) {
			currentWindow.WPSeenPostsEarlyHide = {
				history,
				targetWarm: {
					requestedUrl: 'https://example.com/page/2/',
					targetUrl: 'https://example.com/page/11/',
					promise: Promise.resolve(responseFor('https://example.com/page/11/'))
				},
				stop() {},
				release() {}
			};
			currentWindow.fetch = () => {
				throw new Error('The footer engine should reuse the early response.');
			};
		}
	});

	const response = await window.fetch('https://example.com/page/2/', { method: 'GET' });
	assert.equal(await response.text(), 'https://example.com/page/11/');
});

test('uses a validated public post index to jump directly past 100 Seen home-feed posts', async () => {
	const now = Math.floor(Date.now() / 1000);
	const history = Object.fromEntries(Array.from({ length: 100 }, (_, index) => [String(index + 1), now]));
	const requests = [];
	function archiveResponse(url) {
		return {
			ok: true,
			clone: () => archiveResponse(url),
			text: () => Promise.resolve(`<html data-source="${url}"></html>`)
		};
	}
	function indexResponse(page) {
		const first = (page - 1) * 100 + 1;
		const last = page === 1 ? 100 : 160;
		return {
			ok: true,
			json: () => Promise.resolve(Array.from({ length: last - first + 1 }, (_, index) => ({ id: first + index })))
		};
	}
	const { window } = await boot(history, {
		postCount: 10,
		hasMorePages: true,
		unseenPrefetchPageLimit: 6,
		homePostIndex: Array.from({ length: 160 }, (_, index) => 500 + index),
		restPostIndexUrl: 'https://example.com/wp-json/wp/v2/posts',
		maxPages: 16,
		beforeEval(currentWindow) {
			currentWindow.fetch = (input) => {
				const url = String(input);
				requests.push(url);
				if (url.includes('/wp-json/wp/v2/posts')) return Promise.resolve(indexResponse(Number(new URL(url).searchParams.get('page'))));
				return Promise.resolve(archiveResponse(url));
			};
		}
	});

	const response = await window.fetch('https://example.com/page/2/', { method: 'GET' });
	assert.equal(await response.text(), '<html data-source="https://example.com/page/11/"></html>');
	assert.equal(requests.filter((url) => url === 'https://example.com/page/2/').length, 1);
	assert.equal(requests.filter((url) => url === 'https://example.com/page/11/').length, 1);
	const indexRequests = requests.filter((url) => url.includes('/wp-json/wp/v2/posts'));
	assert.equal(indexRequests.length, 2);
	assert.equal(indexRequests.every((url) => !url.includes('seen') && !url.includes('history')), true);

	const feed = window.document.querySelector('#postlist');
	const boundary = window.document.createElement('li');
	boundary.className = 'wp-pfis-page-boundary';
	boundary.dataset.sourcePage = '2';
	boundary.dataset.sourceUrl = 'https://example.com/page/2/';
	feed.appendChild(boundary);
	const unseen = window.document.createElement('li');
	unseen.id = 'prologue-101';
	unseen.className = 'post post-101';
	unseen.dataset.sourcePage = '2';
	unseen.dataset.sourceUrl = 'https://example.com/page/2/';
	feed.appendChild(unseen);
	const detail = { container: feed, posts: [unseen], sourceUrl: 'https://example.com/page/2/' };
	window.document.dispatchEvent(new window.CustomEvent('wpFeedPostsAdded', { detail }));
	assert.equal(detail.sourceUrl, 'https://example.com/page/11/');
	assert.equal(unseen.dataset.sourceUrl, 'https://example.com/page/11/');
	assert.equal(unseen.dataset.sourcePage, '11');
	assert.equal(boundary.dataset.sourceUrl, 'https://example.com/page/11/');
});

test('keeps the indexed jump accurate after reloading a paged home-feed URL', async () => {
	const now = Math.floor(Date.now() / 1000);
	const history = Object.fromEntries(Array.from({ length: 100 }, (_, index) => [String(index + 1), now]));
	function archiveResponse(url) {
		return { ok: true, clone: () => archiveResponse(url), text: () => Promise.resolve(url) };
	}
	const { window } = await boot(history, {
		postCount: 10,
		postStartId: 21,
		nextPageUrl: 'https://example.com/page/4/',
		hasMorePages: true,
		unseenPrefetchPageLimit: 6,
		restPostIndexUrl: 'https://example.com/wp-json/wp/v2/posts',
		maxPages: 16,
		beforeEval(currentWindow) {
			currentWindow.fetch = (input) => {
				const url = String(input);
				if (!url.includes('/wp-json/wp/v2/posts')) return Promise.resolve(archiveResponse(url));
				const page = Number(new URL(url).searchParams.get('page'));
				const first = (page - 1) * 100 + 1;
				const last = page === 1 ? 100 : 160;
				return Promise.resolve({
					ok: true,
					json: () => Promise.resolve(Array.from({ length: last - first + 1 }, (_, index) => ({ id: first + index })))
				});
			};
		}
	});

	const response = await window.fetch('https://example.com/page/4/', { method: 'GET' });
	assert.equal(await response.text(), 'https://example.com/page/11/');
});

test('never skips an archive page when the public post index does not match the rendered feed', async () => {
	const now = Math.floor(Date.now() / 1000);
	const history = Object.fromEntries(Array.from({ length: 100 }, (_, index) => [String(index + 1), now]));
	function archiveResponse(url) {
		return { ok: true, clone: () => archiveResponse(url), text: () => Promise.resolve(url) };
	}
	const { window } = await boot(history, {
		postCount: 10,
		hasMorePages: true,
		unseenPrefetchPageLimit: 6,
		homePostIndex: Array.from({ length: 160 }, (_, index) => 500 + index),
		restPostIndexUrl: 'https://example.com/wp-json/wp/v2/posts',
		maxPages: 16,
		beforeEval(currentWindow) {
			currentWindow.fetch = (input) => {
				const url = String(input);
				if (url.includes('/wp-json/wp/v2/posts')) {
					return Promise.resolve({ ok: true, json: () => Promise.resolve(Array.from({ length: 100 }, (_, index) => ({ id: 500 + index }))) });
				}
				return Promise.resolve(archiveResponse(url));
			};
		}
	});

	const response = await window.fetch('https://example.com/page/2/', { method: 'GET' });
	assert.equal(await response.text(), 'https://example.com/page/2/');
});

test('falls back to the normal archive request when a warmed response fails', async () => {
	const now = Math.floor(Date.now() / 1000);
	const history = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [String(index + 1), now]));
	const requests = [];
	let rejectWarmRequest;
	function responseFor(url) {
		return { ok: true, clone: () => responseFor(url), text: () => Promise.resolve(url) };
	}
	const { window } = await boot(history, {
		postCount: 10,
		hasMorePages: true,
		unseenPrefetchPageLimit: 6,
		beforeEval(currentWindow) {
			currentWindow.fetch = (input) => {
				const url = String(input);
				requests.push(url);
				if ('https://example.com/page/2/' === url && 1 === requests.filter((item) => item === url).length) {
					return new Promise((resolve, reject) => { rejectWarmRequest = reject; });
				}
				return Promise.resolve(responseFor(url));
			};
		}
	});

	const recovered = window.fetch('https://example.com/page/2/', { method: 'GET' });
	rejectWarmRequest(new Error('network failure'));
	assert.equal(await (await recovered).text(), 'https://example.com/page/2/');
	assert.equal(requests.filter((url) => url === 'https://example.com/page/2/').length, 2);
});

test('does not warm archive pages while an Unseen card is already visible', async () => {
	const now = Math.floor(Date.now() / 1000);
	const requests = [];
	await boot(Object.fromEntries(Array.from({ length: 9 }, (_, index) => [String(index + 1), now])), {
		postCount: 10,
		hasMorePages: true,
		unseenPrefetchPageLimit: 6,
		beforeEval(currentWindow) {
			currentWindow.fetch = (input) => {
				requests.push(String(input));
				return Promise.resolve({ ok: true, clone() { return this; } });
			};
		}
	});
	assert.deepEqual(requests, []);
});

test('resumes unseen discovery when the companion loader re-enables its button', async () => {
	const now = Math.floor(Date.now() / 1000);
	const { window, loadMoreClicks } = await boot({ 1: now, 2: now, 3: now }, {
		postCount: 3,
		hasMorePages: true,
		reloadPreviewCount: 0,
		unseenBatchSize: 1,
		beforeEval(currentWindow) {
			currentWindow.document.querySelector('.wp-pfis-load-more').setAttribute('aria-disabled', 'true');
		}
	});
	const loadMore = window.document.querySelector('.wp-pfis-load-more');
	const controls = window.document.querySelector('.wp-pfis-controls');
	const empty = window.document.querySelector('.wp-seen-posts-empty');
	assert.equal(loadMoreClicks(), 0);
	assert.equal(window.document.documentElement.classList.contains('wp-seen-posts-searching-unseen'), true);
	assert.equal(controls.getAttribute('aria-busy'), 'true');
	assert.equal(empty.hidden, false);
	assert.equal(empty.textContent, 'Finding unseen posts…');

	loadMore.removeAttribute('aria-disabled');
	await new Promise((resolve) => window.setTimeout(resolve, 10));
	assert.equal(loadMoreClicks(), 1);

	const feed = window.document.querySelector('#postlist');
	const unseen = window.document.createElement('li');
	unseen.id = 'prologue-4';
	unseen.className = 'post post-4';
	feed.appendChild(unseen);
	window.document.dispatchEvent(new window.CustomEvent('wpFeedPostsAdded', { detail: { container: feed, posts: [unseen] } }));
	await new Promise((resolve) => window.setTimeout(resolve, 5));
	assert.equal(window.document.documentElement.classList.contains('wp-seen-posts-searching-unseen'), false);
	assert.equal(controls.hasAttribute('aria-busy'), false);
	assert.equal(empty.hidden, true);
});

test('keeps automatic discovery active until a useful Unseen batch is ready', async () => {
	const now = Math.floor(Date.now() / 1000);
	const history = Object.fromEntries(Array.from({ length: 19 }, (_, index) => [String(index + 1), now]));
	let loads = 0;
	const { window } = await boot(history, {
		postCount: 10,
		hasMorePages: true,
		reloadPreviewCount: 0,
		unseenBatchSize: 5,
		beforeEval(currentWindow) {
			currentWindow.WPPFIS = {
				container: currentWindow.document.querySelector('#postlist'),
				loadNext() { loads += 1; },
				setRequestHandler() {}
			};
		}
	});
	const feed = window.document.querySelector('#postlist');
	function addPosts(ids) {
		const posts = ids.map((id) => {
			const post = window.document.createElement('li');
			post.id = `prologue-${id}`;
			post.className = `post post-${id}`;
			feed.appendChild(post);
			return post;
		});
		window.document.dispatchEvent(new window.CustomEvent('wpFeedPostsAdded', {
			detail: { container: feed, posts }
		}));
	}

	assert.equal(loads, 1);
	assert.equal(window.document.documentElement.classList.contains('wp-seen-posts-searching-unseen'), true);
	addPosts(Array.from({ length: 10 }, (_, index) => index + 11));
	await new Promise((resolve) => window.setTimeout(resolve, 5));
	assert.equal(loads, 2);
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-is-hidden').length, 19);
	assert.equal(window.document.documentElement.classList.contains('wp-seen-posts-searching-unseen'), true);

	addPosts([21, 22, 23, 24]);
	await new Promise((resolve) => window.setTimeout(resolve, 5));
	assert.equal(loads, 2);
	assert.equal(window.document.querySelectorAll('[data-seen-post-state="unseen"]').length, 5);
	assert.equal(window.document.documentElement.classList.contains('wp-seen-posts-searching-unseen'), false);
});

test('fills a viewport in one continuous run with an 87-post Seen history', async () => {
	const now = Math.floor(Date.now() / 1000);
	const history = Object.fromEntries(Array.from({ length: 87 }, (_, index) => [String(index + 1), now]));
	let loads = 0;
	const { window } = await boot(history, {
		postCount: 10,
		hasMorePages: true,
		unseenBatchSize: 5,
		unseenMaxBatchSize: 12,
		unseenViewportRatio: 0.9,
		beforeEval(currentWindow) {
			Object.defineProperty(currentWindow, 'innerHeight', { value: 800, configurable: true });
			currentWindow.WPPFIS = {
				container: currentWindow.document.querySelector('#postlist'),
				loadNext() { loads += 1; },
				setRequestHandler() {}
			};
		}
	});
	const feed = window.document.querySelector('#postlist');
	const empty = window.document.querySelector('.wp-seen-posts-empty');
	function addMeasuredPosts(ids, height) {
		const posts = ids.map((id) => {
			const post = window.document.createElement('li');
			post.id = `prologue-${id}`;
			post.className = `post post-${id}`;
			post.getBoundingClientRect = () => ({ height, top: 0, bottom: height });
			feed.appendChild(post);
			return post;
		});
		window.document.dispatchEvent(new window.CustomEvent('wpFeedPostsAdded', {
			detail: { container: feed, posts }
		}));
	}

	assert.equal(loads, 1);
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-reload-preview').length, 1);
	addMeasuredPosts([88, 89], 250);
	await new Promise((resolve) => window.setTimeout(resolve, 5));
	assert.equal(loads, 2);
	assert.equal(empty.hidden, false);
	assert.equal(empty.textContent, '2 unseen posts found — loading more…');

	addMeasuredPosts([90], 300);
	await new Promise((resolve) => window.setTimeout(resolve, 5));
	assert.equal(loads, 2);
	assert.equal(window.document.documentElement.classList.contains('wp-seen-posts-searching-unseen'), false);
	assert.equal(empty.hidden, true);
	assert.equal(window.document.querySelectorAll('[data-seen-post-state="unseen"]').length, 3);
});

test('restores the companion loader fallback after an automatic search failure', async () => {
	const now = Math.floor(Date.now() / 1000);
	const { window, loadMoreClicks } = await boot({ 1: now, 2: now }, {
		hasMorePages: true,
		reloadPreviewCount: 0
	});
	const controls = window.document.querySelector('.wp-pfis-controls');
	assert.equal(loadMoreClicks(), 1);
	assert.equal(window.document.documentElement.classList.contains('wp-seen-posts-searching-unseen'), true);

	const fallback = window.document.createElement('a');
	fallback.className = 'wp-pfis-pagination-fallback is-prominent';
	fallback.textContent = 'Continue loading posts';
	controls.appendChild(fallback);
	await new Promise((resolve) => window.setTimeout(resolve, 10));
	assert.equal(window.document.documentElement.classList.contains('wp-seen-posts-searching-unseen'), false);
	assert.equal(controls.hasAttribute('aria-busy'), false);
	assert.equal(fallback.textContent, 'Continue loading posts');
});

test('replaces the immediate loading status with caught up only after the feed is exhausted', async () => {
	const now = Math.floor(Date.now() / 1000);
	const { window } = await boot({ 1: now, 2: now, 3: now }, { hasMorePages: true });
	const empty = window.document.querySelector('.wp-seen-posts-empty');
	assert.equal(empty.hidden, true);
	assert.equal(empty.textContent, 'Loading unseen posts…');
	assert.equal(empty.classList.contains('wp-seen-posts-empty-loading'), false);
	assert.equal(empty.querySelector('button'), null);

	const feed = window.document.querySelector('#postlist');
	const card = window.document.createElement('li');
	card.id = 'prologue-3';
	card.className = 'post post-3';
	feed.appendChild(card);
	window.document.querySelector('.wp-pfis-load-more').remove();
	window.document.querySelector('.wp-pfis-sentinel').remove();
	window.document.dispatchEvent(new window.CustomEvent('wpFeedPostsAdded', { detail: { container: feed, posts: [card] } }));
	await new Promise((resolve) => window.setTimeout(resolve, 5));
	assert.equal(empty.hidden, false);
	assert.equal(empty.textContent, "You're all caught up.");
	assert.equal(empty.classList.contains('wp-seen-posts-empty-loading'), false);
});

test('keeps one labelled Seen preview and reports partial unseen discovery until it finishes', async () => {
	const now = Math.floor(Date.now() / 1000);
	const { window, loadMoreClicks } = await boot({ 1: now, 2: now, 3: now, 4: now }, { postCount: 4, hasMorePages: true, previewLoadingDelay: 10 });
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-is-hidden').length, 3);
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-reload-preview').length, 1);
	assert.equal(window.document.querySelector('.wp-seen-posts-reload-preview').dataset.seenPreviewLabel, 'Previously seen');
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-reload-preview > .wp-seen-posts-card-status .wp-seen-posts-public-count-is-seen').length, 1);
	const empty = window.document.querySelector('.wp-seen-posts-empty');
	assert.equal(empty.hidden, true);
	assert.equal(empty.textContent, 'Loading unseen posts…');
	assert.equal(loadMoreClicks(), 1);
	await new Promise((resolve) => window.setTimeout(resolve, 12));
	assert.equal(empty.hidden, false);
	assert.equal(empty.textContent, 'Finding unseen posts…');
	assert.equal(empty.classList.contains('wp-seen-posts-empty-loading'), true);
	assert.equal(empty.classList.contains('wp-seen-posts-empty-preview-loading'), true);

	const feed = window.document.querySelector('#postlist');
	const unseen = window.document.createElement('li');
	unseen.id = 'prologue-5';
	unseen.className = 'post post-5';
	feed.appendChild(unseen);
	window.document.dispatchEvent(new window.CustomEvent('wpFeedPostsAdded', { detail: { container: feed, posts: [unseen] } }));
	await new Promise((resolve) => window.setTimeout(resolve, 5));
	assert.equal(empty.hidden, false);
	assert.equal(empty.textContent, '1 unseen post found — loading more…');
	assert.equal(empty.classList.contains('wp-seen-posts-empty-searching'), true);
	assert.equal(empty.classList.contains('wp-seen-posts-empty-preview-loading'), false);
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-reload-preview').length, 1);
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-is-hidden').length, 3);

	const toggle = window.document.querySelector('.wp-seen-posts-toggle');
	toggle.click();
	toggle.click();
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-reload-preview').length, 0);
	assert.equal(window.document.querySelectorAll('.wp-seen-posts-is-hidden').length, 4);
	assert.equal(unseen.classList.contains('wp-seen-posts-is-hidden'), false);
});

test('keeps partial-result feedback visible when unseen content arrives quickly', async () => {
	const now = Math.floor(Date.now() / 1000);
	const { window } = await boot({ 1: now, 2: now }, { hasMorePages: true, previewLoadingDelay: 15 });
	const feed = window.document.querySelector('#postlist');
	const unseen = window.document.createElement('li');
	unseen.id = 'prologue-3';
	unseen.className = 'post post-3';
	feed.appendChild(unseen);
	window.document.dispatchEvent(new window.CustomEvent('wpFeedPostsAdded', { detail: { container: feed, posts: [unseen] } }));
	await new Promise((resolve) => window.setTimeout(resolve, 20));
	const empty = window.document.querySelector('.wp-seen-posts-empty');
	assert.equal(empty.hidden, false);
	assert.equal(empty.textContent, '1 unseen post found — loading more…');
	assert.equal(empty.classList.contains('wp-seen-posts-empty-preview-loading'), false);
});

test('reset clears only Seen history and re-observes loaded cards', async () => {
	const now = Math.floor(Date.now() / 1000);
	let preserved = 0;
	const { window, observer } = await boot({ 1: now }, {
		publicCounts: {
			preserveHistoryBeforeReset() { preserved += 1; },
			register() {},
			setPersonalState(root, seen) {
				root.querySelectorAll('.wp-seen-posts-public-count').forEach((node) => {
					node.dataset.personalSeenState = seen ? 'seen' : 'unseen';
				});
			}
		}
	});
	window.localStorage.setItem('unrelated', 'keep');
	window.document.querySelector('.wp-seen-posts-reset').click();
	const oldCard = window.document.querySelector('#prologue-1');
	assert.equal(window.localStorage.getItem('wp_seen_posts_v1'), null);
	assert.equal(window.localStorage.getItem('unrelated'), 'keep');
	assert.equal(oldCard.dataset.seenPostState, 'unseen');
	assert.equal(oldCard.classList.contains('wp-seen-posts-is-hidden'), false);
	assert.equal(oldCard.classList.contains('wp-seen-posts-position-context'), true);
	assert.equal(oldCard.querySelector('.wp-seen-posts-public-count').dataset.personalSeenState, 'unseen');
	assert.equal(observer.observed.has(oldCard), true);
	assert.equal(preserved, 1);
});

 test('updated PFIS uses a scoped warm response and immediate search feedback', async () => {
 const now = Math.floor(Date.now() / 1000);
 let handler, loads = 0, originalFetch;
 const { window } = await boot({ 1: now, 2: now }, {
  hasMorePages: true, previewLoadingDelay: 0, unseenPrefetchPageLimit: 6,
  homePostIndex: [1, 2, 3, 4], maxPages: 2,
  beforeEval(w) {
   originalFetch = w.fetch = async () => ({ ok: true, clone() { return this; } });
   w.WPPFIS = { container: w.document.querySelector('#postlist'),
    setRequestHandler(value) { handler = value; }, loadNext() { loads++; } };
  }
 });
 assert.equal(window.fetch, originalFetch);
 assert.equal(loads, 1);
 assert.equal(typeof handler, 'function');
 assert.equal((await handler('https://example.com/page/2/', {})).ok, true);
 assert.equal(window.document.querySelector('.wp-seen-posts-empty').hidden, false);
 assert.equal(window.document.querySelector('.wp-seen-posts-empty').textContent, 'Finding unseen posts…');
 window.close();
});

test('history total includes stored posts absent from the loaded feed', async () => {
 const now = Math.floor(Date.now() / 1000);
 const history = Object.fromEntries(Array.from({length:100},(_,i)=>[i+10,now]));
 const {window}=await boot(history);
 assert.equal(window.document.querySelector('.wp-seen-posts-toggle').textContent,'Show seen (100)');
 assert.equal(window.document.querySelector('.wp-seen-posts-toggle').disabled,false);
 assert.equal(window.document.querySelector('.wp-seen-posts-history-total'),null);
 assert.equal(window.document.querySelectorAll('.wp-seen-posts-is-seen').length,0);
 window.close();
});

test('Show mode survives the archive restart without hiding or skipping old posts', async () => {
 const now=Math.floor(Date.now()/1000);let requests=0;
 const {window,loadMoreClicks}=await boot({1:now,2:now,3:now,4:now},{
  url:'https://example.com/#wp-seen-all',hasMorePages:true,unseenPrefetchPageLimit:6,
  homePostIndex:[1,2,3,4,5,6],maxPages:3,
  beforeEval(w){
   w.fetch=async()=>{requests++;};
   w.eval(earlyHide);
   assert.equal(w.WPSeenPostsEarlyHide,undefined);
  }
 });
 assert.equal(window.document.querySelector('.wp-seen-posts-toggle').textContent,'Hide seen');
 assert.equal(window.document.querySelectorAll('.wp-seen-posts-is-hidden').length,0);
 assert.equal(window.document.querySelectorAll('.wp-seen-posts-reload-preview').length,0);
 assert.equal(requests,0);assert.equal(loadMoreClicks(),0);
 assert.equal(window.location.hash,'');
 const card=window.document.createElement('li');card.id='prologue-3';card.className='post';
 const feed=window.document.querySelector('#postlist');feed.appendChild(card);
 window.document.dispatchEvent(new window.CustomEvent('wpFeedPostsAdded',{detail:{container:feed,posts:[card]}}));
 await new Promise(r=>window.setTimeout(r,5));
 assert.equal(card.classList.contains('wp-seen-posts-is-hidden'),false);
 assert.equal(window.document.querySelector('.wp-seen-posts-toggle').textContent,'Hide seen');
 window.close();
});

test('button history total updates after cross-tab history changes',async()=>{
 const now=Math.floor(Date.now()/1000);const {window}=await boot({1:now});
 window.document.dispatchEvent(new window.Event('visibilitychange'));
 window.dispatchEvent(new window.StorageEvent('storage',{key:'wp_seen_posts_v1',newValue:JSON.stringify({1:now,50:now,51:now})}));
 assert.equal(window.document.querySelector('.wp-seen-posts-toggle').textContent,'Show seen (3)');window.close();
});

test('visited filtering defaults to visible and does not request more pages', async () => {
	const now = Math.floor(Date.now() / 1000);
	const { dom, window, observer, loadMoreClicks } = await boot({ 1: now, 2: now }, {
		visitVisibility: 'filter',
		hasMorePages: true,
		beforeEval(win) {
			win.fetch = () => { assert.fail('The visibility filter called fetch'); };
		}
	});
	const { document } = window;
	const toggle = document.querySelector('.wp-seen-visited-controls button.wp-seen-visited-toggle');
	const first = document.querySelector('#prologue-1');
	const empty = document.querySelector('.wp-seen-visited-empty');
	assert.ok(observer);
	assert.equal(toggle.textContent, 'Hide seen');
	assert.equal(toggle.getAttribute('aria-controls'), 'postlist');
	assert.ok(first.classList.contains('wp-seen-posts-is-seen'));
	assert.equal(first.querySelector('.wp-seen-posts-card-status-new'), null);
	assert.equal(first.getAttribute('aria-hidden'), 'false');
	toggle.click();
	assert.equal(toggle.textContent, 'Show seen');
	assert.equal(first.getAttribute('aria-hidden'), 'true');
	assert.equal(window.localStorage.getItem('wp_seen_posts_v1_hide_visited'), '1');
	assert.equal(empty.hidden, false);
	assert.equal(loadMoreClicks(), 0);
	assert.equal(empty.querySelector('[role="status"]').textContent, '2 visited posts hidden. Load more to look for unseen posts.');
	assert.equal(empty.querySelector('button').textContent, 'Show seen');
	empty.querySelector('button').click();
	assert.equal(document.activeElement, toggle);
	assert.equal(first.getAttribute('aria-hidden'), 'false');
	assert.equal(window.localStorage.getItem('wp_seen_posts_v1_hide_visited'), '0');
	dom.window.close();
});

test('a saved visited preference hides matching cards before paint and as they are appended', async () => {
	const now = Math.floor(Date.now() / 1000);
	const { dom, window } = await boot({ 1: now, 3: now }, {
		visitVisibility: 'filter',
		beforeEval(win) {
			win.localStorage.setItem('wp_seen_posts_v1_hide_visited', '1');
			win.wpSeenPostsEarlyConfig = { visitVisibility: 'filter', previewSelector: '#postlist > li.post' };
			win.fetch = () => { assert.fail('The early filter called fetch'); };
			win.eval(earlyHide);
			assert.ok(win.document.querySelector('#prologue-1').classList.contains('wp-seen-posts-prehidden'));
		}
	});
	const { document } = window;
	const feed = document.querySelector('#postlist');
	assert.equal(document.querySelector('#prologue-1').getAttribute('aria-hidden'), 'true');
	assert.equal(document.querySelector('#prologue-2').getAttribute('aria-hidden'), null);
	feed.insertAdjacentHTML('beforeend', '<li id="prologue-3" class="post post-3">Post 3</li>');
	await Promise.resolve();
	assert.equal(document.querySelector('#prologue-3').getAttribute('aria-hidden'), 'true');
	window.localStorage.setItem('wp_seen_posts_v1', JSON.stringify({ 1: now, 2: now, 3: now }));
	window.dispatchEvent(new window.PageTransitionEvent('pageshow', { persisted: true }));
	assert.equal(document.querySelector('#prologue-2').getAttribute('aria-hidden'), 'true');
	const empty = document.querySelector('.wp-seen-visited-empty');
	assert.equal(empty.hidden, false);
	feed.insertAdjacentHTML('beforeend', '<li id="prologue-4" class="post post-4">Unseen post</li>');
	await Promise.resolve();
	assert.equal(document.querySelector('#prologue-4').getAttribute('aria-hidden'), null);
	assert.equal(empty.querySelector('[role="status"]').textContent, '3 visited posts hidden');
	dom.window.close();
});

test('search always shows posts and blocked storage leaves the feed usable', async () => {
	const now = Math.floor(Date.now() / 1000);
	const search = await boot({ 1: now }, {
		visitVisibility: 'show',
		beforeEval(win) { win.localStorage.setItem('wp_seen_posts_v1_hide_visited', '1'); }
	});
	assert.equal(search.window.document.querySelector('.wp-seen-visited-toggle'), null);
	assert.equal(search.window.document.querySelector('#prologue-1').getAttribute('aria-hidden'), 'false');
	assert.equal(search.observer, undefined);
	search.dom.window.close();

	const blocked = await boot({}, {
		visitVisibility: 'filter',
		beforeEval(win) {
			delete win.IntersectionObserver;
			Object.defineProperty(win, 'localStorage', { get() { throw new Error('Storage blocked'); } });
		}
	});
	const toggle = blocked.window.document.querySelector('.wp-seen-visited-toggle');
	assert.equal(toggle.textContent, 'Hide seen');
	toggle.click();
	assert.equal(toggle.textContent, 'Show seen');
	assert.equal(blocked.window.document.querySelectorAll('.wp-seen-posts-is-hidden').length, 0);
	assert.match(blocked.window.document.querySelector('.wp-seen-visited-empty').textContent, /isn’t saving visit history/);
	blocked.dom.window.close();
});

test('explains a filter with no matching visits and reads the latest history on toggle', async () => {
	const { dom, window } = await boot({}, { visitVisibility: 'filter' });
	const { document } = window;
	const toggle = document.querySelector('.wp-seen-visited-controls button.wp-seen-visited-toggle');
	const empty = document.querySelector('.wp-seen-visited-empty');
	toggle.click();
	assert.match(empty.textContent, /Scroll through the feed/);
	assert.equal(empty.hidden, false);
	assert.equal(empty.querySelector('button').hidden, true);
	toggle.click();
	assert.equal(empty.hidden, true);

	// Simulate a post visit whose storage event has not yet reached this page.
	window.localStorage.setItem('wp_seen_posts_v1', JSON.stringify({ 1: Math.floor(Date.now() / 1000) }));
	toggle.click();
	assert.equal(document.querySelector('#prologue-1').getAttribute('aria-hidden'), 'true');
	assert.equal(document.querySelector('#prologue-2').getAttribute('aria-hidden'), 'false');
	assert.equal(empty.hidden, false);
	assert.match(empty.textContent, /1 visited post hidden/);
	assert.equal(empty.querySelector('button').hidden, true);
	dom.window.close();
});


test('makes the satellite-dish post’s individual page identifiable and reports its removal', async () => {
	const { dom, window } = await boot({}, {
		visitVisibility: 'filter',
		postStartId: 1625,
		beforeEval(win) {
			win.document.querySelector('#prologue-1625').insertAdjacentHTML(
				'afterbegin', '<h4><a class="thepermalink" href="/satellite-dish/" title="Permalink">Permalink</a></h4>'
			);
		}
	});
	const { document } = window;
	const link = document.querySelector('#prologue-1625 .thepermalink');
	const toggle = document.querySelector('.wp-seen-visited-controls button.wp-seen-visited-toggle');
	assert.equal(link.textContent, 'Open post');
	assert.equal(link.getAttribute('href'), '/satellite-dish/');
	toggle.click();
	assert.equal(link.closest('li').classList.contains('wp-seen-posts-is-hidden'), false);
	assert.match(document.querySelector('.wp-seen-visited-empty').textContent, /Scroll through the feed/);

	window.localStorage.setItem('wp_seen_posts_v1', JSON.stringify({ 1625: Math.floor(Date.now() / 1000) }));
	window.dispatchEvent(new window.PageTransitionEvent('pageshow', { persisted: true }));
	assert.equal(link.closest('li').classList.contains('wp-seen-posts-is-hidden'), true);
	assert.equal(document.querySelector('.wp-seen-visited-count [role="status"]').textContent, '1 visited post hidden');
	dom.window.close();
});

test('hides a newly visited post in the existing feed on notification or foreground return', async () => {
	let channel;
	const { dom, window } = await boot({}, {
		visitVisibility: 'filter',
		postStartId: 1625,
		beforeEval(win) {
			win.localStorage.setItem('wp_seen_posts_v1_hide_visited', '1');
			win.BroadcastChannel = class {
				constructor(name) {
					assert.equal(name, 'wp_seen_posts_v1:changed');
					channel = this;
				}
				close() { this.closed = true; }
			};
		}
	});
	const feed = window.document.querySelector('#postlist');
	const post = feed.querySelector('#prologue-1625');
	const otherPost = feed.querySelector('#prologue-1626');
	const now = Math.floor(Date.now() / 1000);
	window.localStorage.setItem('wp_seen_posts_v1', JSON.stringify({ 1625: now }));
	channel.onmessage();
	assert.equal(post.getAttribute('aria-hidden'), 'true');
	assert.equal(otherPost.getAttribute('aria-hidden'), null);

	window.dispatchEvent(new window.Event('pagehide'));
	assert.equal(channel.closed, true);
	window.localStorage.setItem('wp_seen_posts_v1', JSON.stringify({ 1625: now, 1626: now }));
	window.dispatchEvent(new window.PageTransitionEvent('pageshow', { persisted: true }));
	assert.equal(window.document.querySelector('#postlist'), feed);
	assert.equal(otherPost.getAttribute('aria-hidden'), 'true');
	assert.equal(channel.closed, undefined);
	dom.window.close();
});

test('scrolling records visible feed cards for the next Hide tap', async () => {
	const { dom, window, observer } = await boot({}, { visitVisibility: 'filter' });
	const doc = window.document;
	const first = doc.querySelector('#prologue-1');
	const next = doc.querySelector('#prologue-2');
	const toggle = doc.querySelector('.wp-seen-visited-toggle');
	const end = first.querySelector('.wp-seen-reading-end');
	observer.trigger(first, 0.65);
	observer.trigger(end, 1);
	observer.trigger(end, 0);
	await new Promise(resolve => window.setTimeout(resolve, 10));
	assert.equal(first.querySelector('.wp-seen-visited-marker'), null);
	observer.trigger(end, 1);
	await new Promise(resolve => window.setTimeout(resolve, 10));
	const seenFooter = first.querySelector('.wp-seen-posts-card-status-new');
	assert.equal(seenFooter.querySelector('.wp-seen-visited-marker').textContent, 'Seen');
	assert.equal(seenFooter.querySelector('.wp-seen-posts-public-value').textContent, '9');
	observer.trigger(next, 0.1);
	toggle.click();
	assert.equal(first.getAttribute('aria-hidden'), 'true');
	assert.equal(next.classList.contains('wp-seen-posts-is-hidden'), false);
	observer.trigger(next.querySelector('.wp-seen-reading-end'), 1);
	await new Promise(resolve => window.setTimeout(resolve, 10));
	observer.trigger(next, 0, -1);
	assert.equal(next.getAttribute('aria-hidden'), 'false');
	assert.equal(doc.querySelector('.wp-seen-visited-apply'), null);
	const anchor = doc.createElement('li');
	next.after(anchor);
	anchor.getClientRects = () => [{}];
	anchor.getBoundingClientRect = () => ({top: next.getAttribute('aria-hidden') === 'true' ? -290 : 10});
	next.getBoundingClientRect = () => ({height: 300, bottom: -1, top: -301});
	let correction;
	window.scrollBy = options => { correction = options.top; };
	observer.trigger(next, 0, -1);
	assert.equal(next.getAttribute('aria-hidden'), 'true');
	assert.equal(correction, -300);
	await new Promise(resolve => window.setTimeout(resolve, 5));
	assert.deepEqual(Object.keys(JSON.parse(window.localStorage.getItem('wp_seen_posts_v1'))), ['1', '2']);
	dom.window.close();
});


test('the active filter only removes newly viewed cards safely below the viewport', async () => {
	const { dom, window, observer } = await boot({}, { visitVisibility: 'filter' });
	const doc = window.document;
	const card = doc.querySelector('#prologue-1');
	doc.querySelector('.wp-seen-visited-toggle').click();
	observer.trigger(card.querySelector('.wp-seen-reading-end'), 1);
	await new Promise(resolve => window.setTimeout(resolve, 10));
	observer.trigger(card, 0, -1);
	assert.equal(card.getAttribute('aria-hidden'), 'false');

	const below = window.innerHeight + 1;
	card.getBoundingClientRect = () => ({ top: below, height: 300 });
	observer.trigger(card, 0, below + 300);
	assert.equal(card.getAttribute('aria-hidden'), 'false', 'keep the card if hiding it could clamp scroll position');

	Object.defineProperty(doc.documentElement, 'scrollHeight', { value: window.innerHeight + 500 });
	observer.trigger(card, 0, below + 300);
	assert.equal(card.getAttribute('aria-hidden'), 'true');
	assert.ok(!observer.observed.has(card));
	dom.window.close();
});
