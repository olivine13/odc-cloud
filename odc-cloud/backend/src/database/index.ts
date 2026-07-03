/**
 * SQLite Database Initialization and Connection
 * Uses better-sqlite3 for synchronous, reliable operations
 */

import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import { config } from '../config';
import { logger } from '../utils/logger';
import fs from 'fs';
import path from 'path';

// Ensure database directory exists
const dbDir = path.dirname(config.dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

// Create database connection
const db = new Database(config.dbPath);

// Enable WAL mode for better concurrency
db.pragma('journal_mode = WAL');

/**
 * Initialize database tables
 */
export function initDatabase() {
  logger.info('Initializing database...');

  // Create users table
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      username    TEXT NOT NULL UNIQUE,
      password    TEXT NOT NULL,
      role        TEXT NOT NULL DEFAULT 'user',
      ssh_port    INTEGER,
      container_ip TEXT,
      status      TEXT DEFAULT 'active',
      disk_usage  TEXT,
      created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Create port_forwards table
  db.exec(`
    CREATE TABLE IF NOT EXISTS port_forwards (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id         INTEGER NOT NULL,
      host_port       INTEGER NOT NULL,
      container_port  INTEGER NOT NULL,
      protocol        TEXT DEFAULT 'tcp',
      lan_ip          TEXT,
      description     TEXT,
      status          TEXT DEFAULT 'active',
      created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    )
  `);

  // Create operation_logs table
  db.exec(`
    CREATE TABLE IF NOT EXISTS operation_logs (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     INTEGER,
      action      TEXT NOT NULL,
      target      TEXT,
      details     TEXT,
      status      TEXT DEFAULT 'success',
      created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    )
  `);

  // Create system_config table
  db.exec(`
    CREATE TABLE IF NOT EXISTS system_config (
      key         TEXT PRIMARY KEY,
      value       TEXT NOT NULL,
      updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Insert initial system config
  const insertConfig = db.prepare(`
    INSERT OR IGNORE INTO system_config (key, value) VALUES (?, ?)
  `);
  insertConfig.run('admin_username', config.adminUsername);
  insertConfig.run('ssh_port_base', String(config.sshPortBase));
  insertConfig.run('base_uid', String(config.baseUid));

  // Insert initial admin user if not exists
  const adminExists = db.prepare('SELECT id FROM users WHERE username = ?').get(config.adminUsername);
  if (!adminExists) {
    const hashedPassword = bcrypt.hashSync(config.adminPassword, 10);
    db.prepare(`
      INSERT INTO users (username, password, role, status)
      VALUES (?, ?, 'admin', 'active')
    `).run(config.adminUsername, hashedPassword);
    logger.info(`Created initial admin user: ${config.adminUsername}`);
  }

  logger.info('Database initialized successfully');
  return db;
}

/**
 * Log an operation to the database
 */
export function logOperation(
  userId: number | null,
  action: string,
  target: string | null,
  details: string | null,
  status: string = 'success'
): void {
  try {
    db.prepare(`
      INSERT INTO operation_logs (user_id, action, target, details, status)
      VALUES (?, ?, ?, ?, ?)
    `).run(userId, action, target, details, status);
  } catch (err) {
    logger.error('Failed to log operation:', err);
  }
}

export { db };
