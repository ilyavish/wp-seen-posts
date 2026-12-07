(function () {
	'use strict';

	var config = window.wpSeenPostsConfig || {};
	var adapters = window.WPSeenPostsAdapters;
	var publicCounts = window.WPSeenPublicCounts;
	var gamification = window.WPSeenGamification;
	var visitVisibility = config.visitVisibility;
	var visitMode = visitVisibility === 'filter' || visitVisibility === 'show';
	var visitFilter = visitVisibility === 'filter';
	if (!adapters || (!visitMode && !('IntersectionObserver' in window))) return;
	var timing = window.WPSeenPostsTiming;
	if (!timing || typeof timing !== 'object') timing = {};
	if (!timing.marks || typeof timing.marks !== 'object') timing.marks = {};
	if (!timing.details || typeof timing.details !== 'object') timing.details = {};
	window.WPSeenPostsTiming = timing;

	function markTiming(name, detail) {
		var now = window.performance && typeof window.performance.now === 'function'
			? window.performance.now()
			: Date.now();
		if (!Object.prototype.hasOwnProperty.call(timing.marks, name)) timing.marks[name] = now;
		if (detail && typeof detail === 'object') timing.details[name] = detail;
		if (window.performance && typeof window.performance.mark === 'function') {
			try { window.performance.mark('wp-seen-posts:' + name); } catch (error) {}
		}
	}

	function safeNumber(value, fallback) {
		value = Number(value);
		return Number.isFinite(value) && value > 0 ? value : fallback;
	}

	function visibilityThreshold() {
		return Math.min(1, Math.max(0.05, safeNumber(config.threshold, 0.5)));
	}

	function observerThresholds(maximum) {
		var thresholds = [0];
		var step = 0.05;
		for (var value = step; value < maximum; value += step) thresholds.push(Number(value.toFixed(2)));
		thresholds.push(maximum);
		return thresholds;
	}

	function hasEnoughVisibility(entry, threshold) {
		var cardHeight = Math.max(0, entry.boundingClientRect.height || 0);
		var visibleHeight = Math.max(0, entry.intersectionRect.height || 0);
		var availableHeight = Math.max(0, window.innerHeight || document.documentElement.clientHeight || 0);
		var requiredHeight = Math.min(cardHeight, availableHeight) * threshold;
		return entry.isIntersecting && visibleHeight >= requiredHeight;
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

	function readHistory(preloaded) {
		try {
			var parsed = typeof preloaded === 'undefined' ? JSON.parse(window.localStorage.getItem(config.storageKey || 'wp_seen_posts_v1') || '{}') : preloaded;
			return normalizeHistory(parsed);
		} catch (error) { return {}; }
	}

	function mergeHistories(base, additions) {
		var merged = {};
		[base, additions].forEach(function (source) {
			if (!source || Array.isArray(source) || typeof source !== 'object') return;
			Object.keys(source).forEach(function (id) {
				var timestamp = Number(source[id]);
				if (!/^[1-9]\d*$/.test(id) || !Number.isFinite(timestamp)) return;
				timestamp = Math.floor(timestamp);
				if (!Object.prototype.hasOwnProperty.call(merged, id) || timestamp > merged[id]) merged[id] = timestamp;
			});
		});
		return merged;
	}

	function readMilestones() {
		if (!Array.isArray(config.badges)) return [];
		return config.badges.map(function (badge) {
			return {
				key: badge && typeof badge.key === 'string' ? badge.key : '',
				type: badge && ['streak', 'like_count'].indexOf(badge.type) !== -1 ? badge.type : 'seen_count',
				threshold: Math.floor(Number(badge && badge.threshold) || 0),
				label: badge && typeof badge.label === 'string' ? badge.label : '',
				requirement: badge && typeof badge.requirement === 'string' ? badge.requirement : '',
				description: badge && typeof badge.description === 'string' ? badge.description : '',
				lockedDescription: badge && typeof badge.locked_description === 'string' ? badge.locked_description : '',
				rarity: badge && typeof badge.rarity === 'string' ? badge.rarity : '',
				alt: badge && typeof badge.alt === 'string' ? badge.alt : '',
				url: badge && typeof badge.url === 'string' ? badge.url : ''
			};
		}).filter(function (badge) {
			return badge.key && badge.threshold > 0 && badge.label && badge.description && badge.url;
		});
	}

	function init() {
		markTiming('engine_started');
		var earlyHide = window.WPSeenPostsEarlyHide;
		if (earlyHide) earlyHide.stop();
		var adapter = adapters.detect(document, config);
		if (!adapter) {
			if (earlyHide) earlyHide.release();
			return;
		}

		var feed = adapter.feedContainer;
		var storageKey = config.storageKey || 'wp_seen_posts_v1';
		var preferenceKey = storageKey + '_hide_visited';
		var visitStorageUnavailable = false;
		function readVisitPreference(fallback) {
			try { return window.localStorage.getItem(preferenceKey) === '1'; } catch (error) {
				visitStorageUnavailable = true;
				return Boolean(fallback);
			}
		}
		var requiredVisibility = visibilityThreshold();
		/* The head bootstrap already parsed storage; reuse it instead of blocking reload with a second parse. */
		var history = readHistory(earlyHide && earlyHide.history);
		if (earlyHide) earlyHide.history = null;
		var historyAtLoad = new Set(Object.keys(history));
		var historyEntryCount = historyAtLoad.size;
		var milestones = readMilestones();
		var reloadPreviewIds = new Set();
		var reloadPreviewCount = Number(config.reloadPreviewCount);
		if (!Number.isFinite(reloadPreviewCount) || reloadPreviewCount < 0) reloadPreviewCount = 0;
		reloadPreviewCount = Math.floor(reloadPreviewCount);
		var initialPostIds = Array.prototype.map.call(adapter.posts || [], function (card) { return adapters.postId(card); }).filter(Boolean);
		if (!visitMode && initialPostIds.length && initialPostIds.every(function (id) { return historyAtLoad.has(id); })) {
			initialPostIds.slice(0, reloadPreviewCount).forEach(function (id) { reloadPreviewIds.add(id); });
		}
		var sessionSeen = new Set();
		var cards = new Map();
		var timers = new Map();
		var seenCardCount = 0;
		var hiddenCardCount = 0;
		var showSeen = visitMode ? !visitFilter || !readVisitPreference() : window.location.hash === '#wp-seen-all';
		var archiveStartUrl = normalizedPageUrl(config.archiveStartUrl || '');
		var startedAtArchiveBeginning = !archiveStartUrl || normalizedPageUrl(window.location.href) === archiveStartUrl;
		var archiveHasSkippedPages = false;
		var openingSeenArchive = false;
		var hiddenSessionSeen = new Set();
		var feedExhausted = config.hasMorePages === false;
		var infiniteReady = document.documentElement.classList.contains('wp-pfis-active');
		var writesSincePrune = 0;
		var historyWriteTimer = null;
		var historyDirty = false;
		var pendingHistory = {};
		var achievementSignature = '';
		var achievementRaritySignature = '';
		var achievementsInitialized = false;
		var milestoneToast = null;
		var milestoneToastTimer = null;
		var previewLoadingDelay = Math.max(0, Number(config.previewLoadingDelay) || 0);
		var previewLoadingTimer = null;
		var previewLoadingVisible = false;
		var loadingMessageDelay = Math.max(0, Number(config.loadingMessageDelay ?? 400) || 0);
		var loadingMessageTimer = null;
		var loadingMessageReady = false;
		var unseenPrefetchPageLimit = Math.max(0, Math.min(8, Math.floor(Number(config.unseenPrefetchPageLimit) || 0)));
		var unseenPrefetchConcurrency = Math.max(1, Math.min(6, Math.floor(Number(config.unseenPrefetchConcurrency) || 6)));
		var unseenSearchActive = false;
		var unseenSearchMode = 'viewport';
		var unseenSearchBaseline = 0;
		var unseenAdvancePending = false;
		var unseenSearchPagesRemaining = 0;
		var unseenBatchSize = Math.max(1, Math.min(10, Math.floor(Number(config.unseenBatchSize) || 5)));
		var unseenMaxBatchSize = Math.max(unseenBatchSize, Math.min(20, Math.floor(Number(config.unseenMaxBatchSize) || 12)));
		var unseenViewportRatio = Math.max(0.6, Math.min(1.5, Number(config.unseenViewportRatio) || 0.9));
		var unseenSearchPageLimit = Math.max(1, Math.min(12, Math.floor(Number(config.unseenSearchPageLimit) || 8)));
		var infiniteControlsObserver = null;
		var observedInfiniteControls = null;
		var nativeFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
		var warmedPageResponses = new Map();
		var warmedPageAliases = new Map();
		var restPostIndexUrl = normalizedPageUrl(config.restPostIndexUrl || '');
		var homePostIndex = Array.isArray(config.homePostIndex) ? config.homePostIndex.map(function (id) {
			return Number(id) > 0 ? String(Number(id)) : '';
		}).filter(Boolean) : [];
		var archiveMaxPages = Math.max(1, Math.floor(Number(config.maxPages) || 1));
		var homeIndexWarmupStarted = false;
		var requestBridgeInstalled = false;

		function normalizedPageUrl(value) {
			if (typeof value !== 'string' || !value) return '';
			try {
				var url = new URL(value, window.location.href);
				url.hash = '';
				return url.origin === window.location.origin && /^https?:$/.test(url.protocol) ? url.href : '';
			} catch (error) { return ''; }
		}

		function upcomingPageUrls(startUrl, count) {
			var normalized = normalizedPageUrl(startUrl);
			if (!normalized || count < 1) return [];
			var url = new URL(normalized);
			var pathMatch = url.pathname.match(/\/page\/(\d+)\/?$/);
			var queryPage = url.searchParams.get('paged');
			var firstPage = pathMatch ? Number(pathMatch[1]) : Number(queryPage);
			if (!Number.isSafeInteger(firstPage) || firstPage < 1) return [];
			var urls = [];
			var trailingSlash = pathMatch && /\/$/.test(url.pathname);
			for (var offset = 0; offset < count; offset += 1) {
				var candidate = new URL(url.href);
				var page = firstPage + offset;
				if (pathMatch) {
					candidate.pathname = candidate.pathname.replace(/\/page\/\d+\/?$/, '/page/' + page + (trailingSlash ? '/' : ''));
				} else candidate.searchParams.set('paged', String(page));
				urls.push(candidate.href);
			}
			return urls;
		}

		function pageNumberFromUrl(value) {
			var normalized = normalizedPageUrl(value);
			if (!normalized) return 0;
			var url = new URL(normalized);
			var pathMatch = url.pathname.match(/\/page\/(\d+)\/?$/);
			var page = pathMatch ? Number(pathMatch[1]) : Number(url.searchParams.get('paged'));
			return Number.isSafeInteger(page) && page > 0 ? page : 0;
		}

		function archivePageUrl(startUrl, targetPage) {
			var firstPage = pageNumberFromUrl(startUrl);
			if (!firstPage || targetPage < firstPage) return '';
			var urls = upcomingPageUrls(startUrl, targetPage - firstPage + 1);
			return urls[targetPage - firstPage] || '';
		}

		function requestUrl(input) {
			if (typeof input === 'string') return normalizedPageUrl(input);
			return input && typeof input.url === 'string' ? normalizedPageUrl(input.url) : '';
		}

		function abortError() {
			if (typeof DOMException === 'function') return new DOMException('The operation was aborted.', 'AbortError');
			var error = new Error('The operation was aborted.');
			error.name = 'AbortError';
			return error;
		}

		function waitForWarmedResponse(promise, signal) {
			if (!signal || typeof signal.addEventListener !== 'function') return promise;
			if (signal.aborted) return Promise.reject(abortError());
			return new Promise(function (resolve, reject) {
				function abort() { reject(abortError()); }
				signal.addEventListener('abort', abort, { once: true });
				promise.then(function (response) {
					signal.removeEventListener('abort', abort);
					resolve(response);
				}, function (error) {
					signal.removeEventListener('abort', abort);
					reject(error);
				});
			});
		}

		function installWarmedFetchBridge() {
			if (!nativeFetch) return false;
			if (requestBridgeInstalled || window.fetch.wpSeenPostsWarmBridge) return true;
			// PFIS remains the only code that parses and appends pages. This bridge merely
			// gives its ordered GET requests HTML that is already downloading or cached.
			var bridgedFetch = function (input, options) {
				var method = options && options.method
					? String(options.method).toUpperCase()
					: (input && input.method ? String(input.method).toUpperCase() : 'GET');
				var url = 'GET' === method ? requestUrl(input) : '';
				var warmed = url ? warmedPageResponses.get(url) : null;
				if (!warmed) return nativeFetch(input, options);
				warmedPageResponses.delete(url);
				var signal = options && options.signal ? options.signal : null;
				return waitForWarmedResponse(warmed, signal).then(function (response) {
					return response.clone();
				}).catch(function (error) {
					if (signal && signal.aborted) throw error;
					return nativeFetch(input, options);
				});
			};
			var loader = window.WPPFIS;
			if (loader && loader.container === feed && typeof loader.setRequestHandler === 'function') {
				loader.setRequestHandler(bridgedFetch);
				requestBridgeInstalled = true;
				return true;
			}
			// Compatibility with PFIS 1.0.1; the updated companion never patches fetch.
			bridgedFetch.wpSeenPostsWarmBridge = true;
			try { window.fetch = bridgedFetch; } catch (error) { return false; }
			return window.fetch === bridgedFetch;
		}

		function validatedArchiveResponse(response) {
			if (!response || !response.ok || typeof response.clone !== 'function') throw new Error('Unseen-page prefetch failed.');
			return response;
		}

		function postIdsFromValue(value) {
			if (typeof value !== 'string' || !value.trim()) return null;
			var ids = value.split(',').map(function (id) {
				id = Number(id.trim());
				return Number.isSafeInteger(id) && id > 0 ? String(id) : '';
			}).filter(Boolean);
			return ids.length ? ids : null;
		}

		function responsePostIds(response) {
			if (!response || !response.headers || typeof response.headers.get !== 'function') return null;
			return postIdsFromValue(response.headers.get('X-WP-Seen-Post-Ids'));
		}

		function metadataPostIds(html) {
			if (typeof html !== 'string') return null;
			var match = html.match(/<meta[^>]+name=["']wp-seen-post-ids["'][^>]+content=["']([^"']*)["'][^>]*>/i);
			return match ? postIdsFromValue(match[1]) : null;
		}

		function samePostIds(actual, expected) {
			return Array.isArray(actual)
				&& Array.isArray(expected)
				&& actual.length === expected.length
				&& actual.every(function (id, index) { return id === String(expected[index]); });
		}

		function isHiddenHistoryId(id) {
			return (historyAtLoad.has(id) && (!visitFilter || !sessionSeen.has(id))) || hiddenSessionSeen.has(id);
		}

		function inspectArchiveHtml(response, actualUrl, html) {
			var parsed = new DOMParser().parseFromString(html, 'text/html');
			var fetchedConfig = {
				theme: adapter.name === 'p2' || adapter.name === 'p2-resurrected' ? adapter.name : config.theme,
				selectors: adapter.name === 'manual' ? config.selectors : {}
			};
			var fetched = adapters.detect(parsed, fetchedConfig);
			if (!fetched || fetched.name !== adapter.name) throw new Error('The warmed archive markup was incompatible.');
			var companion = window.WPPFISAdapters && typeof window.WPPFISAdapters.detect === 'function'
				? window.WPPFISAdapters.detect(parsed, fetchedConfig)
				: null;
			var usefulCount = 0;
			fetched.posts.forEach(function (post) {
				var id = adapters.postId(post);
				if (id && !cards.has(id) && !isHiddenHistoryId(id)) usefulCount += 1;
			});
			return {
				response: response,
				url: actualUrl,
				nextUrl: normalizedPageUrl(companion && companion.nextPageUrl ? companion.nextPageUrl : ''),
				usefulCount: usefulCount
			};
		}

		function inspectArchiveResponse(response, actualUrl) {
			return response.clone().text().then(function (html) {
				markTiming('fallback_validation_body_read');
				return inspectArchiveHtml(response, actualUrl, html);
			});
		}

		function continueUsefulArchive(result, remainingPages, visited) {
			if (result.usefulCount > 0 || remainingPages <= 1 || !result.nextUrl || visited.has(result.nextUrl)) {
				return Promise.resolve(result);
			}
			return takePrewarmedOrRequest(result.nextUrl).then(function (nextResponse) {
				return firstUsefulArchiveResponse(nextResponse, result.nextUrl, remainingPages - 1, visited);
			});
		}

		function firstUsefulArchiveResponse(response, actualUrl, remainingPages, visited) {
			visited = visited || new Set();
			visited.add(actualUrl);
			return inspectArchiveResponse(response, actualUrl).then(function (result) {
				return continueUsefulArchive(result, remainingPages, visited);
			});
		}

		function prepareIndexedSelection(responsePromise, requestedUrl, targetUrl, expectedIds, expectedUsefulCount) {
			// Record a pending jump too: Show Seen may be tapped before it resolves.
			if (targetUrl !== requestedUrl) archiveHasSkippedPages = true;
			function acceptIndexedResponse(response, source, count) {
				markTiming('target_validated_from_' + source, { count: count });
				if (targetUrl !== requestedUrl) warmedPageAliases.set(requestedUrl, targetUrl);
				var targetPage = pageNumberFromUrl(targetUrl);
				if (expectedUsefulCount < unseenBatchSize && targetPage && targetPage < archiveMaxPages) {
					prewarmArchivePage(archivePageUrl(targetUrl, targetPage + 1));
				}
				return response;
			}

			return responsePromise.then(function (response) {
				var responseIds = responsePostIds(response);
				if (samePostIds(responseIds, expectedIds)) {
					return acceptIndexedResponse(response, 'header', responseIds.length);
				}
				if (responseIds) markTiming('target_header_mismatch');
				return response.clone().text().then(function (html) {
					markTiming('metadata_validation_body_read');
					var metadataIds = metadataPostIds(html);
					if (samePostIds(metadataIds, expectedIds)) {
						return acceptIndexedResponse(response, 'metadata', metadataIds.length);
					}
					markTiming('target_metadata_mismatch');
					var visited = new Set();
					visited.add(targetUrl);
					return continueUsefulArchive(
						inspectArchiveHtml(response, targetUrl, html),
						Math.min(3, unseenSearchPageLimit),
						visited
					);
				});
			}).then(function (result) {
				if (!result || !result.response) return result;
				if (result.url !== requestedUrl) {
					archiveHasSkippedPages = true;
					warmedPageAliases.set(requestedUrl, result.url);
				}
				if (result.usefulCount < unseenBatchSize) prewarmArchivePage(result.nextUrl);
				return result.response;
			}).catch(function () {
				if (targetUrl !== requestedUrl) warmedPageAliases.set(requestedUrl, targetUrl);
				return responsePromise;
			});
		}

		function archiveRequest(url, priority) {
			var options = {
				credentials: 'same-origin',
				headers: { Accept: 'text/html' }
			};
			if (priority) options.priority = priority;
			return nativeFetch(url, options).then(validatedArchiveResponse);
		}

		function prewarmArchivePage(url) {
			url = normalizedPageUrl(url);
			if (!url || warmedPageResponses.has(url)) return;
			var request = archiveRequest(url);
			warmedPageResponses.set(url, request);
			request.catch(function () {
				if (warmedPageResponses.get(url) === request) warmedPageResponses.delete(url);
			});
		}

		function takePrewarmedOrRequest(url) {
			var warmed = warmedPageResponses.get(url);
			if (!warmed) return archiveRequest(url);
			warmedPageResponses.delete(url);
			return warmed.catch(function () { return archiveRequest(url); });
		}

		function withTimeout(promise, milliseconds) {
			return new Promise(function (resolve, reject) {
				var timer = window.setTimeout(function () { reject(new Error('Post index timed out.')); }, milliseconds);
				promise.then(function (value) {
					window.clearTimeout(timer);
					resolve(value);
				}, function (error) {
					window.clearTimeout(timer);
					reject(error);
				});
			});
		}

		function targetPageFromIndex(indexedIds, baseRecordOffset, currentRecordOffset, firstNextPage, pageSize) {
			var validationOffset = currentRecordOffset - baseRecordOffset;
			var renderedIds = indexedIds.slice(validationOffset, validationOffset + initialPostIds.length);
			if (validationOffset < 0 || renderedIds.length !== initialPostIds.length || renderedIds.some(function (id, index) {
				return id !== initialPostIds[index];
			})) throw new Error('Post index did not match the rendered feed.');

			var lastIndexedRecord = baseRecordOffset + indexedIds.length;
			for (var page = firstNextPage; page <= archiveMaxPages; page += 1) {
				var pageOffset = (page - 1) * pageSize;
				if (pageOffset < baseRecordOffset || pageOffset >= lastIndexedRecord) break;
				var localOffset = pageOffset - baseRecordOffset;
				var pageIds = indexedIds.slice(localOffset, localOffset + pageSize);
				if (pageIds.some(function (id) { return !isHiddenHistoryId(id); })) return page;
			}

			var firstUnindexedPage = Math.floor(lastIndexedRecord / pageSize) + 1;
			return lastIndexedRecord >= archiveMaxPages * pageSize
				? archiveMaxPages
				: Math.min(archiveMaxPages, Math.max(firstNextPage, firstUnindexedPage));
		}

		function warmIndexedHomePage(startUrl) {
			if (homeIndexWarmupStarted || archiveMaxPages < 2) return false;
			var firstNextPage = pageNumberFromUrl(startUrl);
			var pageSize = Math.max(1, initialPostIds.length);
			if (!firstNextPage || !pageSize) return false;

			var currentPage = firstNextPage - 1;
			var currentRecordOffset = Math.max(0, (currentPage - 1) * pageSize);
			if (homePostIndex.length) {
				try {
					var embeddedTargetPage = targetPageFromIndex(homePostIndex, 0, currentRecordOffset, firstNextPage, pageSize);
					var embeddedTargetUrl = archivePageUrl(startUrl, embeddedTargetPage);
					if (!embeddedTargetUrl || !installWarmedFetchBridge()) return false;
					homeIndexWarmupStarted = true;
					var embeddedTargetIds = homePostIndex.slice((embeddedTargetPage - 1) * pageSize, embeddedTargetPage * pageSize);
					var embeddedUsefulCount = embeddedTargetIds.filter(function (id) { return !isHiddenHistoryId(id); }).length;
					markTiming('indexed_target_selected', { page: embeddedTargetPage, usefulCount: embeddedUsefulCount });
					var earlyTargetWarm = earlyHide && earlyHide.targetWarm;
					var canReuseEarlyWarm = earlyTargetWarm
						&& normalizedPageUrl(earlyTargetWarm.requestedUrl || '') === startUrl
						&& normalizedPageUrl(earlyTargetWarm.targetUrl || '') === embeddedTargetUrl
						&& earlyTargetWarm.promise && typeof earlyTargetWarm.promise.then === 'function';
					var embeddedSelection = canReuseEarlyWarm
						? Promise.resolve(earlyTargetWarm.promise).then(validatedArchiveResponse).catch(function () { return archiveRequest(embeddedTargetUrl, 'high'); })
						: archiveRequest(embeddedTargetUrl, 'high');
					if (earlyHide) earlyHide.targetWarm = null;
					embeddedSelection = prepareIndexedSelection(embeddedSelection, startUrl, embeddedTargetUrl, embeddedTargetIds, embeddedUsefulCount);
					warmedPageResponses.set(startUrl, embeddedSelection);
					embeddedSelection.catch(function () {});
					return true;
				} catch (error) {}
			}

			if (!restPostIndexUrl || !installWarmedFetchBridge()) return false;
			homeIndexWarmupStarted = true;
			var firstIndexPage = Math.floor(currentRecordOffset / 100) + 1;
			var remainingRecords = Math.max(pageSize, archiveMaxPages * pageSize - ((firstIndexPage - 1) * 100));
			var indexPageCount = Math.max(1, Math.min(3, Math.ceil(remainingRecords / 100)));
			var pageRequests = new Map();

			function requestArchive(url) {
				if (!pageRequests.has(url)) pageRequests.set(url, archiveRequest(url));
				return pageRequests.get(url);
			}

			var fallbackRequest = requestArchive(startUrl);
			fallbackRequest.catch(function () {});
			var predictedPage = Math.max(firstNextPage, Math.floor((historyAtLoad.size + hiddenSessionSeen.size) / pageSize) + 1);
			predictedPage = Math.min(archiveMaxPages, predictedPage);
			var predictedUrl = archivePageUrl(startUrl, predictedPage) || startUrl;
			requestArchive(predictedUrl).catch(function () {});

			var indexRequests = [];
			for (var offset = 0; offset < indexPageCount; offset += 1) {
				var indexUrl = new URL(restPostIndexUrl);
				indexUrl.searchParams.set('per_page', '100');
				indexUrl.searchParams.set('page', String(firstIndexPage + offset));
				indexUrl.searchParams.set('_fields', 'id');
				indexRequests.push(nativeFetch(indexUrl.href, {
					credentials: 'same-origin',
					headers: { Accept: 'application/json' }
				}).then(function (response) {
					if (!response || !response.ok || typeof response.json !== 'function') throw new Error('Post index failed.');
					return response.json();
				}));
			}

			var selection = withTimeout(Promise.all(indexRequests), 3500).then(function (chunks) {
				var indexedIds = [];
				chunks.forEach(function (rows) {
					if (!Array.isArray(rows)) throw new Error('Post index was invalid.');
					rows.forEach(function (row) {
						if (row && Number(row.id) > 0) indexedIds.push(String(Number(row.id)));
					});
				});
				var baseRecordOffset = (firstIndexPage - 1) * 100;
				var targetPage = targetPageFromIndex(indexedIds, baseRecordOffset, currentRecordOffset, firstNextPage, pageSize);
				var targetUrl = archivePageUrl(startUrl, targetPage);
				if (!targetUrl) throw new Error('The unseen archive page was invalid.');
				var targetLocalOffset = (targetPage - 1) * pageSize - baseRecordOffset;
				var targetIds = indexedIds.slice(targetLocalOffset, targetLocalOffset + pageSize);
				var usefulCount = targetIds.filter(function (id) { return !isHiddenHistoryId(id); }).length;
				markTiming('rest_index_target_selected', { page: targetPage, usefulCount: usefulCount });
				return prepareIndexedSelection(requestArchive(targetUrl), startUrl, targetUrl, targetIds, usefulCount);
			}).catch(function () {
				return fallbackRequest;
			});

			warmedPageResponses.set(startUrl, selection);
			selection.catch(function () {});
			return true;
		}

		function warmUpcomingPages(startUrl) {
			if (!nativeFetch || unseenPrefetchPageLimit < 1 || warmedPageResponses.size) return;
			startUrl = normalizedPageUrl(startUrl);
			if (!startUrl) return;
			if (warmIndexedHomePage(startUrl)) return;
			var pageSize = Math.max(1, initialPostIds.length);
			var estimatedPages = Math.max(1, Math.ceil(historyAtLoad.size / pageSize));
			var urls = upcomingPageUrls(startUrl, Math.min(unseenPrefetchPageLimit, estimatedPages));
			if (!urls.length || !installWarmedFetchBridge()) return;
			var tasks = urls.map(function (url) {
				var resolveTask;
				var rejectTask;
				var request = new Promise(function (resolve, reject) {
					resolveTask = resolve;
					rejectTask = reject;
				});
				warmedPageResponses.set(url, request);
				request.catch(function () {});
				return { url: url, resolve: resolveTask, reject: rejectTask };
			});

			function runNextWarmTask() {
				var task = tasks.shift();
				if (!task) return;
				archiveRequest(task.url).then(function (response) {
					task.resolve(response);
				}).catch(function (error) {
					warmedPageResponses.delete(task.url);
					task.reject(error);
				}).then(runNextWarmTask);
			}

			var workerCount = Math.min(unseenPrefetchConcurrency, tasks.length);
			for (var worker = 0; worker < workerCount; worker += 1) {
				runNextWarmTask();
			}
		}

		function flushHistory(forcePrune) {
			if (historyWriteTimer) window.clearTimeout(historyWriteTimer);
			historyWriteTimer = null;
			if (!forcePrune && !historyDirty) return;
			var previousCount = historyEntryCount;
			var wroteHistory = false;
			try {
				/* Merge only this tab's pending additions into the latest stored value. This
				 * preserves posts recorded by other tabs without resurrecting a reset. */
				history = mergeHistories(readHistory(), pendingHistory);
				if (forcePrune || writesSincePrune >= 25) {
					history = normalizeHistory(history);
					writesSincePrune = 0;
				}
				historyEntryCount = Object.keys(history).length;
				window.localStorage.setItem(storageKey, JSON.stringify(history));
				pendingHistory = {};
				wroteHistory = true;
				document.dispatchEvent(new CustomEvent('wpSeenHistoryChanged'));
			} catch (error) {}
			historyDirty = !wroteHistory && Object.keys(pendingHistory).length > 0;
			if (previousCount !== historyEntryCount) updateUi();
		}

		function syncHistoryFromStorage(storedValue) {
			var previousCount = historyEntryCount;
			var storedHistory;
			if (typeof storedValue === 'string' || storedValue === null) {
				try { storedHistory = normalizeHistory(JSON.parse(storedValue || '{}')); }
				catch (error) { storedHistory = {}; }
			} else storedHistory = readHistory();
			history = mergeHistories(storedHistory, pendingHistory);
			historyEntryCount = Object.keys(history).length;
			if (visitMode) {
				historyAtLoad = new Set(Object.keys(history));
				cards.forEach(function (card, id) {
					var seen = historyAtLoad.has(id);
					if (seen && card.dataset.seenPostState !== 'seen') setSeen(card, id, true, true);
					if (!seen && card.dataset.seenPostState === 'seen') {
						seenCardCount -= 1;
						sessionSeen.delete(id);
						hiddenSessionSeen.delete(id);
						observeUnreadCard(card);
						card.dataset.seenPostState = 'unseen';
						card.classList.remove('wp-seen-posts-is-seen');
						if (publicCounts && typeof publicCounts.setPersonalState === 'function') publicCounts.setPersonalState(card, false);
						applyCardVisibility(card, id);
					}
				});
				updateUi();
			} else if (previousCount !== historyEntryCount) updateUi();
		}

		function syncVisitFilter() {
			if (visitFilter) {
				var show = !readVisitPreference(!showSeen);
				if (show !== showSeen) {
					showSeen = show;
					cards.forEach(function (card, id) { applyCardVisibility(card, id); });
				}
			}
			syncHistoryFromStorage();
		}

		var visitChannel = null;
		function listenForVisits() {
			if (visitChannel || !visitMode || document.visibilityState !== 'visible' || typeof window.BroadcastChannel !== 'function') return;
			try {
				visitChannel = new window.BroadcastChannel(storageKey + ':changed');
				visitChannel.onmessage = syncVisitFilter;
			} catch (error) {}
		}

		function stopListeningForVisits() {
			if (!visitChannel) return;
			visitChannel.close();
			visitChannel = null;
		}

		function scheduleHistoryWrite() {
			historyDirty = true;
			writesSincePrune += 1;
			if (!historyWriteTimer) historyWriteTimer = window.setTimeout(function () { flushHistory(false); }, 0);
		}

		var controls = document.createElement('div');
		controls.className = 'wp-seen-posts-controls';
		if (visitMode) feed.classList.add('wp-seen-visited-feed');
		if (visitFilter) controls.classList.add('wp-seen-visited-controls');
		var actions = document.createElement('div');
		actions.className = 'wp-seen-posts-actions';
		var toggle = document.createElement('button');
		toggle.type = 'button';
		toggle.className = 'wp-seen-posts-toggle';
		var reset = document.createElement('button');
		reset.type = 'button';
		reset.className = 'wp-seen-posts-reset';
		reset.textContent = config.i18n.reset;
		var achievements = document.createElement('div');
		achievements.className = 'wp-seen-posts-achievements';
		achievements.hidden = true;
		achievements.setAttribute('role', 'region');
		achievements.setAttribute('aria-label', config.i18n.achievements || 'Seen achievements');
		var achievementsTitle = document.createElement('span');
		achievementsTitle.className = 'wp-seen-posts-achievements-title';
		achievementsTitle.textContent = config.i18n.achievements || 'Your badges';
		var achievementsList = document.createElement('span');
		achievementsList.className = 'wp-seen-posts-achievements-list';
		achievementsList.setAttribute('role', 'list');
		var achievementsHint = document.createElement('span');
		achievementsHint.className = 'wp-seen-posts-achievements-hint';
		achievementsHint.textContent = config.i18n.badgeHint || 'Tap a badge to see how it unlocks.';
		if (visitFilter) {
			toggle.classList.add('wp-seen-visited-toggle');
			if (feed.id) toggle.setAttribute('aria-controls', feed.id);
		}
		if (!visitMode) actions.appendChild(toggle);
		if (!visitFilter) actions.appendChild(reset);
		if (window.WPSeenSaved) window.WPSeenSaved.mount(actions);
		if (visitFilter) {
			actions.appendChild(toggle);
			actions.appendChild(reset);
		}
		controls.appendChild(actions);
		achievements.appendChild(achievementsTitle);
		achievements.appendChild(achievementsList);
		achievements.appendChild(achievementsHint);
		controls.appendChild(achievements);
		feed.insertAdjacentElement('beforebegin', controls);
		if (gamification && typeof gamification.mount === 'function') gamification.mount(actions);

		var empty = document.createElement(visitFilter ? 'div' : 'p');
		empty.className = 'wp-seen-posts-empty';
		empty.hidden = true;
		var emptyText = empty;
		var showVisited = config.i18n.showVisited || 'Show visited';
		if (visitFilter) {
			empty.classList.add('wp-seen-visited-empty');
			emptyText = document.createElement('span');
			empty.appendChild(emptyText);
			var reveal = document.createElement('button');
			reveal.type = 'button';
			reveal.className = 'wp-seen-posts-toggle wp-seen-visited-toggle';
			reveal.textContent = showVisited;
			if (feed.id) reveal.setAttribute('aria-controls', feed.id);
			reveal.addEventListener('click', function () {
				setShowSeen(true);
				toggle.focus();
			});
			empty.appendChild(reveal);
			var hideNew = document.createElement('button');
			hideNew.type = 'button';
			hideNew.className = 'wp-seen-visited-apply';
			hideNew.hidden = true;
			if (feed.id) hideNew.setAttribute('aria-controls', feed.id);
			hideNew.addEventListener('click', function () {
				setShowSeen(false);
				toggle.focus({ preventScroll: true });
			});
			empty.appendChild(hideNew);
		}
		emptyText.setAttribute('role', 'status');
		emptyText.textContent = config.i18n.caughtUp;
		var visitIcon;
		var visitLabel;
		if (visitFilter) {
			var svg = 'http://www.w3.org/2000/svg';
			var icon = document.createElementNS(svg, 'svg');
			icon.setAttribute('viewBox', '0 0 24 24');
			icon.setAttribute('aria-hidden', 'true');
			icon.setAttribute('focusable', 'false');
			visitIcon = document.createElementNS(svg, 'path');
			icon.appendChild(visitIcon);
			visitLabel = document.createElement('span');
			toggle.append(icon, visitLabel);
		}
		feed.insertAdjacentElement('beforebegin', empty);

		function shouldHide(id) {
			if (showSeen) return false;
			if (reloadPreviewIds.has(id)) return false;
			return (historyAtLoad.has(id) && (!visitFilter || !sessionSeen.has(id))) || hiddenSessionSeen.has(id);
		}

		function updatePreviewMarker(card, id) {
			var isPreview = reloadPreviewIds.has(id);
			card.classList.toggle('wp-seen-posts-reload-preview', isPreview);
			if (isPreview) card.dataset.seenPreviewLabel = config.i18n.previouslySeen || 'Previously seen';
			else delete card.dataset.seenPreviewLabel;
		}

		function applyCardVisibility(card, id) {
			updatePreviewMarker(card, id);
			var hidden = card.classList.contains('wp-seen-posts-is-seen') && shouldHide(id);
			var wasHidden = card.classList.contains('wp-seen-posts-is-hidden');
			if (hidden !== wasHidden) hiddenCardCount += hidden ? 1 : -1;
			card.classList.toggle('wp-seen-posts-is-hidden', hidden);
			card.setAttribute('aria-hidden', hidden ? 'true' : 'false');
		}

		function createMilestoneImage(milestone, className, size) {
			var image = document.createElement('img');
			image.className = className;
			image.src = milestone.url;
			image.alt = milestone.alt || milestone.label;
			image.width = size;
			image.height = size;
			image.decoding = className === 'wp-seen-posts-achievement-image' ? 'sync' : 'async';
			return image;
		}

		var floatingAchievement = null;
		function closeAchievementExplanations(except) {
			if (floatingAchievement && floatingAchievement.item !== except) {
				floatingAchievement.tooltip.classList.remove('is-mobile-explanation');
				floatingAchievement.item.appendChild(floatingAchievement.tooltip);
				floatingAchievement = null;
			}
			achievementsList.querySelectorAll('.wp-seen-posts-achievement.is-explaining').forEach(function (item) {
				if (item === except) return;
				item.classList.remove('is-explaining');
				var button = item.querySelector('.wp-seen-posts-achievement-button');
				if (button) {
					button.setAttribute('aria-expanded', 'false');
					if (document.activeElement === button) button.blur();
				}
			});
		}

		function lockedAchievementDescription(milestone) {
			if (milestone.type === 'like_count') return milestone.lockedDescription + ' ' + votingCount() + ' / 5 likes';
			if (milestone.lockedDescription) return milestone.lockedDescription;
			return (config.i18n.badgeLocked || 'Locked. See %1$d posts to unlock %2$s.')
				.replace('%1$d', String(milestone.threshold))
				.replace('%2$s', milestone.label);
		}

		function createAchievementItem(milestone, animate, earned) {
			var item = document.createElement('span');
			item.className = 'wp-seen-posts-achievement wp-seen-posts-achievement-' + (earned ? 'earned' : 'locked') + (animate ? ' wp-seen-posts-achievement-unlocked' : '');
			item.dataset.badgeKey = milestone.key;
			item.dataset.badgeState = earned ? 'earned' : 'locked';
			item.setAttribute('role', 'listitem');
			var button = document.createElement('button');
			button.type = 'button';
			button.className = 'wp-seen-posts-achievement-button';
			var description = earned ? milestone.description : lockedAchievementDescription(milestone);
			var ariaDescription = description + (milestone.rarity ? '. ' + milestone.rarity : '');
			button.setAttribute('aria-label', ariaDescription);
			button.setAttribute('aria-expanded', 'false');
			var tooltip = document.createElement('span');
			tooltip.className = 'wp-seen-posts-achievement-tooltip';
			tooltip.id = 'wp-seen-posts-tooltip-' + milestone.key;
			tooltip.setAttribute('role', 'tooltip');
			var tooltipName = document.createElement('strong');
			tooltipName.className = 'wp-seen-posts-achievement-tooltip-name';
			tooltipName.textContent = milestone.label;
			var tooltipRequirement = document.createElement('span');
			tooltipRequirement.className = 'wp-seen-posts-achievement-tooltip-requirement';
			tooltipRequirement.textContent = earned ? (milestone.requirement || description) : description;
			tooltip.appendChild(tooltipName);
			tooltip.appendChild(tooltipRequirement);
			if (earned && milestone.requirement && milestone.description !== milestone.requirement) {
				var tooltipDescription = document.createElement('span');
				tooltipDescription.className = 'wp-seen-posts-achievement-tooltip-description';
				tooltipDescription.textContent = milestone.description;
				tooltip.appendChild(tooltipDescription);
			}
			if (milestone.rarity) {
				var tooltipRarity = document.createElement('span');
				tooltipRarity.className = 'wp-seen-posts-achievement-rarity';
				tooltipRarity.textContent = milestone.rarity;
				tooltip.appendChild(tooltipRarity);
			}
			button.setAttribute('aria-describedby', tooltip.id);
			button.appendChild(createMilestoneImage(milestone, 'wp-seen-posts-achievement-image', 36));
			button.addEventListener('click', function (event) {
				event.stopPropagation();
				var open = !item.classList.contains('is-explaining');
				closeAchievementExplanations(open ? item : null);
				item.classList.toggle('is-explaining', open);
				button.setAttribute('aria-expanded', open ? 'true' : 'false');
				if (open && window.matchMedia('(max-width: 600px), (hover: none)').matches) {
					// Escape the iOS scrolling/clipping layer while retaining aria-describedby.
					floatingAchievement = { item: item, tooltip: tooltip };
					tooltip.classList.add('is-mobile-explanation');
					document.body.appendChild(tooltip);
				} else if (!open) button.blur();
			});
			item.appendChild(button);
			item.appendChild(tooltip);
			return item;
		}

		function isMilestoneEarned(milestone) {
			if (milestone.type === 'streak' || milestone.type === 'like_count') {
				return Boolean(gamification && typeof gamification.isBadgeEarned === 'function' && gamification.isBadgeEarned(milestone.key));
			}
			return historyEntryCount >= milestone.threshold;
		}

		function showMilestoneToast(milestone) {
			if (!document.body) return;
			if (milestoneToastTimer) window.clearTimeout(milestoneToastTimer);
			if (milestoneToast) milestoneToast.remove();
			milestoneToast = document.createElement('div');
			milestoneToast.className = 'wp-seen-posts-unlock-toast';
			milestoneToast.setAttribute('role', 'status');
			milestoneToast.setAttribute('aria-live', 'polite');
			milestoneToast.appendChild(createMilestoneImage(milestone, 'wp-seen-posts-unlock-image', 48));
			var copy = document.createElement('span');
			var heading = document.createElement('strong');
			heading.textContent = config.i18n.achievementUnlocked || 'Achievement unlocked!';
			copy.appendChild(heading);
			copy.appendChild(document.createTextNode(' ' + milestone.description));
			milestoneToast.appendChild(copy);
			document.body.appendChild(milestoneToast);
			window.setTimeout(function () {
				if (milestoneToast) milestoneToast.classList.add('is-visible');
			}, 0);
			milestoneToastTimer = window.setTimeout(function () {
				if (!milestoneToast) return;
				milestoneToast.classList.remove('is-visible');
				var oldToast = milestoneToast;
				milestoneToastTimer = window.setTimeout(function () { oldToast.remove(); }, 180);
				milestoneToast = null;
			}, 2400);
		}

		function votingCount() { return gamification && gamification.getVotingProgress ? gamification.getVotingProgress().likes : 0; }
		document.addEventListener('wpSeenPostsVotingUpdated', function (event) { updateAchievements(Boolean(event.detail && event.detail.announce)); });
		function updateAchievements(announceVoting) {
			var earned = milestones.filter(isMilestoneEarned);
			var signature = earned.map(function (milestone) { return milestone.key; }).join(',');
			var raritySignature = String(votingCount()) + ':' + milestones.map(function (milestone) { return milestone.key + ':' + milestone.rarity; }).join(',');
			var previousKeys = achievementSignature ? achievementSignature.split(',') : [];
			var newlyEarned = achievementsInitialized ? earned.filter(function (milestone) {
				return previousKeys.indexOf(milestone.key) === -1 && (milestone.type !== 'like_count' || announceVoting === true);
			}) : [];
			if (!achievementsInitialized || signature !== achievementSignature || raritySignature !== achievementRaritySignature) {
				closeAchievementExplanations(null);
				achievementSignature = signature;
				achievementRaritySignature = raritySignature;
				while (achievementsList.firstChild) achievementsList.removeChild(achievementsList.firstChild);
				milestones.forEach(function (milestone) {
					var isEarned = isMilestoneEarned(milestone);
					achievementsList.appendChild(createAchievementItem(milestone, isEarned && newlyEarned.indexOf(milestone) !== -1, isEarned));
				});
				achievements.hidden = milestones.length === 0;
			}
			achievementsInitialized = true;
			if (newlyEarned.length) showMilestoneToast(newlyEarned[newlyEarned.length - 1]);
		}
		document.addEventListener('click', function () { closeAchievementExplanations(null); });
		document.addEventListener('keydown', function (event) { if (event.key === 'Escape') closeAchievementExplanations(null); });
		document.addEventListener('wpSeenPostsRaritiesUpdated', function (event) {
			var rarities = event.detail && event.detail.rarities;
			if (!rarities || typeof rarities !== 'object') return;
			milestones.forEach(function (milestone) {
				if (typeof rarities[milestone.key] === 'string') milestone.rarity = rarities[milestone.key];
			});
			updateAchievements();
		});

		function updatePreviewLoading(waiting) {
			if (!waiting) {
				if (previewLoadingTimer) window.clearTimeout(previewLoadingTimer);
				previewLoadingTimer = null;
				previewLoadingVisible = false;
				return;
			}
			if (previewLoadingVisible || previewLoadingTimer) return;
			if (previewLoadingDelay === 0) {
				previewLoadingVisible = true;
				return;
			}
			previewLoadingTimer = window.setTimeout(function () {
				previewLoadingTimer = null;
				previewLoadingVisible = true;
				updateUi();
			}, previewLoadingDelay);
		}

		function stableVisibleCards() {
			var visibleCards = [];
			cards.forEach(function (card, id) {
				if (!reloadPreviewIds.has(id) && !card.classList.contains('wp-seen-posts-is-hidden')) visibleCards.push(card);
			});
			return visibleCards;
		}

		function stableVisibleCardCount() {
			return stableVisibleCards().length;
		}

		function unseenSearchResultCount() {
			return Math.max(0, stableVisibleCardCount() - unseenSearchBaseline);
		}

		function unseenViewportIsFilled() {
			var visibleCards = stableVisibleCards();
			if (!visibleCards.length) return false;
			if (visibleCards.length >= unseenMaxBatchSize) return true;
			var viewportHeight = Math.max(0, window.innerHeight || document.documentElement.clientHeight || 0);
			var measuredHeight = visibleCards.reduce(function (total, card) {
				var rect = typeof card.getBoundingClientRect === 'function' ? card.getBoundingClientRect() : null;
				return total + Math.max(0, rect && rect.height || card.offsetHeight || 0);
			}, 0);
			if (viewportHeight > 0 && measuredHeight > 0) {
				return measuredHeight >= Math.max(360, viewportHeight * unseenViewportRatio);
			}
			/* DOM emulators and hidden tabs have no usable layout measurements. */
			return visibleCards.length >= unseenBatchSize;
		}

		function setUnseenSearchActive(value) {
			value = Boolean(value);
			unseenSearchActive = value;
			if (!value) unseenSearchPagesRemaining = 0;
			document.documentElement.classList.toggle('wp-seen-posts-searching-unseen', value);
			var infiniteControls = document.querySelector('.wp-pfis-controls');
			if (infiniteControls) {
				if (value) infiniteControls.setAttribute('aria-busy', 'true');
				else infiniteControls.removeAttribute('aria-busy');
			}
			updateUi();
		}

		function startUnseenSearch(mode) {
			if (unseenSearchActive) return;
			unseenSearchMode = mode === 'next-batch' ? 'next-batch' : 'viewport';
			unseenSearchBaseline = stableVisibleCardCount();
			unseenSearchPagesRemaining = unseenSearchPageLimit;
			setUnseenSearchActive(true);
		}

		function updateUi() {
			updateAchievements();
			if (visitMode) {
				reset.hidden = historyEntryCount === 0;
				if (!visitFilter) return;
				visitLabel.textContent = showSeen ? (config.i18n.hideVisited || 'Hide visited') : showVisited;
				visitIcon.setAttribute('d', showSeen
					? 'M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.3 5.4A9 9 0 0 1 12 5c5.5 0 9 4.3 10 7a12 12 0 0 1-2.1 3.2M6.1 6.1A12.8 12.8 0 0 0 2 12c1 2.7 4.5 7 10 7a9 9 0 0 0 5-1.5'
					: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z');
				var allLoadedVisited = !showSeen && cards.size > 0 && hiddenCardCount === cards.size;
				var noneHidden = !showSeen && cards.size > 0 && hiddenCardCount === 0;
				var someHidden = !showSeen && hiddenCardCount > 0 && !allLoadedVisited;
				empty.hidden = !allLoadedVisited && !noneHidden && !someHidden;
				empty.classList.toggle('wp-seen-visited-count', someHidden);
				reveal.hidden = !allLoadedVisited;
				var newlyViewed = 0;
				if (!showSeen) {
					sessionSeen.forEach(function (id) {
						if (!hiddenSessionSeen.has(id)) newlyViewed += 1;
					});
				}
				hideNew.hidden = newlyViewed === 0;
				if (newlyViewed) {
					var label = (config.i18n.hideNewlyViewed || 'Hide newly viewed (%d)').replace('%d', String(newlyViewed));
					if (hideNew.textContent !== label) hideNew.textContent = label;
				}
				var announcement = '';
				if (hiddenCardCount && !showSeen) {
					announcement = hiddenCardCount === 1
						? (config.i18n.onePostHidden || '1 visited post hidden')
						: (config.i18n.postsHidden || '%d visited posts hidden').replace('%d', String(hiddenCardCount));
					if (allLoadedVisited) {
						announcement += '. ' + (feedExhausted
							? (config.i18n.visitedAll || 'No unseen posts left in this feed.')
							: (config.i18n.visitedLoaded || 'Load more to look for unseen posts.'));
					}
				}
				if (noneHidden) {
					announcement = visitStorageUnavailable
						? (config.i18n.visitStorageUnavailable || 'This browser isn’t saving visit history. Posts will stay visible.')
						: (config.i18n.noVisitedHere || 'No visited posts here yet. Scroll through the feed to record visits.');
				}
				if (newlyViewed && noneHidden) announcement = config.i18n.newlyViewedReady || 'Newly viewed posts are ready to hide.';
				if (emptyText.textContent !== announcement) emptyText.textContent = announcement;
				return;
			}
			var count = seenCardCount;
			toggle.textContent = openingSeenArchive ? (config.i18n.openingSeen || 'Opening seen posts…') : (showSeen ? config.i18n.hideSeen : config.i18n.showSeen + ' (' + historyEntryCount + ')');
			toggle.setAttribute('aria-expanded', showSeen ? 'true' : 'false');
			toggle.setAttribute('aria-pressed', showSeen ? 'true' : 'false');
			toggle.setAttribute('aria-busy', openingSeenArchive ? 'true' : 'false');
			toggle.disabled = openingSeenArchive || (historyEntryCount === 0 && !showSeen);
			reset.disabled = openingSeenArchive;
			reset.hidden = historyEntryCount === 0;
			var visible = cards.size - hiddenCardCount;
			var allHidden = !showSeen && cards.size > 0 && visible === 0 && count === cards.size;
			var canStillAdvance = !feedExhausted && (infiniteReady || document.readyState !== 'complete');
			var previewOnly = !showSeen && reloadPreviewIds.size > 0 && count === cards.size;
			var waitingWithPreview = unseenSearchActive && previewOnly && canStillAdvance;
			updatePreviewLoading(waitingWithPreview);
			var stableVisible = stableVisibleCardCount();
			var searchResults = unseenSearchMode === 'next-batch' ? unseenSearchResultCount() : stableVisible;
			var findingUnseen = unseenSearchActive && canStillAdvance && (!previewOnly || previewLoadingVisible);
			var waitingForUnseen = !showSeen && canStillAdvance && (allHidden || unseenSearchActive);
			if (!waitingForUnseen) {
				if (loadingMessageTimer) window.clearTimeout(loadingMessageTimer);
				loadingMessageTimer = null;
				loadingMessageReady = false;
			} else if (!loadingMessageReady && !loadingMessageTimer) {
				if (!loadingMessageDelay) loadingMessageReady = true;
				else loadingMessageTimer = window.setTimeout(function () {
					loadingMessageTimer = null;
					loadingMessageReady = true;
					updateUi();
				}, loadingMessageDelay);
			}
			empty.textContent = findingUnseen
				? (searchResults > 0
					? ((searchResults === 1
						? (config.i18n.foundOneUnseenLoading || '1 unseen post found — loading more…')
						: (config.i18n.foundUnseenLoading || '%d unseen posts found — loading more…').replace('%d', String(searchResults))))
					: (config.i18n.findingUnseen || 'Finding unseen posts…'))
				: (canStillAdvance ? config.i18n.loadingUnseen : (feedExhausted ? config.i18n.caughtUp : config.i18n.noUnseenPage));
			empty.classList.toggle('wp-seen-posts-empty-loading', (allHidden && canStillAdvance) || findingUnseen);
			empty.classList.toggle('wp-seen-posts-empty-preview-loading', waitingWithPreview && previewLoadingVisible);
			empty.classList.toggle('wp-seen-posts-empty-searching', findingUnseen);
			empty.hidden = !(allHidden || findingUnseen || (previewOnly && !canStillAdvance));
			empty.classList.toggle('wp-seen-posts-empty-reserved', waitingForUnseen && stableVisible === 0 && !previewOnly);
			if (waitingForUnseen && !loadingMessageReady) {
				empty.textContent = '';
				empty.classList.add('wp-seen-posts-empty-pending');
				if (stableVisible > 0 || previewOnly) empty.hidden = true;
			} else empty.classList.remove('wp-seen-posts-empty-pending');
		}

		function observeInfiniteControls(infiniteControls) {
			if (observedInfiniteControls === infiniteControls) return;
			if (infiniteControlsObserver) infiniteControlsObserver.disconnect();
			observedInfiniteControls = infiniteControls;
			if (!infiniteControls || typeof window.MutationObserver !== 'function') return;
			infiniteControlsObserver = new window.MutationObserver(function () {
				if (unseenSearchActive) window.setTimeout(continueFeedIfNeeded, 0);
			});
			infiniteControlsObserver.observe(infiniteControls, {
				attributes: true,
				attributeFilter: ['aria-disabled', 'href', 'class'],
				childList: true,
				subtree: true
			});
		}

		function refreshFeedExhaustion() {
			var infiniteControls = document.querySelector('.wp-pfis-controls');
			observeInfiniteControls(infiniteControls);
			if (infiniteControls) {
				infiniteReady = true;
				feedExhausted = !infiniteControls.querySelector('.wp-pfis-load-more') && !infiniteControls.querySelector('.wp-pfis-sentinel');
			}
			if (feedExhausted) setUnseenSearchActive(false);
			updateUi();
		}

		function requestMoreIfAllHidden() {
			if (document.documentElement.classList.contains('wp-liked-active')) return;
			if (feedExhausted || showSeen || !cards.size) {
				setUnseenSearchActive(false);
				return;
			}
			var stableVisible = stableVisibleCardCount();
			if (!unseenSearchActive && stableVisible > 0) {
				setUnseenSearchActive(false);
				return;
			}
			var searchComplete = unseenSearchMode === 'next-batch'
				? unseenSearchResultCount() > 0
				: unseenViewportIsFilled();
			if (unseenSearchActive && (searchComplete || unseenSearchPagesRemaining <= 0)) {
				setUnseenSearchActive(false);
				return;
			}
			if (document.querySelector('.wp-pfis-pagination-fallback.is-prominent')) {
				unseenAdvancePending = false;
				setUnseenSearchActive(false);
				return;
			}

			if (!unseenSearchActive) startUnseenSearch('viewport');
			if (unseenAdvancePending) return;
			var loadMore = document.querySelector('.wp-pfis-load-more:not([aria-disabled="true"]):not(:disabled)');
			if (loadMore) {
				warmUpcomingPages(loadMore.href || loadMore.getAttribute('href') || '');
				unseenSearchPagesRemaining -= 1;
				unseenAdvancePending = true;
				markTiming('loader_advance_requested');
				var loader = window.WPPFIS;
				if (loader && loader.container === feed && typeof loader.loadNext === 'function') loader.loadNext();
				else loadMore.click();
			}
		}

		function continueFeedIfNeeded() {
			refreshFeedExhaustion();
			if (!visitMode) requestMoreIfAllHidden();
		}

		function applyWarmedPageAlias(detail) {
			var requestedUrl = detail ? normalizedPageUrl(detail.sourceUrl || '') : '';
			var actualUrl = requestedUrl ? warmedPageAliases.get(requestedUrl) : '';
			if (!actualUrl) return;
			warmedPageAliases.delete(requestedUrl);
			var sourcePage = String(pageNumberFromUrl(actualUrl) || '');
			Array.prototype.forEach.call(detail.posts || [], function (post) {
				post.dataset.sourceUrl = actualUrl;
				if (sourcePage) post.dataset.sourcePage = sourcePage;
			});
			var boundaries = feed.querySelectorAll('.wp-pfis-page-boundary');
			for (var index = boundaries.length - 1; index >= 0; index -= 1) {
				if (normalizedPageUrl(boundaries[index].dataset.sourceUrl || '') !== requestedUrl) continue;
				boundaries[index].dataset.sourceUrl = actualUrl;
				if (sourcePage) boundaries[index].dataset.sourcePage = sourcePage;
				break;
			}
			detail.sourceUrl = actualUrl;
		}

		function ensureCardStatus(card) {
			var statusGroup = card.querySelector(':scope > .wp-seen-posts-card-status');
			if (!statusGroup) {
				statusGroup = document.createElement('div');
				statusGroup.className = 'wp-seen-posts-card-status';
				card.insertAdjacentElement('afterbegin', statusGroup);
			}
			card.classList.add('wp-seen-posts-position-context');
			return statusGroup;
		}

		function placePublicCounter(card) {
			var counter = card.querySelector('.wp-seen-posts-public-count-wrap');
			if (!counter) return;
			var statusGroup = ensureCardStatus(card);
			if (counter.parentElement !== statusGroup) statusGroup.insertBefore(counter, statusGroup.firstChild);
		}

		function observeUnreadCard(card) {
			if (!observer) return;
			if (!visitFilter) {
				observer.observe(card);
				return;
			}
			var end = card.querySelector(':scope > .wp-seen-reading-end');
			if (!end) {
				end = document.createElement('span');
				end.className = 'wp-seen-reading-end';
				end.setAttribute('aria-hidden', 'true');
				card.appendChild(end);
			}
			card.classList.add('wp-seen-posts-position-context');
			observer.unobserve(end);
			observer.observe(end);
		}

		function setSeen(card, id, fromHistory, deferUi) {
			var wasNew = false;
			if (card.dataset.seenPostState !== 'seen') seenCardCount += 1;
			card.classList.add('wp-seen-posts-is-seen');
			card.dataset.seenPostState = 'seen';
			placePublicCounter(card);
			if (visitFilter) {
				var end = card.querySelector(':scope > .wp-seen-reading-end');
				if (end && observer) observer.unobserve(end);
				if (timers.has(card)) {
					window.clearTimeout(timers.get(card));
					timers.delete(card);
				}
				if (observer && !showSeen && !fromHistory) observer.observe(card);
				var statusGroup = ensureCardStatus(card);
				var marker = statusGroup.querySelector('.wp-seen-visited-marker');
				if (!marker) {
					marker = document.createElement('span');
					marker.className = 'wp-seen-visited-marker';
					marker.textContent = config.i18n.seen || 'Seen';
					statusGroup.prepend(marker);
				}
				statusGroup.classList.toggle('wp-seen-posts-card-status-new', !fromHistory);
			}
			if (publicCounts && typeof publicCounts.setPersonalState === 'function') publicCounts.setPersonalState(card, true);
			if (!fromHistory) {
				if (!Object.prototype.hasOwnProperty.call(history, id)) {
					historyEntryCount += 1;
					wasNew = true;
				}
				var seenAt = Math.floor(Date.now() / 1000);
				history[id] = seenAt;
				pendingHistory[id] = seenAt;
				sessionSeen.add(id);
				scheduleHistoryWrite();
			}
			/* Existing browser history is never backfilled. Only the same new local
			 * transition that marks this card Seen may enter the public batch. */
			if (wasNew && !visitFilter) {
				var qualifies = true;
				if (publicCounts && typeof publicCounts.queue === 'function') qualifies = publicCounts.queue(id) !== false;
				if (qualifies && gamification && typeof gamification.recordSeen === 'function') {
					gamification.recordSeen(id, historyEntryCount);
				}
			}
			updatePreviewMarker(card, id);
			if (observer && (!visitFilter || showSeen || fromHistory)) observer.unobserve(card);
			applyCardVisibility(card, id);
			if (!deferUi) updateUi();
		}

		function mediaIsPlaying(card) {
			return Array.prototype.some.call(card.querySelectorAll('video, audio'), function (media) {
				return !media.paused && !media.ended;
			});
		}

		var observer = visitVisibility === 'show' || !window.IntersectionObserver ? null : new IntersectionObserver(function (entries) {
			entries.forEach(function (entry) {
				var atReadingEnd = visitFilter && entry.target.classList.contains('wp-seen-reading-end');
				var card = atReadingEnd ? entry.target.parentElement : entry.target;
				if (!card) return;
				var id = card.dataset.seenPostId;
				if (atReadingEnd) {
					if (entry.isIntersecting && entry.intersectionRatio >= 1 && document.visibilityState === 'visible') {
						if (!timers.has(card) && card.dataset.seenPostState === 'unseen') {
							timers.set(card, window.setTimeout(function () {
								timers.delete(card);
								if (card.isConnected && document.visibilityState === 'visible' && card.dataset.seenPostState === 'unseen') {
									setSeen(card, id, false);
								}
							}, safeNumber(config.readingEndDwellTime, 600)));
						}
					} else if (timers.has(card)) {
						window.clearTimeout(timers.get(card));
						timers.delete(card);
					}
					return;
				}
				if (visitFilter && card.dataset.seenPostState === 'seen') {
					if (showSeen || hiddenSessionSeen.has(id)) {
						observer.unobserve(card);
						return;
					}
					if (entry.isIntersecting || document.visibilityState !== 'visible' || !card.isConnected ||
						card.contains(document.activeElement) || mediaIsPlaying(card)) return;
					var viewportHeight = window.innerHeight;
					if (entry.boundingClientRect.top < viewportHeight) return;
					var rect = card.getBoundingClientRect();
					var remaining = document.documentElement.scrollHeight - window.scrollY - viewportHeight;
					// Keep the visible content and scroll position intact, even close to the page end.
					if (rect.top < viewportHeight || remaining < rect.height + 64) return;
					hiddenSessionSeen.add(id);
					applyCardVisibility(card, id);
					observer.unobserve(card);
					updateUi();
					return;
				}
				if (visitFilter) return;
				if (hasEnoughVisibility(entry, requiredVisibility) && document.visibilityState === 'visible') {
					if (!timers.has(card)) {
						timers.set(card, window.setTimeout(function () {
							timers.delete(card);
							if (document.visibilityState === 'visible' && card.dataset.seenPostState === 'unseen') setSeen(card, id, false);
						}, safeNumber(config.dwellTime, 1000)));
					}
				} else if (timers.has(card)) {
					window.clearTimeout(timers.get(card));
					timers.delete(card);
				}
			});
		}, { threshold: visitFilter ? [0, 1] : observerThresholds(requiredVisibility) });

		document.addEventListener('visibilitychange', function () {
			if (visitMode) {
				if (document.visibilityState === 'visible') {
					listenForVisits();
					syncVisitFilter();
					if (visitFilter) cards.forEach(function (card) {
						if (card.dataset.seenPostState === 'unseen') observeUnreadCard(card);
					});
				} else {
					timers.forEach(function (timer) { window.clearTimeout(timer); });
					timers.clear();
					stopListeningForVisits();
					flushHistory(false);
				}
				return;
			}
			if (document.visibilityState !== 'visible') {
				flushHistory(false);
				timers.forEach(function (timer) { window.clearTimeout(timer); });
				timers.clear();
				return;
			}
			syncHistoryFromStorage();
			/* Re-observe eligible cards so a dwell period can restart after returning to the tab. */
			cards.forEach(function (card) {
				if (observer && card.dataset.seenPostState === 'unseen') {
					observer.unobserve(card);
					observer.observe(card);
				}
			});
		});
		window.addEventListener('storage', function (event) {
			if (visitMode) {
				if (event.key === storageKey || event.key === preferenceKey || event.key === null) syncVisitFilter();
				return;
			}
			if (event.key !== storageKey && event.key !== null) return;
			syncHistoryFromStorage(event.newValue);
		});
		window.addEventListener('pagehide', function () {
			if (visitMode) stopListeningForVisits();
			flushHistory(false);
		});
		if (visitMode) window.addEventListener('focus', syncVisitFilter);

		function initializePosts(posts) {
			Array.prototype.forEach.call(posts || [], function (card) {
				if (!card || card.nodeType !== 1 || card.dataset.seenPostInitialized === 'true') return;
				var id = adapters.postId(card);
				if (!id) return;
				card.dataset.seenPostInitialized = 'true';
				card.dataset.seenPostId = id;
				cards.set(id, card);
				if (visitFilter) {
					var permalink = card.querySelector(':scope > h4 a.thepermalink');
					if (permalink) {
						var openPost = config.i18n.openPost || 'Open post';
						permalink.textContent = openPost;
						permalink.title = openPost;
					}
				}
				/* Some P2 Read More renderers replace filtered content after WordPress
				 * appended the server counter. Restore only genuinely missing markup. */
				if (publicCounts && typeof publicCounts.ensure === 'function') publicCounts.ensure(card, id);
				if (publicCounts && typeof publicCounts.register === 'function') publicCounts.register(card);
				if (historyAtLoad.has(id)) setSeen(card, id, true, true);
				else {
					placePublicCounter(card);
					card.dataset.seenPostState = 'unseen';
					if (publicCounts && typeof publicCounts.setPersonalState === 'function') publicCounts.setPersonalState(card, false);
					observeUnreadCard(card);
				}
			});
			updateUi();
		}

		function setShowSeen(value) {
			if (visitFilter) {
				if (!value) sessionSeen.forEach(function (id) { hiddenSessionSeen.add(id); });
				showSeen = value;
				try {
					window.localStorage.setItem(preferenceKey, value ? '0' : '1');
					visitStorageUnavailable = false;
				} catch (error) { visitStorageUnavailable = true; }
				cards.forEach(function (card, id) { applyCardVisibility(card, id); });
				syncHistoryFromStorage();
				return;
			}
			if (openingSeenArchive) return;
			// Most toggles need no network. Restart only to recover omitted archives.
			var needsRestart = value && archiveStartUrl && (!startedAtArchiveBeginning || archiveHasSkippedPages || warmedPageAliases.size > 0 || (homeIndexWarmupStarted && unseenAdvancePending));
			openingSeenArchive = Boolean(needsRestart);
			showSeen = value;
			if (value) setUnseenSearchActive(false);
			if (!value) {
				/* Hide only the session posts that are already Seen at this tap. New
				 * posts loaded afterward must remain stable until another Hide tap. */
				sessionSeen.forEach(function (id) { hiddenSessionSeen.add(id); });
				reloadPreviewIds.clear();
			}
			cards.forEach(function (card, id) {
				applyCardVisibility(card, id);
			});
			updateUi();
			if (needsRestart) {
				flushHistory(false);
				// Let the pressed/busy state paint before starting navigation. Keep the
				// visible cards on screen rather than blanking the feed during the wait.
				window.setTimeout(function () {
					var destination = new URL(archiveStartUrl);
					destination.hash = 'wp-seen-all';
					var sameDocument = normalizedPageUrl(window.location.href) === archiveStartUrl;
					window.location.assign(destination.href);
					if (sameDocument) window.location.reload();
				}, 50);
			}
			if (!value) window.setTimeout(requestMoreIfAllHidden, 0);
		}

		window.addEventListener('pageshow', function (event) {
			// Back/forward cache can restore the old document with a busy button.
			if (visitMode) {
				listenForVisits();
				syncVisitFilter();
			}
			if (event.persisted && openingSeenArchive) { openingSeenArchive = false; updateUi(); }
		});

		document.addEventListener('wpLikedViewChanged', function (event) {
			if (event.detail && event.detail.active) setUnseenSearchActive(false);
			else window.setTimeout(continueFeedIfNeeded, 0);
		});

		toggle.addEventListener('click', function () { setShowSeen(!showSeen); });
		reset.addEventListener('click', function () {
			if (!window.confirm(config.i18n.confirmReset)) return;
			if (publicCounts && typeof publicCounts.preserveHistoryBeforeReset === 'function') {
				publicCounts.preserveHistoryBeforeReset();
			}
			if (historyWriteTimer) window.clearTimeout(historyWriteTimer);
			historyWriteTimer = null;
			historyDirty = false;
			try { window.localStorage.removeItem(storageKey); } catch (error) {}
			document.dispatchEvent(new CustomEvent('wpSeenHistoryChanged'));
			history = {};
			pendingHistory = {};
			historyEntryCount = 0;
			historyAtLoad.clear();
			sessionSeen.clear();
			hiddenSessionSeen.clear();
			reloadPreviewIds.clear();
			seenCardCount = 0;
			hiddenCardCount = 0;
			if (!visitMode) showSeen = false;
			setUnseenSearchActive(false);
			cards.forEach(function (card) {
				card.classList.remove('wp-seen-posts-is-seen', 'wp-seen-posts-is-hidden', 'wp-seen-posts-reload-preview');
				delete card.dataset.seenPreviewLabel;
				card.removeAttribute('aria-hidden');
				card.dataset.seenPostState = 'unseen';
				if (publicCounts && typeof publicCounts.setPersonalState === 'function') publicCounts.setPersonalState(card, false);
				var statusGroup = card.querySelector('.wp-seen-posts-card-status');
				if (statusGroup && !statusGroup.querySelector('.wp-seen-posts-public-count-wrap')) statusGroup.remove();
				if (card.querySelector(':scope > .wp-seen-posts-card-status')) card.classList.add('wp-seen-posts-position-context');
				else card.classList.remove('wp-seen-posts-position-context');
				observeUnreadCard(card);
			});
			updateUi();
		});

		document.addEventListener('wpFeedPostsAdded', function (event) {
			if (!event.detail || event.detail.container !== feed || !event.detail.posts) return;
			markTiming('feed_posts_added', { count: event.detail.posts.length || 0 });
			unseenAdvancePending = false;
			applyWarmedPageAlias(event.detail);
			var visibleBefore = stableVisibleCardCount();
			initializePosts(event.detail.posts);
			if (stableVisibleCardCount() > visibleBefore) markTiming('first_unseen_visible');
			if (!visitMode && !showSeen && !unseenSearchActive && stableVisibleCardCount() === visibleBefore) {
				startUnseenSearch('next-batch');
			}
			/* Wait until the companion loader finishes updating its controls, then skip an all-Seen page. */
			window.setTimeout(continueFeedIfNeeded, 0);
		});

		document.addEventListener('wpFeedInfiniteScrollReady', function (event) {
			if (event.detail && event.detail.container && event.detail.container !== feed) return;
			infiniteReady = true;
			continueFeedIfNeeded();
		});

		document.addEventListener('wpFeedInfiniteScrollFinished', function (event) {
			if (event.detail && event.detail.container && event.detail.container !== feed) return;
			unseenAdvancePending = false;
			feedExhausted = true;
			setUnseenSearchActive(false);
			updateUi();
		});
		window.addEventListener('load', function () { if (!infiniteReady) updateUi(); }, { once: true });

		if (!visitMode && showSeen) {
			reloadPreviewIds.clear();
			// Consume the one-navigation mode; a later ordinary reload uses unseen mode.
			var cleanUrl = new URL(window.location.href);
			cleanUrl.hash = '';
			window.history.replaceState(window.history.state, '', cleanUrl.href);
		}
		initializePosts(adapter.posts);
		listenForVisits();
		if (visitMode && typeof MutationObserver === 'function') {
			new MutationObserver(function (records) {
				var added = [];
				records.forEach(function (record) {
					record.addedNodes.forEach(function (card) {
						if (card.nodeType === 1 && card.matches('li.post') && card.dataset.seenPostInitialized !== 'true') added.push(card);
					});
				});
				if (added.length) initializePosts(added);
			}).observe(feed, { childList: true });
		}
		if (earlyHide) earlyHide.release();
		document.documentElement.classList.add('wp-seen-posts-active');
		window.setTimeout(continueFeedIfNeeded, 0);
	}

	if (document.readyState === 'loading' && !document.body) document.addEventListener('DOMContentLoaded', init, { once: true });
	else init();
}());
