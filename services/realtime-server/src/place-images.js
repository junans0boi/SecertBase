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

export async function searchPlaceImages({ query, limit = 6, config, fetchImpl = fetch }) {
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
