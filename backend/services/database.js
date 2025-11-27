const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const path = require('path');
const { DATABASE_CONFIG, ADMIN_CONFIG, IMAGE_PROCESSING_CONFIG } = require('../config/constants');

// Database connection
const dbPath = DATABASE_CONFIG.DB_PATH;
console.log('📊 Database path:', dbPath);

const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('❌ Error opening database:', err.message);
  } else {
    console.log('✅ Connected to SQLite database');
  }
});

// Database initialization with all tables
function initializeDatabase() {
  const createUsersTable = `
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT,  -- KEEPING AS 'email' FOR COMPATIBILITY
      visit_count INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_visit DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `;
  
  const createFeedbackTable = `
    CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      rating INTEGER NOT NULL,
      feedback_text TEXT,
      pledge_text TEXT,
      photo_path TEXT,
      consent_given BOOLEAN DEFAULT 0,
      delete_after_7_days BOOLEAN DEFAULT 0,  -- NEW COLUMN: 0 = permanent, 1 = delete after 7 days
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      email_sent BOOLEAN DEFAULT 0,
      FOREIGN KEY (user_id) REFERENCES users (id)
    )
  `;
  
  const createAdminUsersTable = `
    CREATE TABLE IF NOT EXISTS admin_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      full_name TEXT,
      department TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      is_active BOOLEAN DEFAULT 1
    )
  `;

  const createAuditLogTable = `
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_user_id INTEGER,
      action TEXT NOT NULL,
      target_user_id INTEGER,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      ip_address TEXT,
      user_agent TEXT,
      FOREIGN KEY (admin_user_id) REFERENCES admin_users (id)
    )
  `;

  const createOverlaysTable = `
    CREATE TABLE IF NOT EXISTS overlays (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      display_name TEXT NOT NULL,
      theme_id TEXT UNIQUE NOT NULL,
      desktop_filename TEXT NOT NULL,
      mobile_filename TEXT NOT NULL,
      display_order INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `;

  db.serialize(() => {
    db.run(createUsersTable);
    db.run(createFeedbackTable);
    db.run(createAdminUsersTable);
    db.run(createAuditLogTable);
    db.run(createOverlaysTable);
    createDefaultAdminUsers();
    initializeDefaultOverlays();
  });
}

function createDefaultAdminUsers() {
  ADMIN_CONFIG.DEFAULT_USERS.forEach(user => {
    const passwordHash = bcrypt.hashSync(user.password, 12);
    
    db.run(
      `INSERT OR IGNORE INTO admin_users (username, password_hash, role, full_name, department) 
       VALUES (?, ?, ?, ?, ?)`,
      [user.username, passwordHash, user.role, user.full_name, user.department],
      function(err) {
        if (err) {
          console.error('❌ Error creating admin user:', user.username, err.message);
        } else if (this.changes > 0) {
          console.log(`✅ Created admin user: ${user.username}`);
        }
      }
    );
  });
}

function initializeDefaultOverlays() {
  IMAGE_PROCESSING_CONFIG.DEFAULT_OVERLAYS.forEach(overlay => {
    db.run(
      `INSERT OR IGNORE INTO overlays (display_name, theme_id, desktop_filename, mobile_filename, display_order) 
       VALUES (?, ?, ?, ?, ?)`,
      [overlay.display_name, overlay.theme_id, overlay.desktop_filename, overlay.mobile_filename, overlay.display_order],
      function(err) {
        if (err) {
          console.error('❌ Error creating overlay:', overlay.theme_id, err.message);
        } else if (this.changes > 0) {
          console.log(`✅ Created overlay: ${overlay.display_name}`);
        }
      }
    );
  });
}

// Database utility functions
function runQuery(query, params = []) {
  return new Promise((resolve, reject) => {
    db.run(query, params, function(err) {
      if (err) {
        reject(err);
      } else {
        resolve({ lastID: this.lastID, changes: this.changes });
      }
    });
  });
}

function getQuery(query, params = []) {
  return new Promise((resolve, reject) => {
    db.get(query, params, (err, row) => {
      if (err) {
        reject(err);
      } else {
        resolve(row);
      }
    });
  });
}

function allQuery(query, params = []) {
  return new Promise((resolve, reject) => {
    db.all(query, params, (err, rows) => {
      if (err) {
        reject(err);
      } else {
        resolve(rows);
      }
    });
  });
}

// Backup database function
function backupDatabase(backupPath = null) {
  const backupDir = path.join(DATABASE_CONFIG.BACKEND_DIR, 'backups');
  const fs = require('fs');
  
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }
  
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = backupPath || path.join(backupDir, `feedback_backup_${timestamp}.db`);
  
  return new Promise((resolve, reject) => {
    const backupDB = new sqlite3.Database(backupFile);
    
    db.backup(backupDB, {
      progress: ({ totalPages, remainingPages }) => {
        const percentage = ((totalPages - remainingPages) / totalPages * 100).toFixed(1);
        console.log(`📊 Backup progress: ${percentage}%`);
      }
    })
    .then(() => {
      console.log(`✅ Database backup created: ${backupFile}`);
      backupDB.close();
      resolve(backupFile);
    })
    .catch(reject);
  });
}

// Get database statistics
function getDatabaseStats() {
  return new Promise((resolve, reject) => {
    const stats = {};
    
    const queries = {
      users: 'SELECT COUNT(*) as count FROM users',
      feedback: 'SELECT COUNT(*) as count FROM feedback',
      feedbackWithPhotos: 'SELECT COUNT(*) as count FROM feedback WHERE photo_path IS NOT NULL AND photo_path != ""',
      deletionRequests: 'SELECT COUNT(*) as count FROM feedback WHERE delete_after_7_days = 1',
      adminUsers: 'SELECT COUNT(*) as count FROM admin_users WHERE is_active = 1',
      overlays: 'SELECT COUNT(*) as count FROM overlays',
      auditLogs: 'SELECT COUNT(*) as count FROM audit_logs'
    };
    
    let completed = 0;
    const total = Object.keys(queries).length;
    
    Object.keys(queries).forEach(key => {
      db.get(queries[key], [], (err, row) => {
        if (err) {
          console.error(`Error getting ${key} count:`, err);
          stats[key] = 0;
        } else {
          stats[key] = row.count;
        }
        
        completed++;
        if (completed === total) {
          // Get database file size
          try {
            const fs = require('fs');
            stats.fileSize = fs.existsSync(dbPath) ? 
              Math.round(fs.statSync(dbPath).size / 1024 / 1024 * 100) / 100 + ' MB' : 
              'Unknown';
          } catch (e) {
            stats.fileSize = 'Unknown';
          }
          
          resolve(stats);
        }
      });
    });
  });
}

// Close database connection
function closeDatabase() {
  return new Promise((resolve, reject) => {
    db.close((err) => {
      if (err) {
        reject(err);
      } else {
        console.log('✅ Database connection closed');
        resolve();
      }
    });
  });
}

module.exports = {
  db,
  initializeDatabase,
  runQuery,
  getQuery,
  allQuery,
  backupDatabase,
  getDatabaseStats,
  closeDatabase
};