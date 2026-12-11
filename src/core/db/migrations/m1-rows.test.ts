import { afterEach, describe, expect, it } from 'vitest';
import { migratedTestDb, type MigratedTestDb } from '../testing';

/**
 * R98 (L02 §5.4): open the M1 schema with `foreign_keys = ON` and insert one minimal row into
 * every table. A `REFERENCES` clause naming a missing table makes every write to its table fail,
 * so this catches a column pulled forward from a later milestone.
 */
const ROWS: Record<string, string> = {
  kernel_meta: `insert into kernel_meta values ('test.key', '1', 0)`,
  settings: `insert into settings values ('appearance.theme', '"dark"', 0, 'local-desktop')`,
  change_feed: `insert into change_feed (topic, op, at) values ('agents', 'invalidate', 0)`,
  events: `insert into events (id, name, at, principal, origin) values ('evt_1', 'agent.created', 0, 'local-desktop', null)`,
  idempotency_keys: `insert into idempotency_keys values ('k', 'local-desktop', 'agents.create', 'h', '{}', 0)`,
  device_settings: `insert into device_settings values ('local-desktop', 'appearance.density', '"compact"', 0)`,
  jobs: `insert into jobs (id, kind, run_at, created_at, updated_at) values ('job_1', 'blobs.gc', 0, 0, 0)`,
  blobs: `insert into blobs (id, size_bytes, mime, created_at) values ('blb_1', 0, 'image/png', 0)`,
  blob_refs: `insert into blob_refs values ('blb_1', 'avatar', 'usr_local', 0)`,
  vault_keys: `insert into vault_keys (id, wrap_method, wrapped_key, check_value, created_at) values ('vk_1', 'safe-storage', x'00', x'00', 0)`,
  secrets: `insert into secrets (id, kind, label, key_id, nonce, ciphertext, created_at, updated_at) values ('sec_1', 'api-key', 'Key', 'vk_1', x'00', x'00', 0, 0)`,
  trusted_folders: `insert into trusted_folders (path, granted_at, granted_by) values ('/work', 0, 'local-desktop')`,
  media_allowlist: `insert into media_allowlist values ('img.example', 'user', null, 0)`,
  secure_forms: `insert into secure_forms (id, origin, purpose_key, fields, expires_at, created_at) values ('sfm_1', 'ui', 'k', '[]', 0, 0)`,
  profile: `insert into profile (name, created_at, updated_at) values ('Ada', 0, 0)`,
  agents: `insert into agents (id, name, name_key, role, mascot_seed, mascot_shape, mascot_hue, output_dir, sort_key, created_at, updated_at) values ('agt_1', 'Ada', 'ada', 'Writer', 's', 'bean', 'fog', '/out', 1, 0, 0)`,
  agent_instruction_versions: `insert into agent_instruction_versions values ('agt_1', 1, 'Write.', 'user', 0)`,
  agent_extra_dirs: `insert into agent_extra_dirs values ('agt_1', '/extra', 'write', 0)`,
  agent_activity: `insert into agent_activity (id, agent_id, at, kind, key) values ('evt_1', 'agt_1', 0, 'message', 'k')`,
  agent_templates: `insert into agent_templates (id, name, name_key, role, mascot_seed, mascot_shape, mascot_hue, instructions, saved_at) values ('tpl_1', 'T', 't', 'Writer', 's', 'star', 'sky', 'Write.', 0)`,
  agent_template_skills: `insert into agent_template_skills (template_id, name, title, instructions) values ('tpl_1', 'skill', 'Skill', 'Do.')`,
  agent_drafts: `insert into agent_drafts values ('drf_1', 'window-1', 'identity', '{}', 0)`,
  onboarding_created_agents: `insert into onboarding_created_agents values ('idem-1', 'writer', 'agt_1')`,
  agent_tombstones: `insert into agent_tombstones values ('agt_0', 'Gone', '{}', 0)`,
  conversations: `insert into conversations (id, kind, title, lead_agent_id, created_at, updated_at) values ('cnv_1', 'dm', 'Ada', 'agt_1', 0, 0)`,
  search_docs: `insert into search_docs (kind, entity_id, title, body, keywords, updated_at) values ('agent', 'agt_1', 'Ada', '', 'Writer', 0)`,
  search_fts: `select 1 from search_fts where search_fts match 'ada'`,
  search_titles_tri: `select 1 from search_titles_tri where search_titles_tri match 'ada'`,
  inbox_items: `insert into inbox_items (id, kind, title_key, href, event_seq, at, created_at, agent_id, conversation_id) values ('inb_1', 'notice', 'k', '/', 1, 0, 0, 'agt_1', 'cnv_1')`,
  // M2 (L04 §2, L21 §2.1–§2.3).
  provider_connections: `insert into provider_connections (id, brand, name, created_at, updated_at) values ('prv_1', 'anthropic', 'Anthropic', 0, 0)`,
  provider_credentials: `insert into provider_credentials (id, connection_id, kind, label, created_at, updated_at) values ('crd_1', 'prv_1', 'api-key', 'Key', 0, 0)`,
  models: `insert into models (id, connection_id, slug, profile_json, profile_source, synced_at) values ('prv_1:m', 'prv_1', 'm', '{}', 'inferred', 0)`,
  catalogue_snapshots: `insert into catalogue_snapshots (source, fetched_at, sha256, body) values ('bundled', 0, 'h', x'00')`,
  model_overrides: `insert into model_overrides values ('anthropic/m', '{}', 0)`,
  price_rules: `insert into price_rules values ('prr_1', 'anthropic/m', 1, 0, 'models.dev', '{}', 0)`,
  plan_periods: `insert into plan_periods (credential_id, connection_id, valid_from) values ('crd_1', 'prv_1', 0)`,
  usage_windows: `insert into usage_windows (credential_id, window_key, label, source) values ('crd_1', 'credits', 'Credits', 'provider-api')`,
  usage_window_history: `insert into usage_window_history values ('crd_1', 'credits', 1, 0.5)`,
  model_defaults: `update model_defaults set chat_model_id = 'prv_1:m'`,
  usage_events: `insert into usage_events (id, at, started_at, idempotency_key, purpose, runtime, source, provider_brand, provider_label, model_id, model_slug, model_label, cost_source, status, local_bucket, local_weekday) values ('use_1', 0, 0, 'k', 'connection-test', 'native', 'api', 'anthropic', 'Anthropic', 'prv_1:m', 'm', 'M', 'none', 'ok', '2026-01-01T00', 3)`,
  usage_hourly: `insert into usage_hourly (local_bucket, source, purpose, local_weekday) values ('2026-01-01T00', 'api', 'connection-test', 3)`,
  usage_cumulative: `insert into usage_cumulative values ('codex', 't', 'm', '{}', 0)`,
};

let t: MigratedTestDb | undefined;
afterEach(() => t?.close());

describe('M1 and M2 schema with foreign_keys = ON (R98)', () => {
  it('takes a minimal row in every table', () => {
    t = migratedTestDb();
    const conn = t.db.conn;
    expect(conn.pragma('foreign_keys', { simple: true })).toBe(1);

    const shadow = /^search_(fts|titles_tri)_(data|idx|docsize|config|content)$/;
    const tables = (
      conn
        .prepare(
          "select name from sqlite_schema where type = 'table' and name not in ('sqlite_sequence', 'schema_migrations')",
        )
        .pluck()
        .all() as string[]
    ).filter((name) => !shadow.test(name));
    expect(tables.sort()).toEqual(Object.keys(ROWS).sort());

    for (const [table, sql] of Object.entries(ROWS)) {
      if (sql.startsWith('select')) {
        expect(conn.prepare(sql).all(), table).toHaveLength(1);
      } else {
        expect(conn.prepare(sql).run().changes, table).toBe(1);
      }
    }
    expect(conn.pragma('foreign_key_check')).toEqual([]);
    expect(conn.pragma('integrity_check', { simple: true })).toBe('ok');
  });
});
