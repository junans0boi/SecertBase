-- 장소 대표 사진: 장소를 추가할 때 이미지 검색 후보 중 사용자가 고른 외부 사진.
-- 직접 올린 사진(media_url)이 있으면 그쪽이 우선이고, 이 값은 출처와 함께 보여 준다.
ALTER TABLE map_pins
  ADD COLUMN IF NOT EXISTS place_image_url TEXT NULL,
  ADD COLUMN IF NOT EXISTS place_image_source_url TEXT NULL,
  ADD COLUMN IF NOT EXISTS place_image_source_name VARCHAR(100) NULL;
