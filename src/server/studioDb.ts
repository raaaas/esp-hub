// SPDX-License-Identifier: Apache-2.0
// SQLite persistence for Plan 2/3 dynamic state (votes, installs, verified replay scores,
// and Signal City rooms) — intentionally kept out of GitHub to avoid write conflicts.

import fs from 'fs';
import path from 'path';
import {DatabaseSync} from 'node:sqlite';

export interface StudioProjectCounts {
  projectId: string;
  votes: number;
  installs: number;
}

export interface LeaderboardEntry {
  id: number;
  levelId: string;
  handle: string;
  cycles: number;
  ms: number;
  codeHash: string;
  createdAt: string;
}

export interface SignalRoomMessage {
  id: number;
  roomId: string;
  sender: string;
  payload: string;
  channel: number;
  createdAt: string;
}

export interface CustomHardwareRecord {
  id: string;
  kind: string;
  name: string;
  payloadJson: string;
  createdAt: string;
}

export interface StudioDb {
  getProjectCounts(projectId: string): StudioProjectCounts;
  getAllProjectCounts(): Record<string, {votes: number; installs: number}>;
  incrementProjectVote(projectId: string, delta: 1 | -1): StudioProjectCounts;
  incrementProjectInstall(projectId: string): StudioProjectCounts;
  addLeaderboardEntry(entry: {
    levelId: string;
    handle: string;
    cycles: number;
    ms: number;
    codeHash: string;
  }): LeaderboardEntry;
  getLeaderboard(levelId: string, limit?: number): LeaderboardEntry[];
  addRoomMessage(msg: {
    roomId: string;
    sender: string;
    payload: string;
    channel: number;
  }): SignalRoomMessage;
  getRoomMessages(roomId: string, limit?: number): SignalRoomMessage[];
  listCustomHardware(): CustomHardwareRecord[];
  upsertCustomHardware(rec: {id: string; kind: string; name: string; payloadJson: string}): CustomHardwareRecord;
  deleteCustomHardware(id: string): boolean;
}

export function openStudioDb(dbFilePath: string): StudioDb {
  const dir = path.dirname(dbFilePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, {recursive: true});
  }

  const db = new DatabaseSync(dbFilePath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS project_counts (
      project_id TEXT PRIMARY KEY,
      votes INTEGER NOT NULL DEFAULT 0,
      installs INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS leaderboard (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      level_id TEXT NOT NULL,
      handle TEXT NOT NULL,
      cycles INTEGER NOT NULL,
      ms INTEGER NOT NULL,
      code_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_leaderboard_level_cycles
      ON leaderboard (level_id, cycles ASC);
    CREATE TABLE IF NOT EXISTS signal_rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id TEXT NOT NULL,
      sender TEXT NOT NULL,
      payload TEXT NOT NULL,
      channel INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_signal_rooms_room
      ON signal_rooms (room_id, id DESC);
    CREATE TABLE IF NOT EXISTS custom_hardware (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  const selectOneCount = db.prepare(
    'SELECT project_id, votes, installs FROM project_counts WHERE project_id = ?',
  );
  const selectAllCounts = db.prepare(
    'SELECT project_id, votes, installs FROM project_counts',
  );
  const upsertVote = db.prepare(`
    INSERT INTO project_counts (project_id, votes, installs, updated_at)
    VALUES (?, MAX(0, ?), 0, ?)
    ON CONFLICT(project_id) DO UPDATE SET
      votes = MAX(0, votes + excluded.votes),
      updated_at = excluded.updated_at
  `);
  const upsertVoteDec = db.prepare(`
    INSERT INTO project_counts (project_id, votes, installs, updated_at)
    VALUES (?, 0, 0, ?)
    ON CONFLICT(project_id) DO UPDATE SET
      votes = MAX(0, votes - 1),
      updated_at = excluded.updated_at
  `);
  const upsertInstall = db.prepare(`
    INSERT INTO project_counts (project_id, votes, installs, updated_at)
    VALUES (?, 0, 1, ?)
    ON CONFLICT(project_id) DO UPDATE SET
      installs = installs + 1,
      updated_at = excluded.updated_at
  `);
  const insertScore = db.prepare(`
    INSERT INTO leaderboard (level_id, handle, cycles, ms, code_hash, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const selectScores = db.prepare(`
    SELECT id, level_id, handle, cycles, ms, code_hash, created_at
    FROM leaderboard
    WHERE level_id = ?
    ORDER BY cycles ASC, id ASC
    LIMIT ?
  `);
  const insertRoomMsg = db.prepare(`
    INSERT INTO signal_rooms (room_id, sender, payload, channel, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const selectRoomMsgs = db.prepare(`
    SELECT id, room_id, sender, payload, channel, created_at
    FROM signal_rooms
    WHERE room_id = ?
    ORDER BY id DESC
    LIMIT ?
  `);
  const selectAllCustomHardware = db.prepare(`
    SELECT id, kind, name, payload_json, created_at
    FROM custom_hardware
    ORDER BY created_at DESC
    LIMIT 200
  `);
  const upsertCustomHardwareStmt = db.prepare(`
    INSERT INTO custom_hardware (id, kind, name, payload_json, created_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      kind = excluded.kind,
      name = excluded.name,
      payload_json = excluded.payload_json,
      created_at = excluded.created_at
  `);
  const deleteCustomHardwareStmt = db.prepare(`
    DELETE FROM custom_hardware WHERE id = ?
  `);

  const getProjectCounts = (projectId: string): StudioProjectCounts => {
    const row = selectOneCount.get(projectId) as
      | {project_id: string; votes: number; installs: number}
      | undefined;
    return {
      projectId,
      votes: row?.votes ?? 0,
      installs: row?.installs ?? 0,
    };
  };

  return {
    getProjectCounts,
    getAllProjectCounts() {
      const rows = selectAllCounts.all() as Array<{
        project_id: string;
        votes: number;
        installs: number;
      }>;
      const out: Record<string, {votes: number; installs: number}> = {};
      for (const r of rows) {
        out[r.project_id] = {votes: r.votes, installs: r.installs};
      }
      return out;
    },
    incrementProjectVote(projectId: string, delta: 1 | -1) {
      const now = new Date().toISOString();
      if (delta === -1) upsertVoteDec.run(projectId, now);
      else upsertVote.run(projectId, 1, now);
      return getProjectCounts(projectId);
    },
    incrementProjectInstall(projectId: string) {
      upsertInstall.run(projectId, new Date().toISOString());
      return getProjectCounts(projectId);
    },
    addLeaderboardEntry(entry) {
      const createdAt = new Date().toISOString();
      const result = insertScore.run(
        entry.levelId,
        entry.handle,
        Math.max(0, Math.round(entry.cycles)),
        Math.max(0, Math.round(entry.ms)),
        entry.codeHash,
        createdAt,
      );
      return {
        id: Number(result.lastInsertRowid),
        levelId: entry.levelId,
        handle: entry.handle,
        cycles: Math.max(0, Math.round(entry.cycles)),
        ms: Math.max(0, Math.round(entry.ms)),
        codeHash: entry.codeHash,
        createdAt,
      };
    },
    getLeaderboard(levelId: string, limit = 20) {
      const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
      const rows = selectScores.all(levelId, safeLimit) as Array<{
        id: number;
        level_id: string;
        handle: string;
        cycles: number;
        ms: number;
        code_hash: string;
        created_at: string;
      }>;
      return rows.map((r) => ({
        id: r.id,
        levelId: r.level_id,
        handle: r.handle,
        cycles: r.cycles,
        ms: r.ms,
        codeHash: r.code_hash,
        createdAt: r.created_at,
      }));
    },
    addRoomMessage(msg) {
      const createdAt = new Date().toISOString();
      const result = insertRoomMsg.run(
        msg.roomId,
        msg.sender,
        msg.payload,
        Math.max(1, Math.min(16, Math.round(msg.channel))),
        createdAt,
      );
      return {
        id: Number(result.lastInsertRowid),
        roomId: msg.roomId,
        sender: msg.sender,
        payload: msg.payload,
        channel: Math.max(1, Math.min(16, Math.round(msg.channel))),
        createdAt,
      };
    },
    getRoomMessages(roomId: string, limit = 40) {
      const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
      const rows = selectRoomMsgs.all(roomId, safeLimit) as Array<{
        id: number;
        room_id: string;
        sender: string;
        payload: string;
        channel: number;
        created_at: string;
      }>;
      return rows.reverse().map((r) => ({
        id: r.id,
        roomId: r.room_id,
        sender: r.sender,
        payload: r.payload,
        channel: r.channel,
        createdAt: r.created_at,
      }));
    },
    listCustomHardware() {
      const rows = selectAllCustomHardware.all() as Array<{
        id: string;
        kind: string;
        name: string;
        payload_json: string;
        created_at: string;
      }>;
      return rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        name: r.name,
        payloadJson: r.payload_json,
        createdAt: r.created_at,
      }));
    },
    upsertCustomHardware(rec) {
      const createdAt = new Date().toISOString();
      upsertCustomHardwareStmt.run(rec.id, rec.kind, rec.name, rec.payloadJson, createdAt);
      return {
        id: rec.id,
        kind: rec.kind,
        name: rec.name,
        payloadJson: rec.payloadJson,
        createdAt,
      };
    },
    deleteCustomHardware(id: string) {
      const info = deleteCustomHardwareStmt.run(id);
      return Number(info.changes) > 0;
    },
  };
}
