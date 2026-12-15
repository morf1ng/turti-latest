/** Заказы и отзывы: файл базы SQLite. Если заданы ключи Vercel KV — берётся он. */

import fs from "fs";
import path from "path";

const mem = globalThis.__TURTI_KV__ || (globalThis.__TURTI_KV__ = new Map());

let sqlitePromise = null;
let writeTail = Promise.resolve();

function enqueue(fn) {
  const run = writeTail.then(fn, fn);
  writeTail = run.then(
    () => {},
    () => {}
  );
  return run;
}

function useVercelKv() {
  return Boolean(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);
}

export function databaseFile() {
  return process.env.DATABASE_PATH || path.join(process.cwd(), "data", "turti.sqlite");
}

async function kvClient() {
  if (!useVercelKv()) return null;
  const { kv } = await import("@vercel/kv");
  return kv;
}

async function sqlite() {
  if (!sqlitePromise) sqlitePromise = openSqlite();
  return sqlitePromise;
}

async function openSqlite() {
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import("node:sqlite"));
  } catch {
    throw new Error(
      "Нужен Node.js 22 или новее: в нём есть встроенная база. Сейчас " + process.version
    );
  }
  const file = databaseFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
  return db;
}

function readRow(db, key) {
  const row = db.prepare("SELECT value FROM kv WHERE key = ?").get(key);
  if (!row) return null;
  try {
    return JSON.parse(row.value);
  } catch {
    return null;
  }
}

function writeRow(db, key, value) {
  db.prepare(
    `INSERT INTO kv (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, JSON.stringify(value ?? null));
}

export async function initStore() {
  if (useVercelKv()) return { kind: "kv" };
  const db = await sqlite();
  db.prepare("SELECT COUNT(*) AS n FROM kv").get();
  return { kind: "sqlite", file: databaseFile() };
}

export function storeGet(key) {
  return enqueue(async () => {
    const kv = await kvClient();
    if (kv) return kv.get(key);
    try {
      return readRow(await sqlite(), key);
    } catch {
      return mem.get(key) ?? null;
    }
  });
}

export function storeSet(key, value) {
  return enqueue(async () => {
    const kv = await kvClient();
    if (kv) {
      await kv.set(key, value);
      return;
    }
    try {
      writeRow(await sqlite(), key, value);
    } catch {
      mem.set(key, value);
    }
  });
}

export function storeDel(key) {
  return enqueue(async () => {
    const kv = await kvClient();
    if (kv) {
      await kv.del(key);
      return;
    }
    try {
      (await sqlite()).prepare("DELETE FROM kv WHERE key = ?").run(key);
    } catch {
      mem.delete(key);
    }
  });
}

export function storeListPush(key, value, max = 5000, unique = false) {
  return enqueue(async () => {
    const kv = await kvClient();
    if (kv) {
      let list = (await kv.get(key)) || [];
      if (unique) list = list.filter(entry => entry !== value);
      list.unshift(value);
      if (list.length > max) list.length = max;
      await kv.set(key, list);
      return list;
    }
    const db = await sqlite();
    let list = readRow(db, key) || [];
    if (unique) list = list.filter(entry => entry !== value);
    list.unshift(value);
    if (list.length > max) list.length = max;
    writeRow(db, key, list);
    return list;
  });
}

export function storeListRemove(key, predicate) {
  return enqueue(async () => {
    const kv = await kvClient();
    if (kv) {
      const list = (await kv.get(key)) || [];
      const next = list.filter((x) => !predicate(x));
      await kv.set(key, next);
      return next;
    }
    const db = await sqlite();
    const list = readRow(db, key) || [];
    const next = list.filter((x) => !predicate(x));
    writeRow(db, key, next);
    return next;
  });
}

export function storeIncr(key, ttlSec = 3600) {
  return enqueue(async () => {
    const kv = await kvClient();
    if (kv) {
      const n = await kv.incr(key);
      if (n === 1) await kv.expire(key, ttlSec);
      return n;
    }
    const db = await sqlite();
    const now = Date.now();
    const cur = readRow(db, key);
    let n = 1;
    let exp = now + ttlSec * 1000;
    if (cur && typeof cur === "object" && cur.exp > now && typeof cur.n === "number") {
      n = cur.n + 1;
      exp = cur.exp;
    }
    writeRow(db, key, { n, exp });
    return n;
  });
}
