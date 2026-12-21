// 장소 대표 사진 후보: Kakao(Daum) 이미지 검색 결과를 걸러서 몇 장만 돌려준다.
// 사진은 블로그·리뷰 사이트의 것이라 자동 확정하지 않고, 앱이 후보를 보여 주고
// 사용자가 한 장을 고른다. 고른 URL과 출처는 map_pins에 저장한다.
const KAKAO_IMAGE_SEARCH_URL = 'https://dapi.kakao.com/v2/search/image';

// 가게와 무관한 상품 사진(네이버 쇼핑 등)이 섞여 들어오는 호스트 표시.
const SHOPPING_IMAGE_MARKERS = ['shop-phinf.pstatic.net', 'shopping-phinf.pstatic.net'];

export const PLACE_IMAGE_URL_MAX_LENGTH = 2048;
export const PLACE_IMAGE_SOURCE_NAME_MAX_LENGTH = 100;

export function isHttpUrl(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > PLACE_IMAGE_URL_MAX_LENGTH) return false;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function decodeForInspection(value) {
  try {
    return decodeURIComponent(decodeURIComponent(value));
  } catch {
    return value;
  }
}

export function isShoppingImage(imageUrl) {
  const decoded = decodeForInspection(String(imageUrl || ''));
  return SHOPPING_IMAGE_MARKERS.some((marker) => decoded.includes(marker));
}

export function normalizeKakaoImage(document) {
  const imageUrl = String(document?.image_url || '').trim();
  const thumbnailUrl = String(document?.thumbnail_url || '').trim();
  const sourceUrl = String(document?.doc_url || '').trim();
  const width = Number(document?.width);
  const height = Number(document?.height);

  return {
    imageUrl,
    thumbnailUrl: thumbnailUrl || imageUrl,
    sourceUrl: isHttpUrl(sourceUrl) ? sourceUrl : null,
    sourceName: sourceNameFor(document),
    width: Number.isFinite(width) ? width : null,
    height: Number.isFinite(height) ? height : null,
  };
}

function sourceNameFor(document) {
  const name = String(document?.display_sitename || '').trim();
  if (name) return name.slice(0, PLACE_IMAGE_SOURCE_NAME_MAX_LENGTH);
  try {
    return new URL(String(document?.doc_url || '')).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/// 쇼핑 상품 사진·같은 글의 중복·잘못된 URL을 걸러 [limit]장까지 남긴다.
export function filterPlaceImages(documents, limit = 6) {
  const seenSources = new Set();
  const seenImages = new Set();
  const images = [];

  for (const document of Array.isArray(documents) ? documents : []) {
    const image = normalizeKakaoImage(document);
    if (!isHttpUrl(image.imageUrl) || !isHttpUrl(image.thumbnailUrl)) continue;
    if (isShoppingImage(image.imageUrl)) continue;
    if (seenImages.has(image.imageUrl)) continue;
    if (image.sourceUrl && seenSources.has(image.sourceUrl)) continue;

    seenImages.add(image.imageUrl);
    if (image.sourceUrl) seenSources.add(image.sourceUrl);
    images.push(image);
    if (images.length >= limit) break;
  }

  return images;
}

// 같은 검색어는 하루 동안 다시 묻지 않는다(카카오 이미지 검색 무료 한도: 하루 30,000건).
// 진행 중인 요청도 담아 두어 동시에 들어온 같은 검색어는 한 번만 호출한다.
// 서버가 한 프로세스라 메모리로 충분하고, 재시작하면 비워진다.
export const PLACE_IMAGE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const PLACE_IMAGE_EMPTY_CACHE_TTL_MS = 60 * 60 * 1000;
export const PLACE_IMAGE_CACHE_MAX_ENTRIES = 1000;

export function placeImageCacheKey(query, limit) {
  return `${limit}:${String(query || '').trim().replace(/\s+/g, ' ').toLowerCase()}`;
}

export function createPlaceImageCache({
  ttlMs = PLACE_IMAGE_CACHE_TTL_MS,
  emptyTtlMs = PLACE_IMAGE_EMPTY_CACHE_TTL_MS,
  maxEntries = PLACE_IMAGE_CACHE_MAX_ENTRIES,
  now = () => Date.now(),
} = {}) {
  const entries = new Map();

  const evict = () => {
    while (entries.size > maxEntries) {
      entries.delete(entries.keys().next().value);
    }
  };

  return {
    get size() {
      return entries.size;
    },

    async getOrLoad(key, load) {
      const hit = entries.get(key);
      if (hit && hit.expiresAt > now()) {
        // 최근에 쓴 항목을 뒤로 보내 오래 안 쓴 것부터 밀려나게 한다.
        entries.delete(key);
        entries.set(key, hit);
        return hit.promise;
      }
      if (hit) entries.delete(key);

      const entry = { promise: null, expiresAt: Infinity };
      entry.promise = Promise.resolve()
        .then(load)
        .then(
          (images) => {
            // 결과가 없으면 짧게만 둔다(새 장소는 곧 글이 올라올 수 있다).
            entry.expiresAt = now() + (images.length > 0 ? ttlMs : emptyTtlMs);
            return images;
          },
          (err) => {
            // 실패는 저장하지 않는다: 다음 요청이 다시 시도한다.
            if (entries.get(key) === entry) entries.delete(key);
            throw err;
          },
        );
      entries.set(key, entry);
      evict();
      return entry.promise;
    },

    clear() {
      entries.clear();
    },
  };
}

export const placeImageCache = createPlaceImageCache();

export async function searchPlaceImages({
  query,
  limit = 6,
  config,
  fetchImpl = fetch,
  cache = null,
}) {
  if (cache && String(query || '').trim()) {
    return cache.getOrLoad(placeImageCacheKey(query, limit), () =>
      searchPlaceImages({ query, limit, config, fetchImpl }),
    );
  }

  const trimmedQuery = String(query || '').trim();
  if (!trimmedQuery) return [];

  const url = new URL(KAKAO_IMAGE_SEARCH_URL);
  url.searchParams.set('query', trimmedQuery);
  // 필터로 버려질 몫까지 넉넉히 받아 둔다(호출은 장소 하나당 한 번).
  url.searchParams.set('size', String(Math.min(Math.max(limit * 3, 10), 30)));
  url.searchParams.set('sort', 'accuracy');

  const res = await fetchImpl(url, {
    headers: { Authorization: `KakaoAK ${config.KAKAO_REST_API_KEY}` },
  });

  if (!res.ok) {
    throw new Error(`kakao_image_search_failed:${res.status}`);
  }

  const data = await res.json();
  return filterPlaceImages(data?.documents, limit);
}

/// POST/PATCH 본문에서 장소 사진 필드를 꺼낸다. 형식이 틀리면 { error }.
/// 필드가 아예 없으면 { present: false }.
export function parsePlaceImageFields(body) {
  const has = (key) => Object.prototype.hasOwnProperty.call(body || {}, key);
  if (!has('place_image_url')) return { present: false };

  const rawUrl = body.place_image_url;
  if (rawUrl == null || String(rawUrl).trim() === '') {
    return {
      present: true,
      values: { place_image_url: null, place_image_source_url: null, place_image_source_name: null },
    };
  }
  if (!isHttpUrl(String(rawUrl))) return { error: 'invalid_place_image_url' };

  const rawSourceUrl = has('place_image_source_url') ? body.place_image_source_url : null;
  const sourceUrl = rawSourceUrl == null || String(rawSourceUrl).trim() === ''
    ? null
    : String(rawSourceUrl).trim();
  if (sourceUrl != null && !isHttpUrl(sourceUrl)) return { error: 'invalid_place_image_url' };

  const rawSourceName = has('place_image_source_name') ? body.place_image_source_name : null;
  const sourceName = rawSourceName == null
    ? null
    : String(rawSourceName).trim().slice(0, PLACE_IMAGE_SOURCE_NAME_MAX_LENGTH) || null;

  return {
    present: true,
    values: {
      place_image_url: String(rawUrl).trim(),
      place_image_source_url: sourceUrl,
      place_image_source_name: sourceName,
    },
  };
}
