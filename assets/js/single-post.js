(function () {
	'use strict';

	var config = window.wpSeenSinglePostConfig || {};
	var i18n = config.i18n || {};
	var publicCounts = window.WPSeenPublicCounts;
	var gamification = window.WPSeenGamification;
	var storageKey = config.storageKey || 'wp_seen_posts_v1';
	var postId = String(Math.floor(Number(config.postId) || 0));
	if (!/^[1-9]\d*$/.test(postId)) return;

	var timer = null;
	var recorded = false;
	var waitingForDocument = config.early && document.readyState === 'loading';
	var pendingVisit = null;
	var status = null;
	var toast = null;
	var toastTimer = null;

	function safeNumber(value, fallback) {
		value = Number(value);
		return Number.isFinite(value) && value > 0 ? value : fallback;
	}

	function normalizeHistory(parsed) {
		if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') return {};
		var cutoff = Math.floor(Date.now() / 1000) - safeNumber(config.retentionDays, 365) * 86400;
		var max = Math.floor(safeNumber(config.maxEntries, 3000));
		var entries = [];
		Object.keys(parsed).forEach(function (id) {
			var timestamp = Number(parsed[id]);
			if (/^[1-9]\d*$/.test(id) && Number.isFinite(timestamp) && timestamp >= cutoff) entries.push([id, Math.floor(timestamp)]);
		});
		if (entries.length > max) {
			entries.sort(function (a, b) { return b[1] - a[1]; });
			entries.length = max;
		}
		var clean = {};
		entries.forEach(function (entry) { clean[entry[0]] = entry[1]; });
		return clean;
	}

	function readStoredHistory(storage) {
		var raw = storage.getItem(storageKey);
		if (!raw) return {};
		try { return normalizeHistory(JSON.parse(raw)); } catch (error) { return {}; }
	}

	function readMilestones() {
		if (!Array.isArray(config.badges)) return [];
		return config.badges.map(function (badge) {
			return {
				key: badge && typeof badge.key === 'string' ? badge.key : '',
				type: badge && badge.type === 'streak' ? 'streak' : 'seen_count',
				threshold: Math.floor(Number(badge && badge.threshold) || 0),
				label: badge && typeof badge.label === 'string' ? badge.label : '',
				description: badge && typeof badge.description === 'string' ? badge.description : '',
				alt: badge && typeof badge.alt === 'string' ? badge.alt : '',
				url: badge && typeof badge.url === 'string' ? badge.url : ''
			};
		}).filter(function (badge) {
			return badge.key && badge.threshold > 0 && badge.label && badge.description && badge.url;
		}).sort(function (a, b) { return a.threshold - b.threshold; });
	}

	var milestones = readMilestones();

	function createImage(milestone, className, size) {
		var image = document.createElement('img');
		image.className = className;
		image.src = milestone.url;
		image.alt = milestone.alt || milestone.label;
		image.width = size;
		image.height = size;
		image.decoding = 'async';
		return image;
	}

	function findPostRoot() {
		var selectors = ['#post-' + postId, '#prologue-' + postId, 'article.post', 'main article', '.hentry', '#content'];
		for (var index = 0; index < selectors.length; index += 1) {
			var root = document.querySelector(selectors[index]);
			if (root) return root;
		}
		return document.body;
	}

	function findStatusHost() {
		var root = findPostRoot();
		var content = root.querySelector('#content-' + postId + ', .postcontent, .entry-content, .post-content, [itemprop="articleBody"]') || root;
		var like = content.querySelector('.wpulike');
		var meta = content.querySelector('.jp-post-views-single-meta, .stats_counter.sd-content');
		if (like) {
			var actionRow = like.parentElement && like.parentElement.classList.contains('wp-seen-posts-single-action-row')
				? like.parentElement
				: null;
			if (!actionRow) {
				actionRow = document.createElement('div');
				actionRow.className = 'wp-seen-posts-single-action-row';
				like.parentNode.insertBefore(actionRow, like);
				actionRow.appendChild(like);
			}
			if (meta && meta.parentElement !== actionRow) actionRow.appendChild(meta);
			actionRow.classList.add('wp-seen-posts-single-meta-host');
			return { element: actionRow, inline: true };
		}
		if (meta) {
			meta.classList.add('wp-seen-posts-single-meta-host');
			return { element: meta, inline: true };
		}
		return { element: content, inline: false };
	}

	function showUnlockToast(milestone) {
		if (!document.body || !milestone) return;
		if (toastTimer) window.clearTimeout(toastTimer);
		if (toast) toast.remove();
		toast = document.createElement('div');
		toast.className = 'wp-seen-posts-unlock-toast';
		toast.setAttribute('role', 'status');
		toast.setAttribute('aria-live', 'polite');
		toast.appendChild(createImage(milestone, 'wp-seen-posts-unlock-image', 48));
		var copy = document.createElement('span');
		var heading = document.createElement('strong');
		heading.textContent = i18n.achievementUnlocked || 'Achievement unlocked!';
		copy.appendChild(heading);
		copy.appendChild(document.createTextNode(' ' + milestone.description));
		toast.appendChild(copy);
		document.body.appendChild(toast);
		window.setTimeout(function () { if (toast) toast.classList.add('is-visible'); }, 0);
		toastTimer = window.setTimeout(function () {
			if (!toast) return;
			toast.classList.remove('is-visible');
			var oldToast = toast;
			toastTimer = window.setTimeout(function () { oldToast.remove(); }, 180);
			toast = null;
		}, 2400);
	}

	function renderStatus(isSeen) {
		var host = findStatusHost();
		if (!host.element) return;
		if (!status) status = document.createElement('div');
		status.className = 'wp-seen-posts-single-status' + (host.inline ? ' wp-seen-posts-single-status-inline' : '');
		status.setAttribute('role', 'status');
		status.setAttribute('aria-live', 'polite');
		var root = findPostRoot();
		if (publicCounts && typeof publicCounts.ensure === 'function') publicCounts.ensure(root, postId);
		var publicCounter = root.querySelector('.wp-seen-posts-public-count-wrap');
		if (publicCounter) {
			publicCounter.classList.add('wp-seen-posts-public-count-inline');
			if (publicCounter.parentElement !== status) status.appendChild(publicCounter);
			if (publicCounts && typeof publicCounts.setPersonalState === 'function') publicCounts.setPersonalState(publicCounter, isSeen);
		}
		if (publicCounter && status.parentElement !== host.element) host.element.appendChild(status);
	}

	function recordPost() {
		timer = null;
		if (recorded || document.visibilityState !== 'visible') return;
		var history = {};
		var unlocked = null;
		var wasNew = false;
		try {
			var storage = window.localStorage;
			history = readStoredHistory(storage);
			if (!Object.prototype.hasOwnProperty.call(history, postId)) {
				history[postId] = Math.floor(Date.now() / 1000);
				history = normalizeHistory(history);
				storage.setItem(storageKey, JSON.stringify(history));
				wasNew = true;
			}
			if (wasNew) {
				var count = Object.keys(history).length;
				milestones.forEach(function (milestone) {
					if (milestone.type === 'seen_count' && count === milestone.threshold) unlocked = milestone;
				});
			}
		} catch (error) {
			return;
		}
		recorded = true;
		if (wasNew && config.early && typeof window.BroadcastChannel === 'function') {
			try {
				var visitChannel = new window.BroadcastChannel(storageKey + ':changed');
				try { visitChannel.postMessage(null); } finally { visitChannel.close(); }
			} catch (error) {}
		}
		if (waitingForDocument) pendingVisit = { history: history, wasNew: wasNew, unlocked: unlocked };
		else publishVisit(history, wasNew, unlocked);
	}

	function publishVisit(history, wasNew, unlocked) {
		renderStatus(true);
		if (wasNew) {
			var qualifies = true;
			if (publicCounts && typeof publicCounts.queue === 'function') qualifies = publicCounts.queue(postId) !== false;
			if (qualifies && gamification && typeof gamification.recordSeen === 'function') {
				var result = gamification.recordSeen(postId, Object.keys(history).length);
				if (result && Array.isArray(result.unlocked) && result.unlocked.length) {
					var unlockedKey = result.unlocked[result.unlocked.length - 1];
					milestones.forEach(function (milestone) {
						if (milestone.key === unlockedKey) unlocked = milestone;
					});
				}
			}
		}
		if (unlocked) showUnlockToast(unlocked);
		document.dispatchEvent(new window.CustomEvent('wpSeenSinglePostRecorded', {
			detail: { postId: postId, total: Object.keys(history).length, unlocked: unlocked ? unlocked.key : '', wasNew: wasNew }
		}));
	}

	function schedule() {
		if (recorded || timer || document.visibilityState !== 'visible') return;
		if (config.dwellTime === 0) recordPost();
		else timer = window.setTimeout(recordPost, safeNumber(config.dwellTime, 1000));
	}

	document.addEventListener('visibilitychange', function () {
		if (document.visibilityState === 'visible') schedule();
		else if (timer) {
			window.clearTimeout(timer);
			timer = null;
		}
	});
	if (config.early) window.addEventListener('pageshow', schedule);
	window.addEventListener('pagehide', function () {
		if (timer) window.clearTimeout(timer);
		timer = null;
	});

	var initiallySeen = false;
	try {
		initiallySeen = Object.prototype.hasOwnProperty.call(readStoredHistory(window.localStorage), postId);
	} catch (error) {}
	if (waitingForDocument) {
		document.addEventListener('DOMContentLoaded', function () {
			waitingForDocument = false;
			publicCounts = window.WPSeenPublicCounts;
			gamification = window.WPSeenGamification;
			if (pendingVisit) {
				publishVisit(pendingVisit.history, pendingVisit.wasNew, pendingVisit.unlocked);
				pendingVisit = null;
			} else renderStatus(initiallySeen);
		}, { once: true });
	} else renderStatus(initiallySeen);
	schedule();
}());
