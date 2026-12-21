# REST API Documentation

Last updated: 2026-07-15

Base URLs:

```text
Production: https://secretbase.cloud/api
Local:      http://localhost:4100/api
```

File uploads are served from:

```text
Production: https://secretbase.cloud/uploads/<filename>
Local:      http://localhost:4100/uploads/<filename>
```

The backend uses MariaDB through `DATABASE_URL`.

## Public MVP Contract

Except for registration and login, public endpoints require
`Authorization: Bearer <jwt>`. User identity and the active Couple are derived
from the JWT; client `user_id`, `created_by`, and route user IDs do not select a
different user or Couple.

Current public endpoint groups:

```text
POST   /auth/register, /auth/login
GET    /user/profile/:ignoredUserId
GET|POST /pairing/requests
POST   /pairing/requests/:id/accept|reject|cancel
DELETE /user/partner
DELETE /user
GET|PATCH /couple/info
POST   /couple/reunion-notice/seen
GET|POST /setlog
PATCH|DELETE /setlog/:id
PATCH   /setlog/session/:sessionId
PATCH   /setlog/session/:sessionId/order
POST|DELETE /device-token
GET|PUT /notification-prefs
GET    /retention/today
POST   /retention/today/view
PUT|DELETE /retention/today/moment
GET    /retention/beta/summary
POST   /retention/afterglow/:pinId/visit
PUT    /retention/afterglow/:visitId/contribution
GET    /retention/afterglow/pin/:pinId
GET    /retention/afterglow/beta/summary
GET|POST /map
PATCH|DELETE /map/:id
GET    /places/search
GET    /places/images
GET    /history
DELETE /history/moments/:id, /history/pins/:id
GET    /history/export
```

Pairing requires recipient acceptance. Separation makes the Couple inactive
without deleting shared data; accepting a new request between the same two
users restores that Couple. MomentLoop edits are allowed for both partners of an active Couple, while only the author can delete a moment (`moment_author_required`). Active
partners share Map edits, while only the pin creator can delete; linked pins
are archived instead of hard-deleted. `/history` and its ZIP export are
available only while waiting for pairing and include only the caller's authored
records from inactive Couples.

With `PUBLIC_FEATURE_SET=mvp`, Q&A, missions, timeline, wish tickets, reports,
balance, challenges, jukebox, capsules, albums, reflections, and premium routes
return `FEATURE_DISABLED`. The detailed catalog below includes legacy/deferred
contracts for maintenance reference; it does not override this MVP section.

## Auth

### POST `/auth/register`

Creates a user and default `User_Preference` row.

Request:

```json
{
  "email": "user@example.com",
  "password": "password",
  "user_name": "junnie",
  "full_name": "Jun",
  "nickname": "junnie",
  "birth_date": "2000-01-01"
}
```

Response:

```json
{
  "ok": true,
  "userCode": "ABC123"
}
```

Failure reasons:

```text
missing_fields
invalid_birth_date
email_already_exists
internal_error
```

### POST `/auth/login`

Returns a 7-day JWT and basic user info.

Request:

```json
{
  "email": "user@example.com",
  "password": "password"
}
```

Response:

```json
{
  "ok": true,
  "token": "jwt",
  "user": {
    "id": 1,
    "email": "user@example.com",
    "userName": "Jun",
    "fullName": "Jun",
    "nickname": "junnie",
    "birthDate": "2000-01-01",
    "userCode": "ABC123"
  }
}
```

Failure reasons:

```text
invalid_credentials
internal_error
```

### POST `/auth/google`

Verifies a Google ID token with `GOOGLE_CLIENT_ID`, creates or links a local user by email/Google subject, then returns the same app JWT format as email login.

Request:

```json
{
  "idToken": "google-id-token"
}
```

Response:

```json
{
  "ok": true,
  "token": "jwt",
  "user": {
    "UserId": 1,
    "Email": "user@gmail.com",
    "UserName": "Google User",
    "FullName": "Google User",
    "Nickname": "Google",
    "BirthDate": "2000-01-01",
    "UserCode": "ABC123",
    "PartnerCode": null,
    "RoomCode": null,
    "RoomSecret": null,
    "AuthProvider": "google",
    "GoogleLinked": true,
    "GooglePictureUrl": "https://..."
  }
}
```

Failure reasons:

```text
missing_id_token
google_login_not_configured
invalid_google_token
google_auth_failed
```

## User / Partner

### GET `/today?user_id=1`

Returns the Home Today Hub state for the current couple.

Response:

```json
{
  "ok": true,
  "date": "2026-06-21",
  "coupleId": 1,
  "streak": {
    "current": 7,
    "longest": 12,
    "completedToday": false,
    "myCompleted": true,
    "partnerCompleted": false
  },
  "question": {
    "id": 10,
    "text": "오늘 상대에게 고마웠던 순간은?",
    "scheduledDate": "2026-06-21",
    "myAnswered": true,
    "partnerAnswered": false,
    "revealAvailable": false,
    "answerCount": 1
  },
  "mission": {
    "instanceId": 3,
    "missionId": 2,
    "title": "칭찬 하나 남기기",
    "description": "오늘 상대에게 고마웠던 점이나 예뻤던 점을 하나 말해줘요.",
    "status": "active",
    "myCompleted": false,
    "partnerCompleted": true,
    "completed": false
  },
  "pending": {
    "wishTickets": 0,
    "capsulesToOpen": 0
  }
}
```

Failure reasons:

```text
missing_user_id
internal_error
```

### POST `/missions/:instanceId/complete`

Marks the current user's daily mission as complete and updates the couple streak if both partners have completed a qualifying daily action.

Request:

```json
{
  "user_id": 1
}
```

Response:

```json
{ "ok": true }
```

Failure reasons:

```text
missing_fields
mission_not_found
forbidden_user
internal_error
```

### GET `/timeline?user_id=1&limit=30`

Returns recent automatic couple timeline events.

Events are written by retention actions such as question answers, mission completions, and streak completion.

Response:

```json
{
  "ok": true,
  "events": [
    {
      "id": 1,
      "couple_id": 1,
      "event_type": "question_answered",
      "actor_user_id": 1,
      "ActorName": "Jun",
      "title": "오늘의 질문 답변 완료",
      "body": "한 사람이 오늘의 질문에 답했어요.",
      "event_date": "2026-06-21T00:00:00.000Z"
    }
  ]
}
```

Failure reasons:

```text
missing_user_id
internal_error
```

### GET `/user/profile/:userId`

Returns the user profile, partner code, and room credentials used for Socket.IO.

The display name for games should use `Nickname` first. `UserName` is retained for older client compatibility and is updated to the same value as `Nickname`.

### PATCH `/user/profile/:userId`

Updates editable profile fields.

Request:

```json
{
  "fullName": "Jun",
  "nickname": "junnie",
  "birthDate": "2000-01-01"
}
```

Response:

```json
{
  "ok": true,
  "user": {
    "UserId": 1,
    "Email": "user@example.com",
    "FullName": "Jun",
    "Nickname": "junnie",
    "BirthDate": "2000-01-01",
    "UserCode": "ABC123",
    "AuthProvider": "password",
    "GoogleLinked": false
  }
}
```

Failure reasons:

```text
missing_fields
invalid_length
invalid_birth_date
user_not_found
internal_error
```

### PATCH `/user/password/:userId`

Changes the password for password-login accounts.

Request:

```json
{
  "currentPassword": "old-password",
  "newPassword": "new-password"
}
```

Failure reasons:

```text
missing_fields
weak_password
password_login_not_enabled
invalid_current_password
user_not_found
internal_error
```

### POST `/user/partner`

Pairs the current user with a partner by `UserCode`. The server updates both users' `PartnerCode` and creates a deterministic couple room.

Request:

```json
{
  "userId": 1,
  "partnerCode": "XYZ789"
}
```

Response:

```json
{ "ok": true }
```

Failure reasons:

```text
missing_fields
partner_not_found
cannot_pair_with_self
internal_error
```

### DELETE `/user/partner`

Disconnects the current user from their partner. The editor is derived from the JWT `Authorization` header. The server clears both users' `PartnerCode` values and removes the current `Couples` row so each user can pair with someone else later.

Historical archive rows that already reference the old `couple_id` are not deleted.

Headers:

```text
Authorization: Bearer <jwt>
```

Response:

```json
{ "ok": true }
```

Failure reasons:

```text
unauthorized
couple_not_found
internal_error
```

### DELETE `/user`

Permanently deletes the authenticated user's account (tombstone transition) and cleans up their data.

- If the user registered via email, the request body **must** contain their current password.
- If the user registered via Google, no password is required.
- The active couple status is set to `inactive` and the partner is notified via WebSocket.
- The user's `setlog_posts` and physical media files are permanently deleted.
- The user's `map_pins` are either anonymized (if linked to a moment) or hard-deleted.
- The user's row in the `Users` table becomes a tombstone (emails/names cleared, `IsDeleted=1`).

Headers:

```text
Authorization: Bearer <jwt>
Content-Type: application/json
```

Request (only for email users):

```json
{
  "password": "currentPassword"
}
```

Response:

```json
{ "ok": true }
```

Failure reasons:

```text
unauthorized
password_required
invalid_password
user_not_found
internal_error
```

## Couple

### GET `/couple/info?user_id=1`

Returns couple metadata for the home screen.

Response:

```json
{
  "ok": true,
  "coupleId": 1,
  "startDate": "2026-06-01",
  "dDay": 20,
  "partnerName": "Partner",
  "partnerCode": "XYZ789"
}
```

### PATCH `/couple/info`

Updates the couple start date.

Request:

```json
{
  "user_id": 1,
  "start_date": "2026-06-01"
}
```

Response:

```json
{ "ok": true }
```

## Setlog / Moment Loop

Setlog supports text, image, and video records. Upload field name is `media`.

### GET `/setlog`

Query parameters:

- `month`: optional `YYYY-MM`
- `user_id`: optional. If the user belongs to a couple, the API returns the couple's records.

Response:

```json
{
  "ok": true,
  "posts": [
    {
      "id": 1,
      "couple_id": 1,
      "user_id": 1,
      "map_pin_id": 12,
      "user_code": "ABC123",
      "media_type": "image",
      "media_url": "/uploads/media-1781760000000.png",
      "caption": "한강 데이트",
      "tags": "[\"date\"]",
      "taken_at": "2026-06-20",
      "captured_at": "2026-06-20T12:00:00.000Z",
      "session_id": "upload-session-id",
      "position": 0,
      "today_moment": false,
      "media_edit_locked": false,
      "UserName": "Jun"
    }
  ]
}
```

When a partner-authored post is a locked Today Moment, the list keeps only its id, author, and Business Date so the UI can show that a contribution exists. `caption`, `media_type`, `media_url`, `tags`, `captured_at`, `map_pin_id`, linked place fields, session id, and reactions are `null`, and `today_locked` is `true`. After both users contribute, the normal fields return and `today_locked` is `false`.

### POST `/setlog`

Content type:

```text
multipart/form-data
```

Fields:

- `media`: optional file, max 30MB. Video must be at most 60s (`clip_too_long` otherwise); it is stored as a 720p H.264/AAC MP4, remuxed without re-encoding when it already is one, and conversion that takes over 120s fails with `clip_conversion_failed`.
- user identity is derived from the JWT
- `caption`: required for text-only posts
- `tags`: JSON array string, optional
- `taken_at`: required `YYYY-MM-DD`
- `captured_at`: optional timestamp
- `session_id`: optional immutable upload-group id (generated when omitted)
- `position`: optional non-negative position within the session
- `client_request_id`: optional stable per-author idempotency key, max 64 characters. Replaying it returns the existing post with HTTP 200 and removes any newly uploaded duplicate file.
- `media_type`: optional `text`, `image`, `video`
- `map_pin_id`: optional Secret Map pin id. The pin must belong to the same user or couple scope.
- `today_moment`: optional boolean. When true, `taken_at` must equal the current `Asia/Seoul` Business Date and MomentLoop creation plus Today Moment designation commit atomically.

Response:

```json
{
  "ok": true,
  "post": {}
}
```

New posts return HTTP 201. Idempotent replays return HTTP 200 with the same response shape.

### PATCH `/setlog/session/:sessionId`

Updates `caption`, `taken_at`, `tags`, and/or `map_pin_id` for every post in the authenticated author's session. `session_id` cannot be changed. The update is atomic and requires at least one recognized field. Changing the date clears a pending Today Moment designation for a different date; a revealed Today Moment date cannot be changed.

### PATCH `/setlog/session/:sessionId/order`

Body: `{ "order": [postId, ...] }`. The list must contain each post in the authenticated author's session exactly once. Positions are reassigned from zero in the supplied order. Partners cannot reorder another author's session.

Once a session contains a revealed Today Moment, adding or removing its media is rejected. Text and metadata remain editable subject to the revealed-date rule.

### Device notifications

`POST /device-token` accepts `{ "token": "…", "platform": "android|ios|web", "appVersion": "…" }`; registering an existing token transfers it to the authenticated account. `DELETE /device-token` revokes only the caller's matching token. Both require an authenticated JWT.

`GET /notification-prefs` returns the caller's service-notification settings. `PUT /notification-prefs` accepts a partial object containing any of `partner_moment`, `today_loop`, `game_invite`, `quiet_hours_enabled`, `quiet_start`, `quiet_end`, and `reveal_hour`. Quiet-hour times use `HH:MM` in Korea Standard Time; omitted fields retain their current values. Push payloads contain destination identifiers, not captions or location text.

### DELETE `/setlog/:id`

Response:

```json
{ "ok": true }
```

## Today Moment / Today Loop

All Today endpoints derive the user and active Couple from the JWT. The Business Date is calculated by the server in `Asia/Seoul`.

### GET `/retention/today`

Returns the authenticated user's Today state. Before the partner contributes, the response only exposes whether a partner Today Moment exists; partner content is not returned by this endpoint.

```json
{
  "ok": true,
  "date": "2026-07-29",
  "status": "self_waiting",
  "hasPartnerMoment": false,
  "revealedAt": null,
  "myMoment": {
    "id": 47,
    "media_type": "text",
    "caption": "오늘의 한 장면",
    "map_pin_id": null,
    "linked_place_name": null
  },
  "partnerMoment": null
}
```

`partnerMoment` remains `null` until both users contribute. After reveal it contains the partner's MomentLoop projection. If an author deletes a revealed source MomentLoop, that side is returned as `{ "user_id": 1, "UserName": "...", "deleted": true }` without former content.

Statuses: `empty`, `partner_waiting`, `self_waiting`, `complete`, `viewed`.

### PUT `/retention/today/moment`

Designates an existing MomentLoop authored by the authenticated user on the current Business Date. It can be replaced until both users contribute and the Today Loop is revealed.

```json
{ "post_id": 47 }
```

Failure reasons:

```text
invalid_post_id
today_moment_not_found
today_loop_locked
active_couple_required
```

### DELETE `/retention/today/moment`

Removes the authenticated user's designation before reveal without deleting the underlying MomentLoop. The operation is idempotent. A revealed Today Loop returns `today_loop_locked`.

### POST `/retention/today/view`

Records the authenticated user's first open of the revealed Today Loop for the current Business Date. Repeated calls are idempotent and return the original `viewedAt`. Calling before both users contribute returns `today_loop_not_revealed`.

### GET `/retention/beta/summary?days=7`

Returns Couple-scoped MVP beta totals for 1–30 Business Dates: completed loop days, Today Moments, partner views within 24 hours, and the resulting view rate. It never returns captions, media, or location data. Ad metrics are intentionally excluded until the ad path ships.

## Date Afterglow

### POST `/retention/afterglow/:pinId/visit`

Turns an active-Couple `wishlist` pin into an Afterglow visit for the server Business Date and atomically updates the pin to `visited`. The first call returns `201`; retries by either Couple member return the same visit with `200`. Pins outside the active Couple return `404`, and a legacy visited pin without an Afterglow visit returns `afterglow_requires_wishlist`.

### PUT `/retention/afterglow/:visitId/contribution`

Creates or replaces only the authenticated member's contribution. `post_id` must identify that member's MomentLoop on the visit date, directly linked to the visit's pin. `caption` is optional up to 120 characters and `emotion_tag` is optional up to 24 characters. The partner does not need to contribute. Deleting the MomentLoop later preserves a content-free tombstone.

### GET `/retention/afterglow/pin/:pinId`

Returns the current visit and one stable slot per Couple member. Each slot reports empty, contributed, or deleted state. Content and media are present only for a live contribution in the active Couple.

### GET `/retention/afterglow/beta/summary?days=7`

Returns content-free, Couple-scoped visit and contribution totals for 1–30 Business Dates. `visitContributionRate` measures visits with at least one contribution; `contributionRate` uses two possible contribution slots per visit.

## Map

### GET `/places/search`

Searches external place providers through the backend. Kakao Local is preferred when configured. NAVER API HUB Search Local is used for Naver Local place search when `NAVER_SEARCH_CLIENT_ID` and `NAVER_SEARCH_CLIENT_SECRET` are configured. Naver Cloud Maps keys are separate and can be used for reverse geocoding/geocoding fallback.

When `lat` and `lng` are provided, the backend calculates `distanceMeters` for returned places and sorts nearby places first. Because NAVER Local does not natively support coordinate-biased local search, the backend may reverse-geocode the coordinate into region hints and merge region-augmented searches such as `강서구 철길부산집` with the original query.

Query parameters:

```text
q=성수 카페
limit=10
lat=37.544
lng=127.055
```

Response:

```json
{
  "ok": true,
  "places": [
    {
      "provider": "kakao",
      "providerPlaceId": "123",
      "name": "성수 카페",
      "category": "카페",
      "categoryCode": "CE7",
      "address": "서울 성동구 성수동",
      "roadAddress": "서울 성동구 성수이로",
      "phone": "02-123-4567",
      "placeUrl": "https://place.map.kakao.com/123",
      "latitude": 37.544,
      "longitude": 127.055,
      "distanceMeters": 140
    }
  ],
  "providers": {
    "kakao": { "enabled": false },
    "naver": { "enabled": true },
    "naverMaps": { "enabled": false }
  },
  "regionHints": ["마곡지구도시개발지구", "가양1동", "강서구", "서울특별시"],
  "errors": {}
}
```

Failure reasons:

```text
missing_query
place_search_not_configured
place_search_failed
```

### GET `/places/images`

Returns candidate photos for a place from Kakao (Daum) image search, using `KAKAO_REST_API_KEY`. Results are mostly blog and review-site photos, so the app shows them as choices and the user picks one (or none); nothing is attached automatically. The backend drops shopping product images (`shop-phinf.pstatic.net`) and keeps at most one photo per source post (`sourceUrl`).

Results are cached in memory per normalized query (spacing/case ignored) for 24 hours, or 1 hour when nothing was found; failures are not cached, and concurrent requests for the same query share one upstream call. The cache keeps up to 1,000 queries and is cleared on restart. Kakao image search is free up to 30,000 calls per day per app.

Query parameters:

```text
q=깡우동 까치산역점
limit=6        # 1–10, default 6
```

Response:

```json
{
  "ok": true,
  "images": [
    {
      "imageUrl": "https://postfiles.pstatic.net/.../photo.jpg",
      "thumbnailUrl": "https://search3.kakaocdn.net/argon/130x130_85_c/...",
      "sourceUrl": "http://blog.naver.com/...",
      "sourceName": "네이버블로그",
      "width": 720,
      "height": 1280
    }
  ]
}
```

Failure reasons:

```text
missing_query
place_images_not_configured
place_images_failed
```

### GET `/map`

Returns map pins scoped to the requesting user. If the user belongs to a couple, the response includes that couple's pins; otherwise it includes only the user's own pins.

Query parameters:

```text
user_id=1
```

Failure reasons:

```text
missing_user_id
internal_error
```

### POST `/map`

Request:

```json
{
  "place_name": "을지로 술집",
  "latitude": 37.5665,
  "longitude": 126.978,
  "category": "restaurant",
  "rating": 5,
  "visit_date": "2026-06-20",
  "memo": "분위기 좋음",
  "created_by": "ABC123",
  "user_id": 1,
  "status": "visited",
  "emotion_tags": ["또 가자", "사진 맛집"],
  "place_image_url": "https://postfiles.pstatic.net/.../photo.jpg",
  "place_image_source_url": "http://blog.naver.com/...",
  "place_image_source_name": "네이버블로그"
}
```

`place_image_*` are optional and hold the photo the user picked from `GET /places/images`. `place_image_url` and `place_image_source_url` must be `http(s)` URLs (max 2048 chars), otherwise the request fails with `invalid_place_image_url`. A photo the couple uploads (`media_url`) is shown before the place photo.

Response:

```json
{
  "ok": true,
  "id": 1
}
```

### PATCH `/map/:id`

Updates a map pin. Only the original author can update it. The backend derives the editor from the JWT `Authorization` header, checks it against `map_pins.user_id`, and uses a legacy fallback to `created_by` UserCode for old rows without `user_id`.

Headers:

```text
Authorization: Bearer <jwt>
Content-Type: application/json
```

Request:

```json
{
  "rating": 4,
  "memo": "재방문 의향 있음",
  "visit_date": "2026-06-20",
  "status": "visited",
  "emotion_tags": ["또 가자"]
}
```

Sending `place_image_url` (with optional `place_image_source_url` / `place_image_source_name`) replaces the place photo; an empty or `null` `place_image_url` clears all three.

Response:

```json
{ "ok": true }
```

Failure reasons:

```text
unauthorized
missing_fields
invalid_status
not_found
forbidden
internal_error
```

### DELETE `/map/:id`

Deletes a map pin. Only the original author can delete it. The editor is derived from the JWT `Authorization` header.

Headers:

```text
Authorization: Bearer <jwt>
```

Response:

```json
{ "ok": true }
```

Failure reasons:

```text
unauthorized
not_found
forbidden
internal_error
```

## Daily Q&A

### GET `/qa/today`

Creates today's question from the built-in pool if no row exists.

Response:

```json
{
  "ok": true,
  "question": {
    "id": 1,
    "question": "오늘 가장 행복했던 순간은?",
    "scheduled_date": "2026-06-20"
  },
  "answers": []
}
```

### POST `/qa/answer`

Request:

```json
{
  "question_id": 1,
  "user_id": 1,
  "answer": "저녁 먹을 때"
}
```

Response:

```json
{
  "ok": true,
  "id": 1
}
```

## Challenges

### GET `/challenges`

Returns active challenges.

### POST `/challenges`

Request:

```json
{
  "title": "벤치프레스 100kg",
  "description": "3개월 안에 달성",
  "target_value": 100,
  "unit": "kg",
  "owner_id": "ABC123",
  "start_date": "2026-06-20",
  "target_date": "2026-09-20"
}
```

Response:

```json
{
  "ok": true,
  "id": 1
}
```

### POST `/challenges/:id/log`

Adds progress and completes the challenge when `current_value >= target_value`.

Request:

```json
{
  "value": 5,
  "note": "오늘 운동"
}
```

Response:

```json
{ "ok": true }
```

## Jukebox

### GET `/jukebox`

Returns uploaded tracks.

### POST `/jukebox`

Content type:

```text
multipart/form-data
```

Fields:

- `audio`: required file
- `title`: required
- `artist`: optional
- `duration_sec`: optional
- `uploaded_by`: required

Response:

```json
{
  "ok": true,
  "id": 1
}
```

## Time Capsules

### GET `/capsules`

Returns capsules with computed `is_openable`.

### POST `/capsules`

`open_date` must be in the future.

Request:

```json
{
  "title": "1년 뒤 편지",
  "message": "보고 싶을 때 열기",
  "created_by": "ABC123",
  "open_date": "2027-06-20"
}
```

Response:

```json
{ "ok": true }
```

### PATCH `/capsules/:id/open`

Opens a capsule only when `open_date <= today`.

Response:

```json
{ "ok": true }
```

Failure reasons:

```text
not_found
not_yet
internal_error
```

## Health

### GET `/health`

Not under `/api`.

```text
https://secretbase.cloud/health
```

Response:

```json
{ "ok": true }
```
