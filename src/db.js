import sqlite3 from "sqlite3";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dbPath = path.join(__dirname, "..", "data.sqlite");
sqlite3.verbose();
export const db = new sqlite3.Database(dbPath);

export function initDB() {
  db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      discord_id TEXT UNIQUE,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    db.run(`CREATE TABLE IF NOT EXISTS orders(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT,
      user_id TEXT,
      item_id TEXT,
      item_name TEXT,
      amount REAL,
      status TEXT,
      txid TEXT,
      e2eid TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      paid_at DATETIME,
      delivered_at DATETIME
    )`);
  });
}

export function createOrder({ guildId, userId, itemId, itemName, amount, status, txid }) {
  return new Promise((resolve, reject) => {
    const stmt = `INSERT INTO orders (guild_id, user_id, item_id, item_name, amount, status, txid)
                  VALUES (?, ?, ?, ?, ?, ?, ?)`;
    db.run(stmt, [guildId, userId, itemId, itemName, amount, status, txid], function (err) {
      if (err) return reject(err);
      resolve({ id: this.lastID });
    });
  });
}

export function markPaidByTxid({ txid, e2eid }) {
  return new Promise((resolve, reject) => {
    const stmt = `UPDATE orders SET status='PAID', paid_at=CURRENT_TIMESTAMP, e2eid=? WHERE txid=?`;
    db.run(stmt, [e2eid, txid], function (err) {
      if (err) return reject(err);
      resolve(this.changes);
    });
  });
}

export function markDelivered(orderId) {
  return new Promise((resolve, reject) => {
    const stmt = `UPDATE orders SET status='DELIVERED', delivered_at=CURRENT_TIMESTAMP WHERE id=?`;
    db.run(stmt, [orderId], function (err) {
      if (err) return reject(err);
      resolve(this.changes);
    });
  });
}

export function getOrderByTxid(txid) {
  return new Promise((resolve, reject) => {
    db.get(`SELECT * FROM orders WHERE txid=?`, [txid], (err, row) => {
      if (err) return reject(err);
      resolve(row);
    });
  });
}

export function listOrdersByUser(userId) {
  return new Promise((resolve, reject) => {
    db.all(`SELECT * FROM orders WHERE user_id=? ORDER BY created_at DESC LIMIT 10`, [userId], (err, rows) => {
      if (err) return reject(err);
      resolve(rows);
    });
  });
}