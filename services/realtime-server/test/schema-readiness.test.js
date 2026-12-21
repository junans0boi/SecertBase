import assert from 'node:assert/strict';
import test from 'node:test';
import { assertSchemaReady } from '../src/schema-readiness.js';

const schemaRows = {
  tables: [
    { TABLE_NAME: 'Users' },
    { TABLE_NAME: 'setlog_posts' },
    { TABLE_NAME: 'map_pins' },
    { TABLE_NAME: 'setlog_reactions' },
    { TABLE_NAME: 'device_tokens' },
    { TABLE_NAME: 'notification_prefs' },
    { TABLE_NAME: 'couple_notes' },
  ],
  columns: [
    { TABLE_NAME: 'Users', COLUMN_NAME: 'IsDeleted' },
    { TABLE_NAME: 'Users', COLUMN_NAME: 'DeletedAt' },
    { TABLE_NAME: 'setlog_posts', COLUMN_NAME: 'map_pin_id' },
    { TABLE_NAME: 'setlog_posts', COLUMN_NAME: 'session_id' },
    { TABLE_NAME: 'setlog_posts', COLUMN_NAME: 'position' },
    { TABLE_NAME: 'setlog_posts', COLUMN_NAME: 'client_request_id' },
    { TABLE_NAME: 'map_pins', COLUMN_NAME: 'media_url' },
    { TABLE_NAME: 'map_pins', COLUMN_NAME: 'place_image_url' },
    { TABLE_NAME: 'map_pins', COLUMN_NAME: 'place_image_source_url' },
    { TABLE_NAME: 'map_pins', COLUMN_NAME: 'place_image_source_name' },
    { TABLE_NAME: 'device_tokens', COLUMN_NAME: 'token' },
    { TABLE_NAME: 'device_tokens', COLUMN_NAME: 'revoked_at' },
    { TABLE_NAME: 'couple_notes', COLUMN_NAME: 'couple_id' },
    { TABLE_NAME: 'couple_notes', COLUMN_NAME: 'sender_id' },
    { TABLE_NAME: 'couple_notes', COLUMN_NAME: 'body' },
    { TABLE_NAME: 'couple_notes', COLUMN_NAME: 'open_at' },
    { TABLE_NAME: 'couple_notes', COLUMN_NAME: 'delivered_at' },
    { TABLE_NAME: 'couple_notes', COLUMN_NAME: 'read_at' },
    { TABLE_NAME: 'couple_notes', COLUMN_NAME: 'deleted_at' },
    { TABLE_NAME: 'couple_notes', COLUMN_NAME: 'client_request_id' },
    { TABLE_NAME: 'notification_prefs', COLUMN_NAME: 'partner_moment' },
    { TABLE_NAME: 'notification_prefs', COLUMN_NAME: 'today_loop' },
    { TABLE_NAME: 'notification_prefs', COLUMN_NAME: 'game_invite' },
    { TABLE_NAME: 'notification_prefs', COLUMN_NAME: 'partner_note' },
    { TABLE_NAME: 'notification_prefs', COLUMN_NAME: 'anniversary_eve' },
    { TABLE_NAME: 'notification_prefs', COLUMN_NAME: 'two_answers_waiting' },
    { TABLE_NAME: 'notification_prefs', COLUMN_NAME: 'quiet_hours_enabled' },
    { TABLE_NAME: 'notification_prefs', COLUMN_NAME: 'quiet_start' },
    { TABLE_NAME: 'notification_prefs', COLUMN_NAME: 'quiet_end' },
    { TABLE_NAME: 'notification_prefs', COLUMN_NAME: 'reveal_hour' },
  ],
};

const fakeQuery = async (sql) => ({
  rows: sql.includes('INFORMATION_SCHEMA.TABLES')
    ? schemaRows.tables
    : schemaRows.columns,
});

test('schema readiness passes when request-time dependencies exist', async () => {
  assert.deepEqual(await assertSchemaReady({ queryFn: fakeQuery }), { ok: true });
});

test('schema readiness fails before serving when a dependency is missing', async () => {
  await assert.rejects(
    assertSchemaReady({
      queryFn: async (sql) => {
        const result = await fakeQuery(sql);
        return {
          rows: result.rows.filter((row) =>
            !(row.TABLE_NAME === 'map_pins' && row.COLUMN_NAME === 'media_url')),
        };
      },
    }),
    /Missing column map_pins\.media_url/,
  );
});
