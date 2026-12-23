import * as SQLite from 'expo-sqlite';
import type { ChurchConnectApiClient } from '@church-connect/api-client';

export interface OfflineCheckinItem {
  idempotencyKey: string;
  tenantId: string;
  sessionId: string;
  memberId: string;
  createdAt: string;
  syncStatus: 'pending' | 'synced' | 'failed';
}

const DB_NAME = 'church_connect_offline.db';

/**
 * Local offline storage schema strictly for low-sensitivity operational queues
 * (e.g., authorized attendance check-ins) and cached public content.
 * Payment credentials and confidential pastoral notes are NEVER stored locally.
 */
export async function initOfflineDb(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS offline_attendance_queue (
      idempotency_key TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      member_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      sync_status TEXT NOT NULL DEFAULT 'pending'
    );
    CREATE TABLE IF NOT EXISTS cached_public_payload (
      tenant_slug TEXT PRIMARY KEY,
      json_payload TEXT NOT NULL,
      cached_at TEXT NOT NULL
    );
  `);
  return db;
}

export async function enqueueOfflineCheckin(
  db: SQLite.SQLiteDatabase,
  item: Omit<OfflineCheckinItem, 'syncStatus'>,
): Promise<void> {
  await db.runAsync(
    `INSERT OR IGNORE INTO offline_attendance_queue (idempotency_key, tenant_id, session_id, member_id, created_at, sync_status)
     VALUES (?, ?, ?, ?, ?, 'pending')`,
    [item.idempotencyKey, item.tenantId, item.sessionId, item.memberId, item.createdAt],
  );
}

export async function listPendingCheckins(db: SQLite.SQLiteDatabase): Promise<OfflineCheckinItem[]> {
  const rows = await db.getAllAsync<{
    idempotency_key: string;
    tenant_id: string;
    session_id: string;
    member_id: string;
    created_at: string;
    sync_status: 'pending' | 'synced' | 'failed';
  }>("SELECT * FROM offline_attendance_queue WHERE sync_status = 'pending' ORDER BY created_at ASC");

  return rows.map((r) => ({
    idempotencyKey: r.idempotency_key,
    tenantId: r.tenant_id,
    sessionId: r.session_id,
    memberId: r.member_id,
    createdAt: r.created_at,
    syncStatus: r.sync_status,
  }));
}

export async function syncPendingCheckins(
  db: SQLite.SQLiteDatabase,
  api: ChurchConnectApiClient,
): Promise<{ synced: number; failed: number }> {
  const pending = await listPendingCheckins(db);
  let synced = 0;
  let failed = 0;

  for (const item of pending) {
    try {
      await api.checkinMember(item.sessionId, {
        memberId: item.memberId,
        method: 'mobile_offline',
        idempotencyKey: item.idempotencyKey,
      });
      await db.runAsync("UPDATE offline_attendance_queue SET sync_status = 'synced' WHERE idempotency_key = ?", [
        item.idempotencyKey,
      ]);
      synced += 1;
    } catch {
      await db.runAsync("UPDATE offline_attendance_queue SET sync_status = 'failed' WHERE idempotency_key = ?", [
        item.idempotencyKey,
      ]);
      failed += 1;
    }
  }

  return { synced, failed };
}

export async function cachePublicPayload(
  db: SQLite.SQLiteDatabase,
  tenantSlug: string,
  payload: unknown,
): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO cached_public_payload (tenant_slug, json_payload, cached_at)
     VALUES (?, ?, ?)`,
    [tenantSlug, JSON.stringify(payload), new Date().toISOString()],
  );
}

export async function readCachedPublicPayload<T>(
  db: SQLite.SQLiteDatabase,
  tenantSlug: string,
): Promise<T | null> {
  const row = await db.getFirstAsync<{ json_payload: string }>(
    'SELECT json_payload FROM cached_public_payload WHERE tenant_slug = ?',
    [tenantSlug],
  );
  if (!row) {
    return null;
  }
  return JSON.parse(row.json_payload) as T;
}
