import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createPlaceImageCache,
  filterPlaceImages,
  isShoppingImage,
  parsePlaceImageFields,
  placeImageCacheKey,
  searchPlaceImages,
} from '../src/place-images.js';
import { REQUIRED_SCHEMA } from '../src/schema-readiness.js';

// 실제 "깡우동 까치산역점" 검색 결과를 줄여 만든 표본.
const documents = [
  {
    display_sitename: '네이버블로그',
    doc_url: 'http://blog.naver.com/a/1',
    image_url: 'https://postfiles.pstatic.net/a/ud1.jpg?type=w773',
    thumbnail_url: 'https://search3.kakaocdn.net/argon/130x130_85_c/1',
    width: 720,
    height: 1280,
  },
  {
    display_sitename: '네이버블로그',
    doc_url: 'https://blog.naver.com/store/2',
    image_url:
      'https://dthumb-phinf.pstatic.net/?src=%22https%3A%2F%2Fshop-phinf.pstatic.net%2F20210610_105%2Fx.jpg%22&type=ff500_300',
    thumbnail_url: 'https://search1.kakaocdn.net/argon/130x130_85_c/2',
    width: 500,
    height: 300,
  },
  {
    display_sitename: '네이버블로그',
    doc_url: 'https://blog.naver.com/store/2',
    image_url: 'https://dthumb-phinf.pstatic.net/?src=menu.jpg&type=ff500_300',
    thumbnail_url: 'https://search4.kakaocdn.net/argon/130x130_85_c/3',
    width: 500,
    height: 300,
  },
  {
    display_sitename: '네이버블로그',
    doc_url: 'https://blog.naver.com/store/2',
    image_url: 'https://dthumb-phinf.pstatic.net/?src=menu2.jpg&type=ff500_300',
    thumbnail_url: 'https://search4.kakaocdn.net/argon/130x130_85_c/4',
    width: 500,
    height: 300,
  },
  {
    display_sitename: '',
    doc_url: 'https://www.diningcode.com/profile.php?rid=abc',
    image_url: 'https://d12zq4w4guyljn.cloudfront.net/750_750_photo.webp',
    thumbnail_url: 'https://search2.kakaocdn.net/argon/130x130_85_c/5',
    width: 750,
    height: 750,
  },
  { doc_url: 'https://x.test/6', image_url: 'javascript:alert(1)', thumbnail_url: '' },
];

test('isShoppingImage spots Naver shopping product photos even when proxied', () => {
  assert.equal(isShoppingImage(documents[1].image_url), true);
  assert.equal(isShoppingImage(documents[0].image_url), false);
});

test('filterPlaceImages drops shopping photos, repeats from one post and bad URLs', () => {
  const images = filterPlaceImages(documents, 6);
  assert.deepEqual(
    images.map((image) => image.thumbnailUrl),
    [
      'https://search3.kakaocdn.net/argon/130x130_85_c/1',
      'https://search4.kakaocdn.net/argon/130x130_85_c/3',
      'https://search2.kakaocdn.net/argon/130x130_85_c/5',
    ],
  );
  assert.equal(images[0].sourceName, '네이버블로그');
  // 사이트 이름이 비면 출처 호스트로 대신한다.
  assert.equal(images[2].sourceName, 'diningcode.com');
  assert.equal(images[2].sourceUrl, 'https://www.diningcode.com/profile.php?rid=abc');
});

test('filterPlaceImages stops at the limit', () => {
  assert.equal(filterPlaceImages(documents, 1).length, 1);
});

test('searchPlaceImages calls Kakao image search with the REST key', async () => {
  let called;
  const images = await searchPlaceImages({
    query: ' 깡우동 까치산역점 ',
    limit: 6,
    config: { KAKAO_REST_API_KEY: 'test-key' },
    fetchImpl: async (url, init) => {
      called = { url: new URL(url), init };
      return { ok: true, json: async () => ({ documents }) };
    },
  });

  assert.equal(called.url.origin + called.url.pathname, 'https://dapi.kakao.com/v2/search/image');
  assert.equal(called.url.searchParams.get('query'), '깡우동 까치산역점');
  assert.equal(called.url.searchParams.get('size'), '18');
  assert.equal(called.init.headers.Authorization, 'KakaoAK test-key');
  assert.equal(images.length, 3);
});

test('searchPlaceImages surfaces provider failures and skips empty queries', async () => {
  await assert.rejects(
    searchPlaceImages({
      query: '카페',
      config: { KAKAO_REST_API_KEY: 'k' },
      fetchImpl: async () => ({ ok: false, status: 403 }),
    }),
    /kakao_image_search_failed:403/,
  );
  assert.deepEqual(
    await searchPlaceImages({ query: '  ', config: {}, fetchImpl: () => assert.fail('no call') }),
    [],
  );
});

test('parsePlaceImageFields validates and clears place photo fields', () => {
  assert.deepEqual(parsePlaceImageFields({ memo: 'x' }), { present: false });
  assert.deepEqual(parsePlaceImageFields({ place_image_url: '' }), {
    present: true,
    values: { place_image_url: null, place_image_source_url: null, place_image_source_name: null },
  });
  assert.deepEqual(
    parsePlaceImageFields({
      place_image_url: ' https://img.test/a.jpg ',
      place_image_source_url: 'https://blog.test/1',
      place_image_source_name: '네이버블로그',
    }),
    {
      present: true,
      values: {
        place_image_url: 'https://img.test/a.jpg',
        place_image_source_url: 'https://blog.test/1',
        place_image_source_name: '네이버블로그',
      },
    },
  );
  assert.deepEqual(parsePlaceImageFields({ place_image_url: 'javascript:alert(1)' }), {
    error: 'invalid_place_image_url',
  });
  assert.deepEqual(
    parsePlaceImageFields({ place_image_url: 'https://img.test/a.jpg', place_image_source_url: 'ftp://x' }),
    { error: 'invalid_place_image_url' },
  );
});

test('map_pins place photo columns are required at startup', () => {
  for (const column of ['place_image_url', 'place_image_source_url', 'place_image_source_name']) {
    assert.ok(REQUIRED_SCHEMA.map_pins.includes(column));
  }
});

const okFetch = (calls) => async (url) => {
  calls.push(new URL(url).searchParams.get('query'));
  return { ok: true, json: async () => ({ documents }) };
};

test('placeImageCacheKey ignores spacing and case', () => {
  assert.equal(placeImageCacheKey('  깡우동   까치산역점 ', 6), placeImageCacheKey('깡우동 까치산역점', 6));
  assert.equal(placeImageCacheKey('Cafe ABC', 6), placeImageCacheKey('cafe abc', 6));
  assert.notEqual(placeImageCacheKey('카페', 6), placeImageCacheKey('카페', 3));
});

test('cached search calls Kakao once per query for a day', async () => {
  let clock = 0;
  const cache = createPlaceImageCache({ now: () => clock });
  const calls = [];
  const search = (query) =>
    searchPlaceImages({ query, config: { KAKAO_REST_API_KEY: 'k' }, fetchImpl: okFetch(calls), cache });

  const first = await search('깡우동 까치산역점');
  const again = await search(' 깡우동  까치산역점 ');
  assert.deepEqual(again, first);
  assert.equal(calls.length, 1);

  clock += 23 * 60 * 60 * 1000;
  await search('깡우동 까치산역점');
  assert.equal(calls.length, 1);

  clock += 2 * 60 * 60 * 1000;
  await search('깡우동 까치산역점');
  assert.equal(calls.length, 2);
});

test('concurrent requests for the same query share one Kakao call', async () => {
  const cache = createPlaceImageCache();
  const calls = [];
  const search = () =>
    searchPlaceImages({ query: '카페', config: { KAKAO_REST_API_KEY: 'k' }, fetchImpl: okFetch(calls), cache });
  const [a, b] = await Promise.all([search(), search()]);
  assert.equal(calls.length, 1);
  assert.deepEqual(a, b);
});

test('empty results expire after an hour and failures are not cached', async () => {
  let clock = 0;
  const cache = createPlaceImageCache({ now: () => clock });
  let calls = 0;
  let fail = true;
  const search = (query, docs = []) =>
    searchPlaceImages({
      query,
      config: { KAKAO_REST_API_KEY: 'k' },
      cache,
      fetchImpl: async () => {
        calls += 1;
        if (fail) return { ok: false, status: 429 };
        return { ok: true, json: async () => ({ documents: docs }) };
      },
    });

  await assert.rejects(search('없는 가게'), /kakao_image_search_failed:429/);
  assert.equal(cache.size, 0);
  fail = false;
  assert.deepEqual(await search('없는 가게'), []);
  assert.equal(calls, 2);
  clock += 30 * 60 * 1000;
  await search('없는 가게');
  assert.equal(calls, 2);
  clock += 31 * 60 * 1000;
  await search('없는 가게');
  assert.equal(calls, 3);
});

test('cache keeps at most maxEntries, dropping the least recently used', async () => {
  const cache = createPlaceImageCache({ maxEntries: 2 });
  const calls = [];
  const search = (query) =>
    searchPlaceImages({ query, config: { KAKAO_REST_API_KEY: 'k' }, fetchImpl: okFetch(calls), cache });

  await search('a');
  await search('b');
  await search('a'); // a를 최근으로
  await search('c'); // b가 밀려난다
  assert.equal(cache.size, 2);
  await search('a');
  assert.equal(calls.length, 3);
  await search('b');
  assert.equal(calls.length, 4);
});
