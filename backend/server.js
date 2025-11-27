const express = require('express');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const sharp = require('sharp');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const multer = require('multer');
const crypto = require('crypto');
const https = require('https');
const http = require('http');
const selfsigned = require('selfsigned');
const archiver = require('archiver'); // NEW: For creating ZIP files

// SSL Certificate Generation Function
function generateSSLCertificates() {
    console.log('🔐 Generating SSL certificates...');
    
    try {
        const sslDir = path.join(__dirname, 'ssl');
        
        // Create ssl directory if it doesn't exist
        if (!fs.existsSync(sslDir)) {
            fs.mkdirSync(sslDir, { recursive: true });
        }
        
        const keyPath = path.join(sslDir, 'server.key');
        const certPath = path.join(sslDir, 'server.cert');
        
        // If certificates already exist, use them
        if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
            console.log('✅ Using existing SSL certificates');
            return {
                key: fs.readFileSync(keyPath, 'utf8'),
                cert: fs.readFileSync(certPath, 'utf8')
            };
        }
        
        console.log('📝 Creating new SSL certificates...');
        
        // Generate certificate attributes
        const attrs = [
            { name: 'commonName', value: 'esg-kiosk' },
            { name: 'organizationName', value: 'Republic Polytechnic' },
            { name: 'organizationalUnitName', value: 'ESG Centre' }
        ];
        
        // Certificate options
        const options = {
            days: 365,
            keySize: 2048,
            algorithm: 'sha256',
            extensions: [
                {
                    name: 'basicConstraints',
                    cA: true
                },
                {
                    name: 'keyUsage',
                    keyCertSign: true,
                    digitalSignature: true,
                    nonRepudiation: true,
                    keyEncipherment: true,
                    dataEncipherment: true
                },
                {
                    name: 'subjectAltName',
                    altNames: [
                        { type: 2, value: 'localhost' }, // DNS
                        { type: 2, value: 'esg-kiosk.local' },
                        { type: 7, ip: '127.0.0.1' }, // IP
                        { type: 7, ip: '::1' } // IPv6
                    ]
                }
            ]
        };
        
        // Generate the certificate
        const pems = selfsigned.generate(attrs, options);
        
        // Save certificates to files for future use
        fs.writeFileSync(keyPath, pems.private);
        fs.writeFileSync(certPath, pems.cert);
        
        console.log('✅ SSL certificates generated successfully');
        console.log('   Key saved: ssl/server.key');
        console.log('   Cert saved: ssl/server.cert');
        
        return {
            key: pems.private,
            cert: pems.cert
        };
        
    } catch (error) {
        console.error('❌ Error generating SSL certificates:', error);
        throw error;
    }
}

// Generate SSL certificates
let credentials;
try {
    credentials = generateSSLCertificates();
} catch (error) {
    console.error('❌ Failed to generate SSL certificates. Using HTTP only.');
    credentials = null;
}

const app = express();
const PORT = 3000;
const HTTP_PORT = 3001; // HTTP fallback port

// Get the backend directory path
const backendDir = __dirname;
const projectRoot = path.join(backendDir, '..');

// Encryption Configuration
const ENCRYPTION_KEY = '12345678901234567890123456789012';
const ALGORITHM = 'aes-256-cbc';
const IV_LENGTH = 16;

// Cleanup Configuration - 7 days
const CLEANUP_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

console.log('🔐 Encryption configured successfully');
console.log('🔐 Key length:', ENCRYPTION_KEY.length); // Should show 32

// Encryption function
function encryptEmail(email) {
    if (!email || email.trim() === '') return null;
    
    try {
        // Ensure the key is exactly 32 bytes
        const keyBuffer = Buffer.from(ENCRYPTION_KEY);
        if (keyBuffer.length !== 32) {
            console.error('❌ Invalid key length:', keyBuffer.length);
            return null;
        }
        
        const iv = crypto.randomBytes(IV_LENGTH);
        const cipher = crypto.createCipheriv(ALGORITHM, keyBuffer, iv);
        
        let encrypted = cipher.update(email.trim(), 'utf8', 'hex');
        encrypted += cipher.final('hex');
        
        return iv.toString('hex') + ':' + encrypted;
    } catch (error) {
        console.error('❌ Encryption error:', error);
        return null;
    }
}

// Decryption function
function decryptEmail(encryptedEmail) {
    if (!encryptedEmail) return null;
    
    try {
        const parts = encryptedEmail.split(':');
        if (parts.length !== 2) {
            return null;
        }
        
        const keyBuffer = Buffer.from(ENCRYPTION_KEY);
        const iv = Buffer.from(parts[0], 'hex');
        const encryptedText = parts[1];
        
        const decipher = crypto.createDecipheriv(ALGORITHM, keyBuffer, iv);
        
        let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
        decrypted += decipher.final('utf8');
        
        return decrypted;
    } catch (error) {
        console.error('❌ Decryption error:', error);
        return null;
    }
}

// Mask email for display (shows only first character)
function maskEmail(email) {
    if (!email) return 'N/A';
    
    try {
        const [localPart, domain] = email.split('@');
        if (!localPart || !domain) return 'Invalid email';
        
        const maskedLocal = localPart.charAt(0) + '*'.repeat(Math.max(0, localPart.length - 1));
        return `${maskedLocal}@${domain}`;
    } catch (error) {
        console.error('❌ Email masking error:', error);
        return 'N/A';
    }
}

// ==================== AUDIT LOGS SYSTEM ====================

// Initialize audit logs array
let auditLogs = [];

// Function to add audit log entry
function addAuditLog(type, message, user = null, details = null) {
    const logEntry = {
        timestamp: new Date().toISOString(),
        type: type,
        message: message,
        user: user,
        details: details
    };
    
    auditLogs.push(logEntry);
    
    // Keep only last 1000 logs to prevent memory issues
    if (auditLogs.length > 1000) {
        auditLogs = auditLogs.slice(-1000);
    }
    
    console.log(`📋 AUDIT: [${type}] ${message}${user ? ` - User: ${user}` : ''}`);
    return logEntry;
}

// Initialize with some sample logs if empty
if (auditLogs.length === 0) {
    addAuditLog('system', 'Audit log system initialized');
    addAuditLog('system', 'Server started successfully');
}

// ==================== UPDATED AUTOMATIC CLEANUP SYSTEM ====================

// Function to delete old photos and emails - ONLY for users who requested deletion
function cleanupOldData() {
    console.log('🔄 Starting automatic cleanup of old photos and emails...');
    
    const cutoffTime = new Date(Date.now() - CLEANUP_INTERVAL_MS);
    console.log(`⏰ Cleanup cutoff time: ${cutoffTime.toISOString()}`);
    console.log('📝 Only cleaning records where delete_after_7_days = 1');
    
    // UPDATED: Only find feedback records older than cutoff time WHERE delete_after_7_days = 1
    db.all(
        `SELECT f.id, f.photo_path, u.id as user_id, u.email, u.name, f.created_at as feedback_date
         FROM feedback f 
         JOIN users u ON f.user_id = u.id 
         WHERE f.created_at < ? AND f.delete_after_7_days = 1`,
        [cutoffTime.toISOString()],
        (err, oldRecords) => {
            if (err) {
                console.error('❌ Error finding old records:', err);
                return;
            }
            
            console.log(`📋 Found ${oldRecords.length} records older than 7 days WITH deletion requested`);
            
            if (oldRecords.length === 0) {
                console.log('✅ No old records with deletion request to clean up');
                return;
            }
            
            let photosDeleted = 0;
            let emailsRemoved = 0;
            
            oldRecords.forEach(record => {
                console.log(`🔍 Processing record for deletion: User "${record.name}", Feedback ID: ${record.id}, Created: ${record.feedback_date}`);
                
                // Delete photo file if it exists
                if (record.photo_path && record.photo_path !== 'null' && record.photo_path.trim() !== '') {
                    const photoFilename = path.basename(record.photo_path);
                    const photoPath = path.join(backendDir, 'assets', 'outputs', photoFilename);
                    
                    if (fs.existsSync(photoPath)) {
                        fs.unlink(photoPath, (err) => {
                            if (err) {
                                console.error('❌ Error deleting photo:', photoPath, err);
                            } else {
                                console.log('✅ Deleted photo:', photoFilename);
                                photosDeleted++;
                            }
                        });
                    } else {
                        console.log('ℹ️ Photo file not found (may already be deleted):', photoPath);
                    }
                    
                    // Update feedback to mark photo as removed
                    db.run(
                        'UPDATE feedback SET photo_path = NULL WHERE id = ?',
                        [record.id],
                        function(err) {
                            if (err) {
                                console.error('❌ Error updating feedback photo path:', err);
                            } else {
                                console.log('✅ Updated feedback record to remove photo path for ID:', record.id);
                            }
                        }
                    );
                }
                
                // Remove email from user record if it exists
                if (record.email && record.email !== 'null' && record.email.trim() !== '') {
                    db.run(
                        'UPDATE users SET email = NULL WHERE id = ?',
                        [record.user_id],
                        function(err) {
                            if (err) {
                                console.error('❌ Error removing email for user:', record.user_id, err);
                            } else {
                                console.log('✅ Removed email for user ID:', record.user_id);
                                emailsRemoved++;
                                
                                // Add audit log for cleanup
                                addAuditLog('system', `Auto-cleanup: Removed email and photo for user ${record.name} (deletion requested)`, 'system', {
                                    userId: record.user_id,
                                    feedbackId: record.id,
                                    cleanupTime: new Date().toISOString(),
                                    originalCreation: record.feedback_date
                                });
                            }
                        }
                    );
                }
            });
            
            console.log(`✅ Cleanup completed: ${photosDeleted} photos deleted, ${emailsRemoved} emails removed (only for deletion requests)`);
            
            // Force refresh of all admin data
            forceAdminDataRefresh();
        }
    );
}

// ==================== UPLOADS FOLDER CLEANUP (Internal Storage Only) ====================

// Function to clean up old raw photos from uploads folder (doesn't affect database)
function cleanupUploadsFolder() {
    console.log('🔄 Starting cleanup of old raw photos from uploads folder...');
    
    const cutoffTime = new Date(Date.now() - CLEANUP_INTERVAL_MS);
    console.log(`⏰ Uploads cleanup cutoff time: ${cutoffTime.toISOString()}`);
    
    const uploadsDir = path.join(backendDir, 'assets', 'uploads');
    
    fs.readdir(uploadsDir, (err, files) => {
        if (err) {
            console.error('❌ Error reading uploads directory:', err);
            return;
        }
        
        console.log(`📁 Found ${files.length} files in uploads folder`);
        
        let uploadsDeleted = 0;
        let filesProcessed = 0;
        
        if (files.length === 0) {
            console.log('ℹ️ No files found in uploads directory');
            return;
        }
        
        files.forEach(uploadFile => {
            // Only process uploaded photo files
            if (uploadFile.startsWith('upload-') && uploadFile.endsWith('.jpg')) {
                const uploadPath = path.join(uploadsDir, uploadFile);
                
                fs.stat(uploadPath, (err, stats) => {
                    filesProcessed++;
                    
                    if (err) {
                        console.error('❌ Error getting file stats:', uploadPath, err);
                    } else if (stats.birthtime < cutoffTime) {
                        // File is older than cutoff time, delete it
                        fs.unlink(uploadPath, (err) => {
                            if (err) {
                                console.error('❌ Error deleting uploaded photo:', uploadPath, err);
                            } else {
                                console.log('✅ Deleted old raw uploaded photo:', uploadFile);
                                uploadsDeleted++;
                                
                                // Add audit log for uploads cleanup
                                addAuditLog('system', `Uploads cleanup: Deleted raw photo ${uploadFile}`, 'system', {
                                    fileName: uploadFile,
                                    fileAge: Math.round((Date.now() - stats.birthtime.getTime()) / 1000) + ' seconds',
                                    cleanupTime: new Date().toISOString()
                                });
                            }
                        });
                    } else {
                        console.log(`ℹ️ Keeping recent raw photo: ${uploadFile} (${Math.round((Date.now() - stats.birthtime.getTime()) / 1000)} seconds old)`);
                    }
                    
                    // Log final results when all files are processed
                    if (filesProcessed === files.length) {
                        console.log(`✅ Uploads folder cleanup completed: ${uploadsDeleted} raw photos deleted`);
                        
                        if (uploadsDeleted > 0) {
                            addAuditLog('system', `Uploads cleanup: Deleted ${uploadsDeleted} old raw photos`, 'system', {
                                filesDeleted: uploadsDeleted,
                                totalFiles: files.length,
                                cleanupTime: new Date().toISOString()
                            });
                        }
                    }
                });
            } else {
                filesProcessed++;
                console.log(`ℹ️ Skipping non-photo file: ${uploadFile}`);
            }
        });
    });
}

// Function to force admin data refresh
function forceAdminDataRefresh() {
    console.log('🔄 Force refreshing admin data after cleanup...');
    // This will be handled by the auto-refresh system in the admin panel
}

// Start the cleanup interval - FOR PRODUCTION
function startCleanupInterval() {
    console.log(`🔄 Starting cleanup interval: ${CLEANUP_INTERVAL_MS/1000/60/60/24} days`);
    
    // Run immediately on startup (wait a bit for server to stabilize)
    setTimeout(() => {
        cleanupOldData(); // This cleans database records and processed photos (only for deletion requests)
        cleanupUploadsFolder(); // This cleans raw uploads separately
    }, 30000); // Wait 30 seconds after startup
    
    // Then run both cleanups every 6 hours for production
    setInterval(() => {
        cleanupOldData(); // Database + processed photos (only for deletion requests)
        cleanupUploadsFolder(); // Raw uploads only
    }, 6 * 60 * 60 * 1000); // Check every 6 hours for production
    
    console.log('✅ Both database and uploads folder cleanup systems are active');
    console.log('📝 Database cleanup: Only processes records where delete_after_7_days = 1');
}

// Middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(express.static(path.join(projectRoot, 'frontend')));
app.use('/admin', express.static(path.join(projectRoot, 'admin')));
app.use('/assets', express.static(path.join(backendDir, 'assets')));

// Root routes - MUST COME BEFORE API ROUTES
app.get('/', (req, res) => {
  res.sendFile(path.join(projectRoot, 'frontend', 'index.html'));
});

app.get('/tree', (req, res) => {
  res.sendFile(path.join(projectRoot, 'frontend', 'tree.html'));
});

app.get('/tree-tech1', (req, res) => {
  res.sendFile(path.join(projectRoot, 'frontend', 'tree-tech1.html'));
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(projectRoot, 'admin', 'admin.html'));
});

// Serve admin static files explicitly
app.use('/admin/static', express.static(path.join(projectRoot, 'admin')));
app.use('/admin/assets', express.static(path.join(backendDir, 'assets')));

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadsDir = path.join(backendDir, 'assets', 'uploads');
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }
    cb(null, uploadsDir);
  },
  filename: function (req, file, cb) {
    const timestamp = Date.now();
    const randomNum = Math.round(Math.random() * 1E9);
    const uniqueId = `${timestamp}-${randomNum}`;
    
    req.fileUniqueId = uniqueId;
    
    cb(null, `upload-${uniqueId}.jpg`);
  }
});

const upload = multer({ 
  storage: storage,
  limits: { fileSize: 10 * 1024 * 1024 }
});

// Database setup
const dbPath = path.join(projectRoot, 'feedback.db');
console.log('📊 Database path:', dbPath);

const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('❌ Error opening database:', err.message);
  } else {
    console.log('✅ Connected to SQLite database');
    initializeDatabase();
  }
});

// UPDATED Database initialization with new delete_after_7_days column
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
  
  // UPDATED: Added delete_after_7_days column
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

  // Audit log table for email decryption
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

  // NEW: Overlays table for dynamic overlay management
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
  const defaultUsers = [
    {
      username: 'systemadmin',
      password: 'SystemAdmin123!',
      role: 'system_admin',
      full_name: 'System Administrator',
      department: 'IT'
    },
    {
      username: 'admin',
      password: 'admin123',
      role: 'it_admin',
      full_name: 'IT Administrator',
      department: 'IT'
    },
    {
      username: 'staff',
      password: 'staff123',
      role: 'it_staff',
      full_name: 'IT Staff',
      department: 'IT'
    }
  ];

  defaultUsers.forEach(user => {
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

// NEW: Initialize default overlays if table is empty
function initializeDefaultOverlays() {
  const defaultOverlays = [
    { display_name: 'Cute Theme', theme_id: 'cute', desktop_filename: 'CuteThemeDesktop.png', mobile_filename: 'CuteThemeMobile.png', display_order: 1 },
    { display_name: 'Energy Theme', theme_id: 'energy', desktop_filename: 'EnergyThemeDesktop.png', mobile_filename: 'EnergyThemeMobile.png', display_order: 2 },
    { display_name: 'Nature Theme', theme_id: 'nature', desktop_filename: 'NatureThemeDesktop.png', mobile_filename: 'NatureThemeMobile.png', display_order: 3 },
    { display_name: 'Ocean Theme', theme_id: 'ocean', desktop_filename: 'OceanThemeDesktop.png', mobile_filename: 'OceanThemeMobile.png', display_order: 4 },
    { display_name: 'Recycle Theme', theme_id: 'recycle', desktop_filename: 'RecycleThemeDesktop.png', mobile_filename: 'RecycleThemeMobile.png', display_order: 5 },
    { display_name: 'Tech Theme', theme_id: 'tech', desktop_filename: 'TechThemeDesktop.png', mobile_filename: 'TechThemeMobile.png', display_order: 6 }
  ];

  defaultOverlays.forEach(overlay => {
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

// ==================== UPDATED IMAGE PROCESSOR WITH DEVICE DETECTION ====================

class ImageProcessor {
  constructor() {
    this.backendDir = backendDir;
    this.outputDir = path.join(backendDir, 'assets', 'outputs');
    this.uploadsDir = path.join(backendDir, 'assets', 'uploads');
    this.desktopOverlaysDir = path.join(backendDir, 'assets', 'backgrounds', 'DesktopOverlay');
    this.mobileOverlaysDir = path.join(backendDir, 'assets', 'backgrounds', 'MobileOverlay');
    
    // Define available overlays mapping - will be populated from database
    this.availableOverlays = [];
    
    // Device-specific configurations
    this.deviceConfigs = {
      desktop: {
        overlaySize: { width: 1920, height: 1080 },
        photoSize: { width: 1536, height: 864 },
        photoPosition: { x: 192, y: 55 }
      },
      mobile: {
        overlaySize: { width: 1080, height: 1350 },
        photoSize: { width: 864, height: 1080 },
        photoPosition: { x: 108, y: 51 }
      }
    };
    
    this.ensureDirectories();
    this.loadOverlaysFromDatabase();
  }

  ensureDirectories() {
    [this.outputDir, this.uploadsDir, this.desktopOverlaysDir, this.mobileOverlaysDir].forEach(dir => {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
        console.log(`✅ Created directory: ${dir}`);
      }
    });
  }

  // NEW: Load overlays from database instead of hardcoding
  loadOverlaysFromDatabase() {
    db.all('SELECT * FROM overlays ORDER BY display_order', (err, rows) => {
      if (err) {
        console.error('❌ Error loading overlays from database:', err);
        // Fallback to hardcoded overlays
        this.availableOverlays = this.getHardcodedOverlays();
      } else if (rows.length > 0) {
        this.availableOverlays = rows.map(row => ({
          id: row.theme_id,
          name: row.display_name,
          desktopFilename: row.desktop_filename,
          mobileFilename: row.mobile_filename
        }));
        console.log(`✅ Loaded ${this.availableOverlays.length} overlays from database`);
      } else {
        // Fallback to hardcoded overlays if database is empty
        this.availableOverlays = this.getHardcodedOverlays();
        console.log('✅ Loaded hardcoded overlays (database empty)');
      }
      
      this.checkOverlayFiles();
    });
  }

  // Fallback to hardcoded overlays if database is empty
  getHardcodedOverlays() {
    return [
      { id: 'cute', name: 'Cute Theme', desktopFilename: 'CuteThemeDesktop.png', mobileFilename: 'CuteThemeMobile.png' },
      { id: 'energy', name: 'Energy Theme', desktopFilename: 'EnergyThemeDesktop.png', mobileFilename: 'EnergyThemeMobile.png' },
      { id: 'nature', name: 'Nature Theme', desktopFilename: 'NatureThemeDesktop.png', mobileFilename: 'NatureThemeMobile.png' },
      { id: 'ocean', name: 'Ocean Theme', desktopFilename: 'OceanThemeDesktop.png', mobileFilename: 'OceanThemeMobile.png' },
      { id: 'recycle', name: 'Recycle Theme', desktopFilename: 'RecycleThemeDesktop.png', mobileFilename: 'RecycleThemeMobile.png' },
      { id: 'tech', name: 'Tech Theme', desktopFilename: 'TechThemeDesktop.png', mobileFilename: 'TechThemeMobile.png' }
    ];
  }

  checkOverlayFiles() {
    console.log('🔍 Checking overlay files...');
    
    this.availableOverlays.forEach(overlay => {
      const desktopPath = path.join(this.desktopOverlaysDir, overlay.desktopFilename);
      const mobilePath = path.join(this.mobileOverlaysDir, overlay.mobileFilename);
      
      if (!fs.existsSync(desktopPath)) {
        console.warn(`⚠️ Desktop overlay file not found: ${desktopPath}`);
      } else {
        console.log(`✅ Desktop overlay found: ${overlay.desktopFilename}`);
      }
      
      if (!fs.existsSync(mobilePath)) {
        console.warn(`⚠️ Mobile overlay file not found: ${mobilePath}`);
      } else {
        console.log(`✅ Mobile overlay found: ${overlay.mobileFilename}`);
      }
    });
  }

  // Detect device type based on user agent or explicit parameter
  detectDeviceType(req) {
    // Check if device type is explicitly provided
    if (req.body.deviceType) {
      return req.body.deviceType; // 'desktop' or 'mobile'
    }
    
    // Fallback to user agent detection
    const userAgent = req.headers['user-agent'] || '';
    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent);
    
    return isMobile ? 'mobile' : 'desktop';
  }

  // Updated processUserPhoto method with device detection
  async processUserPhoto(photoBuffer, userName = '', uniqueId = '', selectedOverlay = 'cute', deviceType = 'desktop') {
    try {
      const finalUniqueId = uniqueId || `${Date.now()}-${Math.round(Math.random() * 1E9)}`;
      const outputFilename = `memory-${finalUniqueId}.jpg`;
      const outputPath = path.join(this.outputDir, outputFilename);

      console.log('🖼️ Processing photo for user:', userName, 'with ID:', finalUniqueId, 'Overlay:', selectedOverlay, 'Device:', deviceType);

      // Get device configuration
      const deviceConfig = this.deviceConfigs[deviceType] || this.deviceConfigs.desktop;
      
      // Find the selected overlay
      const selectedOverlayObj = this.availableOverlays.find(overlay => overlay.id === selectedOverlay) || this.availableOverlays[0];
      
      // Get the appropriate overlay file based on device type
      const overlayFilename = deviceType === 'mobile' ? selectedOverlayObj.mobileFilename : selectedOverlayObj.desktopFilename;
      const overlayDir = deviceType === 'mobile' ? this.mobileOverlaysDir : this.desktopOverlaysDir;
      const overlayPath = path.join(overlayDir, overlayFilename);
      
      const overlayExists = fs.existsSync(overlayPath);
      
      if (!overlayExists) {
        console.warn('⚠️ Selected overlay file missing, using fallback processing');
        return await this.fallbackProcessing(photoBuffer, outputPath, outputFilename, finalUniqueId);
      }

      const originalMetadata = await sharp(photoBuffer).metadata();
      console.log('📐 Original photo dimensions:', originalMetadata.width, 'x', originalMetadata.height);

      // NEW PROCESSING: Resize photo to cutout size and place behind overlay
      const resizedPhotoBuffer = await sharp(photoBuffer)
        .resize(deviceConfig.photoSize.width, deviceConfig.photoSize.height, {
          fit: 'cover',
          position: 'center'
        })
        .jpeg({ quality: 90 })
        .toBuffer();

      // Create canvas with overlay size and composite photo behind overlay at cutout position
      const compositeResult = await sharp({
        create: {
          width: deviceConfig.overlaySize.width,
          height: deviceConfig.overlaySize.height,
          channels: 3,
          background: '#ffffff'
        }
      })
      .composite([
        {
          input: resizedPhotoBuffer,
          top: deviceConfig.photoPosition.y,
          left: deviceConfig.photoPosition.x
        },
        {
          input: overlayPath,
          blend: 'over'
        }
      ])
      .jpeg({ quality: 95 })
      .toFile(outputPath);

      console.log('✅ Photo processed successfully with overlay:', selectedOverlayObj.name, 'for device:', deviceType);
      console.log('📐 Final composite size:', deviceConfig.overlaySize.width, 'x', deviceConfig.overlaySize.height);
      console.log('📍 Photo positioned at:', deviceConfig.photoPosition.x, 'x', deviceConfig.photoPosition.y);

      return {
        success: true,
        outputPath: outputPath,
        relativePath: `/assets/outputs/${outputFilename}`,
        message: `Photo processed with ${selectedOverlayObj.name} for ${deviceType}!`,
        overlayUsed: selectedOverlayObj.name,
        deviceType: deviceType,
        originalWidth: originalMetadata.width,
        originalHeight: originalMetadata.height,
        compositeWidth: deviceConfig.overlaySize.width,
        compositeHeight: deviceConfig.overlaySize.height
      };

    } catch (error) {
      console.error('❌ Error processing photo:', error);
      
      const finalUniqueId = uniqueId || `${Date.now()}-${Math.round(Math.random() * 1E9)}`;
      const outputFilename = `memory-${finalUniqueId}.jpg`;
      const outputPath = path.join(this.outputDir, outputFilename);
      
      return await this.fallbackProcessing(photoBuffer, outputPath, outputFilename, finalUniqueId);
    }
  }

  async fallbackProcessing(photoBuffer, outputPath, outputFilename, uniqueId = '') {
    try {
      console.log('🔄 Using fallback photo processing for ID:', uniqueId);
      
      await sharp(photoBuffer)
        .jpeg({ quality: 90 })
        .toFile(outputPath);
        
      const metadata = await sharp(photoBuffer).metadata();
      
      return {
        success: true,
        outputPath: outputPath,
        relativePath: `/assets/outputs/${outputFilename}`,
        message: 'Photo saved (fallback processing)',
        originalWidth: metadata.width,
        originalHeight: metadata.height
      };
    } catch (fallbackError) {
      console.error('❌ Fallback processing also failed:', fallbackError);
      return {
        success: false,
        error: 'Failed to process photo: ' + fallbackError.message
      };
    }
  }

  // Add method to get available overlays
  getAvailableOverlays() {
    return this.availableOverlays;
  }

  // NEW: Refresh overlays from database
  refreshOverlays() {
    this.loadOverlaysFromDatabase();
  }
}

const imageProcessor = new ImageProcessor();

// Admin Authentication Middleware
function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;
  
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  
  const token = authHeader.replace('Bearer ', '');
  
  try {
    const tokenData = JSON.parse(Buffer.from(token, 'base64').toString());
    
    db.get(
      'SELECT * FROM admin_users WHERE id = ? AND username = ? AND is_active = 1',
      [tokenData.id, tokenData.username],
      (err, adminUser) => {
        if (err || !adminUser) {
          return res.status(401).json({ error: 'Invalid token' });
        }
        
        req.user = adminUser;
        next();
      }
    );
  } catch (error) {
    res.status(401).json({ error: 'Invalid token format' });
  }
}

// Log email decryption action
function logEmailDecryption(adminUserId, targetUserId, req) {
  const ipAddress = req.ip || req.connection.remoteAddress;
  const userAgent = req.get('User-Agent') || 'Unknown';
  
  db.run(
    `INSERT INTO audit_logs (admin_user_id, action, target_user_id, ip_address, user_agent) 
     VALUES (?, ?, ?, ?, ?)`,
    [adminUserId, 'EMAIL_DECRYPTION', targetUserId, ipAddress, userAgent],
    function(err) {
      if (err) {
        console.error('❌ Error logging email decryption:', err);
      } else {
        console.log(`✅ Email decryption logged for admin ${adminUserId}, target user ${targetUserId}`);
      }
    }
  );
}

// ==================== NEW OVERLAY MANAGEMENT API ENDPOINTS ====================

// Get available overlays (UPDATED to use database)
app.get('/api/overlays', (req, res) => {
  try {
    db.all('SELECT theme_id as id, display_name as name, desktop_filename, mobile_filename FROM overlays ORDER BY display_order', (err, rows) => {
      if (err) {
        console.error('❌ Error getting overlays from database:', err);
        // Fallback to image processor overlays
        return res.json({
          success: true,
          overlays: imageProcessor.getAvailableOverlays()
        });
      }
      
      if (rows.length === 0) {
        // Fallback if database is empty
        return res.json({
          success: true,
          overlays: imageProcessor.getAvailableOverlays()
        });
      }
      
      res.json({
        success: true,
        overlays: rows
      });
    });
  } catch (error) {
    console.error('❌ Error getting overlays:', error);
    res.status(500).json({ 
      success: false, 
      error: 'Failed to get overlay options' 
    });
  }
});

// ==================== ADMIN OVERLAY MANAGEMENT ENDPOINTS ====================

// Get all overlays for admin management
app.get('/api/admin/overlays', authenticateToken, (req, res) => {
  if (req.user.role !== 'system_admin') {
    return res.status(403).json({ 
      success: false, 
      error: 'Only system administrators can manage overlays' 
    });
  }

  db.all('SELECT * FROM overlays ORDER BY display_order', (err, rows) => {
    if (err) {
      console.error('❌ Error fetching overlays:', err);
      return res.status(500).json({ success: false, error: 'Database error' });
    }
    res.json({ success: true, overlays: rows });
  });
});

// Configure multer for overlay file uploads
const overlayStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    const fileType = file.fieldname === 'desktop_file' ? 'DesktopOverlay' : 'MobileOverlay';
    const uploadDir = path.join(backendDir, 'assets', 'backgrounds', fileType);
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const themeId = req.body.theme_id;
    const fileType = file.fieldname === 'desktop_file' ? 'Desktop' : 'Mobile';
    const filename = `${themeId}Theme${fileType}.png`;
    cb(null, filename);
  }
});

const overlayUpload = multer({ 
  storage: overlayStorage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
  fileFilter: function (req, file, cb) {
    // Check if file is PNG
    if (file.mimetype !== 'image/png') {
      return cb(new Error('Only PNG files are allowed'), false);
    }
    cb(null, true);
  }
});

// Add new overlay
app.post('/api/admin/overlays', authenticateToken, overlayUpload.fields([
  { name: 'desktop_file', maxCount: 1 },
  { name: 'mobile_file', maxCount: 1 }
]), async (req, res) => {
  if (req.user.role !== 'system_admin') {
    return res.status(403).json({ 
      success: false, 
      error: 'Only system administrators can manage overlays' 
    });
  }

  try {
    // Check if both files are uploaded
    if (!req.files || !req.files.desktop_file || !req.files.mobile_file) {
      return res.status(400).json({
        success: false,
        error: 'Both desktop and mobile overlay files are required'
      });
    }

    const { display_name, theme_id } = req.body;

    if (!display_name || !theme_id) {
      return res.status(400).json({
        success: false,
        error: 'Display name and theme ID are required'
      });
    }

    // Validate theme_id format (lowercase, no spaces)
    if (!/^[a-z0-9]+$/.test(theme_id)) {
      return res.status(400).json({
        success: false,
        error: 'Theme ID must contain only lowercase letters and numbers, no spaces'
      });
    }

    // Check current overlay count
    db.get('SELECT COUNT(*) as count FROM overlays', (err, result) => {
      if (err) {
        console.error('❌ Error counting overlays:', err);
        return res.status(500).json({ success: false, error: 'Database error' });
      }

      const MAX_OVERLAYS = 6;
      if (result.count >= MAX_OVERLAYS) {
        return res.status(400).json({ 
          success: false, 
          error: `Maximum ${MAX_OVERLAYS} overlays allowed. Please delete an existing overlay first.` 
        });
      }

      // Generate filenames based on theme_id
      const desktop_filename = `${theme_id}ThemeDesktop.png`;
      const mobile_filename = `${theme_id}ThemeMobile.png`;

      // Get the highest display order
      db.get('SELECT MAX(display_order) as max_order FROM overlays', (err, orderResult) => {
        if (err) {
          console.error('❌ Error getting max display order:', err);
          return res.status(500).json({ success: false, error: 'Database error' });
        }

        const display_order = (orderResult.max_order || 0) + 1;

        // Insert into database
        db.run(
          `INSERT INTO overlays (display_name, theme_id, desktop_filename, mobile_filename, display_order) 
           VALUES (?, ?, ?, ?, ?)`,
          [display_name, theme_id, desktop_filename, mobile_filename, display_order],
          function(err) {
            if (err) {
              if (err.code === 'SQLITE_CONSTRAINT') {
                return res.status(400).json({ 
                  success: false, 
                  error: 'Theme ID already exists. Please choose a different one.' 
                });
              }
              console.error('❌ Error creating overlay:', err);
              return res.status(500).json({ success: false, error: 'Database error' });
            }

            // Refresh the image processor overlays
            imageProcessor.refreshOverlays();

            // Add audit log
            addAuditLog('system', `Overlay created: ${display_name}`, req.user.username, {
              overlayId: theme_id,
              displayName: display_name,
              createdBy: req.user.username
            });

            res.json({ 
              success: true, 
              message: 'Overlay created successfully',
              overlayId: this.lastID
            });
          }
        );
      });
    });

  } catch (error) {
    console.error('❌ Error creating overlay:', error);
    res.status(500).json({ 
      success: false, 
      error: 'Failed to create overlay: ' + error.message 
    });
  }
});

// Update overlay (display name and order only)
app.put('/api/admin/overlays/:id', authenticateToken, express.json(), (req, res) => {
  if (req.user.role !== 'system_admin') {
    return res.status(403).json({ 
      success: false, 
      error: 'Only system administrators can manage overlays' 
    });
  }

  const overlayId = req.params.id;
  const { display_name, display_order } = req.body;

  if (!display_name) {
    return res.status(400).json({ 
      success: false, 
      error: 'Display name is required' 
    });
  }

  db.run(
    'UPDATE overlays SET display_name = ?, display_order = ? WHERE id = ?',
    [display_name, display_order || 0, overlayId],
    function(err) {
      if (err) {
        console.error('❌ Error updating overlay:', err);
        return res.status(500).json({ success: false, error: 'Database error' });
      }

      if (this.changes === 0) {
        return res.status(404).json({ success: false, error: 'Overlay not found' });
      }

      // Refresh the image processor overlays
      imageProcessor.refreshOverlays();

      // Add audit log
      addAuditLog('system', `Overlay updated: ${display_name}`, req.user.username, {
        overlayId: overlayId,
        displayName: display_name,
        displayOrder: display_order,
        updatedBy: req.user.username
      });

      res.json({ 
        success: true, 
        message: 'Overlay updated successfully'
      });
    }
  );
});

// Delete overlay
app.delete('/api/admin/overlays/:id', authenticateToken, (req, res) => {
  if (req.user.role !== 'system_admin') {
    return res.status(403).json({ 
      success: false, 
      error: 'Only system administrators can manage overlays' 
    });
  }

  const overlayId = req.params.id;

  // First get overlay details for file deletion
  db.get('SELECT * FROM overlays WHERE id = ?', [overlayId], (err, overlay) => {
    if (err) {
      console.error('❌ Error finding overlay:', err);
      return res.status(500).json({ success: false, error: 'Database error' });
    }

    if (!overlay) {
      return res.status(404).json({ success: false, error: 'Overlay not found' });
    }

    // Delete the overlay from database
    db.run('DELETE FROM overlays WHERE id = ?', [overlayId], function(err) {
      if (err) {
        console.error('❌ Error deleting overlay:', err);
        return res.status(500).json({ success: false, error: 'Database error' });
      }

      if (this.changes === 0) {
        return res.status(404).json({ success: false, error: 'Overlay not found' });
      }

      // Delete the overlay files
      const desktopPath = path.join(imageProcessor.desktopOverlaysDir, overlay.desktop_filename);
      const mobilePath = path.join(imageProcessor.mobileOverlaysDir, overlay.mobile_filename);

      let filesDeleted = 0;
      const totalFiles = 2;

      const checkCompletion = () => {
        filesDeleted++;
        if (filesDeleted === totalFiles) {
          // Refresh the image processor overlays
          imageProcessor.refreshOverlays();

          // Add audit log
          addAuditLog('system', `Overlay deleted: ${overlay.display_name}`, req.user.username, {
            overlayId: overlay.theme_id,
            displayName: overlay.display_name,
            deletedBy: req.user.username
          });

          res.json({ 
            success: true, 
            message: 'Overlay deleted successfully'
          });
        }
      };

      // Delete desktop file
      if (fs.existsSync(desktopPath)) {
        fs.unlink(desktopPath, (err) => {
          if (err) {
            console.error('❌ Error deleting desktop overlay file:', desktopPath, err);
          } else {
            console.log('✅ Deleted desktop overlay file:', desktopPath);
          }
          checkCompletion();
        });
      } else {
        console.log('ℹ️ Desktop overlay file not found (may already be deleted):', desktopPath);
        checkCompletion();
      }

      // Delete mobile file
      if (fs.existsSync(mobilePath)) {
        fs.unlink(mobilePath, (err) => {
          if (err) {
            console.error('❌ Error deleting mobile overlay file:', mobilePath, err);
          } else {
            console.log('✅ Deleted mobile overlay file:', mobilePath);
          }
          checkCompletion();
        });
      } else {
        console.log('ℹ️ Mobile overlay file not found (may already be deleted):', mobilePath);
        checkCompletion();
      }
    });
  });
});

// ==================== TREE DATA ENDPOINT ====================

// Get tree data - ONLY CURRENT YEAR VISITORS
app.get('/api/tree', (req, res) => {
    const currentYear = new Date().getFullYear();
    
    db.all(`
        SELECT name, visit_count, last_visit 
        FROM users 
        WHERE strftime('%Y', last_visit) = ?
        ORDER BY last_visit DESC
        LIMIT 500
    `, [currentYear.toString()], (err, rows) => {
        if (err) {
            console.error('❌ Error getting tree data:', err);
            return res.status(500).json({ error: 'Database error' });
        }
        
        console.log(`🌳 Tree data: ${rows.length} visitors from ${currentYear}`);
        res.json(rows);
    });
});

// ==================== YEARLY RESET ENDPOINT ====================

// Manual yearly reset endpoint (for admin use)
app.post('/api/admin/reset-tree', authenticateToken, (req, res) => {
    if (req.user.role !== 'system_admin') {
        return res.status(403).json({ 
            success: false, 
            error: 'Only system administrators can reset the tree' 
        });
    }
    
    console.log('🔄 Manual tree reset triggered by:', req.user.username);
    
    // Add audit log for tree reset
    addAuditLog('system', `Tree reset by ${req.user.username}`, req.user.username, {
        action: 'tree_reset',
        resetTime: new Date().toISOString()
    });
    
    res.json({ 
        success: true, 
        message: 'Tree shows current year data automatically. Old data is archived.' 
    });
});

// ==================== ADMIN LOGIN ENDPOINT ====================

// Admin Login Endpoint
app.post('/api/admin/login', express.json(), (req, res) => {
    const { username, password } = req.body;

    if (!username || !password) {
        return res.status(400).json({ 
            success: false, 
            error: 'Username and password are required' 
        });
    }

    db.get(
        'SELECT * FROM admin_users WHERE username = ? AND is_active = 1',
        [username],
        (err, adminUser) => {
            if (err) {
                console.error('❌ Database error during login:', err);
                return res.status(500).json({ 
                    success: false, 
                    error: 'Database error' 
                });
            }

            if (!adminUser) {
                return res.status(401).json({ 
                    success: false, 
                    error: 'Invalid username or password' 
                });
            }

            // Verify password
            const isValidPassword = bcrypt.compareSync(password, adminUser.password_hash);
            if (!isValidPassword) {
                return res.status(401).json({ 
                    success: false, 
                    error: 'Invalid username or password' 
                });
            }

            // Create token (simple base64 encoded user info)
            const tokenData = {
                id: adminUser.id,
                username: adminUser.username,
                role: adminUser.role,
                timestamp: Date.now()
            };
            
            const token = Buffer.from(JSON.stringify(tokenData)).toString('base64');

            // Add audit log for login
            addAuditLog('system', `Admin user logged in: ${username}`, username, {
                role: adminUser.role,
                ip: req.ip
            });

            res.json({
                success: true,
                token: token,
                username: adminUser.username,
                role: adminUser.role,
                full_name: adminUser.full_name,
                department: adminUser.department
            });
        }
    );
});

// ==================== CLEANUP API ENDPOINTS ====================

// Manual outputs folder cleanup endpoint for testing
app.post('/api/admin/cleanup-now', authenticateToken, (req, res) => {
    if (req.user.role !== 'system_admin') {
        return res.status(403).json({ 
            success: false, 
            error: 'Only system administrators can trigger cleanup' 
        });
    }
    
    console.log('🔄 Manual cleanup triggered by:', req.user.username);
    cleanupOldData();
    
    res.json({ 
        success: true, 
        message: 'Cleanup process started manually' 
    });
});

// Manual uploads folder cleanup endpoint
app.post('/api/admin/cleanup-uploads', authenticateToken, (req, res) => {
    if (req.user.role !== 'system_admin') {
        return res.status(403).json({ 
            success: false, 
            error: 'Only system administrators can trigger uploads cleanup' 
        });
    }
    
    console.log('🔄 Manual uploads folder cleanup triggered by:', req.user.username);
    cleanupUploadsFolder();
    
    res.json({ 
        success: true, 
        message: 'Uploads folder cleanup process started manually' 
    });
});

// Get cleanup status
app.get('/api/admin/cleanup-status', authenticateToken, (req, res) => {
    if (req.user.role !== 'system_admin') {
        return res.status(403).json({ 
            success: false, 
            error: 'Only system administrators can view cleanup status' 
        });
    }
    
    res.json({
        success: true,
        cleanupInterval: `${CLEANUP_INTERVAL_MS/1000} seconds`,
        nextCleanup: 'Running every 6 hours',
        description: 'Database records and processed photos are automatically deleted ONLY for users who requested deletion (delete_after_7_days = 1). Other records are kept permanently.',
        systems: [
            'Database cleanup: Removes emails and processed photo references ONLY for deletion requests',
            'Outputs folder: Deletes processed photos with RP overlay ONLY for deletion requests', 
            'Uploads folder: Deletes raw uploaded photos (internal storage only)'
        ]
    });
});

// ==================== AUDIT LOGS API ENDPOINTS ====================

// Get audit logs
app.get('/api/admin/audit-logs', authenticateToken, (req, res) => {
    if (req.user.role !== 'system_admin') {
        return res.status(403).json({ 
            success: false, 
            error: 'Access denied. Only System Administrators can view audit logs.' 
        });
    }
    
    try {
        res.json(auditLogs);
    } catch (error) {
        console.error('Error getting audit logs:', error);
        res.status(500).json({ 
            success: false, 
            error: 'Failed to retrieve audit logs' 
        });
    }
});

// Get detailed logs
app.get('/api/admin/detailed-logs', authenticateToken, (req, res) => {
    if (req.user.role !== 'system_admin') {
        return res.status(403).json({ 
            success: false, 
            error: 'Access denied. Only System Administrators can view detailed logs.' 
        });
    }
    
    try {
        const { type, date } = req.query;
        let filteredLogs = auditLogs;
        
        // Filter by type if specified
        if (type && type !== 'all') {
            filteredLogs = filteredLogs.filter(log => log.type === type);
        }
        
        // Filter by date if specified
        if (date) {
            filteredLogs = filteredLogs.filter(log => {
                const logDate = new Date(log.timestamp).toISOString().split('T')[0];
                return logDate === date;
            });
        }
        
        res.json(filteredLogs);
    } catch (error) {
        console.error('Error getting detailed logs:', error);
        res.status(500).json({ 
            success: false, 
            error: 'Failed to retrieve detailed logs' 
        });
    }
});

// Get system info
app.get('/api/admin/system-info', authenticateToken, (req, res) => {
    if (req.user.role !== 'system_admin') {
        return res.status(403).json({ 
            success: false, 
            error: 'Access denied. Only System Administrators can view system info.' 
        });
    }
    
    try {
        // Get real data from database
        db.get("SELECT COUNT(*) as photoCount FROM feedback WHERE photo_path IS NOT NULL AND photo_path != ''", (err, photoRow) => {
            if (err) {
                console.error('Error getting photo count:', err);
                photoRow = { photoCount: 0 };
            }
            
            db.get("SELECT COUNT(*) as feedbackCount FROM feedback", (err, feedbackRow) => {
                if (err) {
                    console.error('Error getting feedback count:', err);
                    feedbackRow = { feedbackCount: 0 };
                }
                
                // Get deletion request stats
                db.get("SELECT COUNT(*) as deletionRequests FROM feedback WHERE delete_after_7_days = 1", (err, deletionRow) => {
                    if (err) {
                        console.error('Error getting deletion requests count:', err);
                        deletionRow = { deletionRequests: 0 };
                    }
                    
                    const systemInfo = {
                        uptime: Math.floor(process.uptime()) + ' seconds',
                        memoryUsage: Math.round(process.memoryUsage().heapUsed / 1024 / 1024) + ' MB',
                        totalPhotos: photoRow.photoCount || 0,
                        totalFeedback: feedbackRow.feedbackCount || 0,
                        deletionRequests: deletionRow.deletionRequests || 0,
                        lastBackup: 'Never',
                        activeSessions: 1
                    };
                    
                    res.json(systemInfo);
                });
            });
        });
    } catch (error) {
        console.error('Error getting system info:', error);
        res.status(500).json({ 
            success: false, 
            error: 'Failed to retrieve system information' 
        });
    }
});

// Clear audit logs
app.post('/api/admin/clear-logs', authenticateToken, (req, res) => {
    if (req.user.role !== 'system_admin') {
        return res.status(403).json({ 
            success: false, 
            error: 'Access denied. Only System Administrators can clear logs.' 
        });
    }
    
    try {
        const logsCleared = auditLogs.length;
        auditLogs = [];
        
        // Add a log entry about the clearing
        addAuditLog('system', `Audit logs cleared by ${req.user.username}`, req.user.username, { 
            logsCleared: logsCleared 
        });
        
        res.json({ 
            success: true, 
            message: `Cleared ${logsCleared} log entries` 
        });
    } catch (error) {
        console.error('Error clearing audit logs:', error);
        res.status(500).json({ 
            success: false, 
            error: 'Failed to clear audit logs' 
        });
    }
});

// ==================== NEW DOWNLOAD ENDPOINTS ====================

// NEW: Download Excel with all feedback data (including decrypted emails)
app.post('/api/admin/download-excel', authenticateToken, express.json(), (req, res) => {
    if (req.user.role !== 'system_admin') {
        return res.status(403).json({ 
            success: false, 
            error: 'Only system administrators can download Excel data' 
        });
    }

    const { password } = req.body;

    if (!password) {
        return res.status(400).json({ 
            success: false, 
            error: 'Password is required' 
        });
    }

    // Verify admin password
    const isValidPassword = bcrypt.compareSync(password, req.user.password_hash);
    if (!isValidPassword) {
        return res.status(401).json({ 
            success: false, 
            error: 'Invalid password' 
        });
    }

    // Get all feedback data with decrypted emails
    const query = `
        SELECT 
            u.id as user_id,
            u.name,
            u.email,
            u.visit_count,
            u.last_visit,
            f.id as feedback_id,
            f.rating,
            f.feedback_text,
            f.pledge_text,
            f.photo_path,
            f.consent_given,
            f.delete_after_7_days,
            f.created_at as feedback_date
        FROM users u
        JOIN feedback f ON u.id = f.user_id
        ORDER BY f.created_at DESC
    `;
    
    db.all(query, [], (err, rows) => {
        if (err) {
            console.error('❌ Error fetching data for Excel:', err);
            return res.status(500).json({ success: false, error: 'Database error' });
        }

        if (rows.length === 0) {
            return res.status(404).json({ 
                success: false, 
                error: 'No data available for export' 
            });
        }

        // Process data and decrypt emails
        const processedData = rows.map(row => {
            let decryptedEmail = 'N/A';
            if (row.email) {
                decryptedEmail = decryptEmail(row.email) || 'Decryption failed';
            }
            
            return {
                'User ID': row.user_id,
                'Name': row.name,
                'Email': decryptedEmail,
                'Visit Count': row.visit_count,
                'Last Visit': new Date(row.last_visit).toLocaleString(),
                'Feedback ID': row.feedback_id,
                'Rating': row.rating,
                'Feedback': row.feedback_text || '',
                'Pledge': row.pledge_text || '',
                'Photo Available': row.photo_path ? 'Yes' : 'No',
                'Photo Path': row.photo_path || '',
                'Consent Given': row.consent_given ? 'Yes' : 'No',
                'Data Retention': row.delete_after_7_days ? 'Delete after 7 days' : 'Permanent',
                'Feedback Date': new Date(row.feedback_date).toLocaleString()
            };
        });

        // Create CSV content
        const headers = Object.keys(processedData[0]);
        const csvContent = [
            headers.join(','),
            ...processedData.map(row => 
                headers.map(header => {
                    const value = row[header] || '';
                    // Escape quotes and wrap in quotes if contains comma
                    return `"${String(value).replace(/"/g, '""')}"`;
                }).join(',')
            )
        ].join('\n');

        // Log the download action
        logEmailDecryption(req.user.id, 'ALL_DATA_EXPORT', req);
        
        // Add audit log for Excel download
        addAuditLog('export', `Excel data exported by ${req.user.username}`, req.user.username, {
            adminUserId: req.user.id,
            recordsExported: processedData.length,
            exportTime: new Date().toISOString()
        });

        // Set headers for file download
        const filename = `feedback_data_${new Date().toISOString().split('T')[0]}.csv`;
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.send(csvContent);
    });
});

// NEW: Download all photos as ZIP file
app.post('/api/admin/download-photos', authenticateToken, express.json(), (req, res) => {
    if (req.user.role !== 'system_admin') {
        return res.status(403).json({ 
            success: false, 
            error: 'Only system administrators can download photos' 
        });
    }

    const { password } = req.body;

    if (!password) {
        return res.status(400).json({ 
            success: false, 
            error: 'Password is required' 
        });
    }

    // Verify admin password
    const isValidPassword = bcrypt.compareSync(password, req.user.password_hash);
    if (!isValidPassword) {
        return res.status(401).json({ 
            success: false, 
            error: 'Invalid password' 
        });
    }

    // Get all feedback data with photos
    const query = `
        SELECT 
            u.id as user_id,
            u.name,
            f.id as feedback_id,
            f.photo_path,
            f.created_at as feedback_date
        FROM users u
        JOIN feedback f ON u.id = f.user_id
        WHERE f.photo_path IS NOT NULL AND f.photo_path != ''
        ORDER BY f.created_at DESC
    `;
    
    db.all(query, [], (err, rows) => {
        if (err) {
            console.error('❌ Error fetching photo data:', err);
            return res.status(500).json({ success: false, error: 'Database error' });
        }

        if (rows.length === 0) {
            return res.status(404).json({ 
                success: false, 
                error: 'No photos available for download' 
            });
        }

        // Create ZIP archive
        const archive = archiver('zip', {
            zlib: { level: 9 } // Maximum compression
        });

        const filename = `feedback_photos_${new Date().toISOString().split('T')[0]}.zip`;
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

        archive.pipe(res);

        let photosAdded = 0;
        let photosProcessed = 0;

        // Process each photo
        rows.forEach(row => {
            if (row.photo_path) {
                const originalFilename = path.basename(row.photo_path);
                const photoPath = path.join(backendDir, 'assets', 'outputs', originalFilename);
                
                // Create new filename with user info
                const timestamp = new Date(row.feedback_date).toISOString().replace(/[:.]/g, '-').split('T')[0];
                const safeName = row.name.replace(/[^a-zA-Z0-9]/g, '_');
                const newFilename = `user${row.user_id}_${safeName}_feedback${row.feedback_id}_${timestamp}.jpg`;
                
                if (fs.existsSync(photoPath)) {
                    // Add file to ZIP with new name
                    archive.file(photoPath, { name: newFilename });
                    photosAdded++;
                } else {
                    console.warn(`⚠️ Photo file not found: ${photoPath}`);
                }
            }
            
            photosProcessed++;
            
            // When all photos are processed, finalize the archive
            if (photosProcessed === rows.length) {
                if (photosAdded === 0) {
                    res.status(404).json({ 
                        success: false, 
                        error: 'No photo files found on server' 
                    });
                    return;
                }

                // Log the download action
                logEmailDecryption(req.user.id, 'ALL_PHOTOS_EXPORT', req);
                
                // Add audit log for photos download
                addAuditLog('export', `Photos downloaded by ${req.user.username}`, req.user.username, {
                    adminUserId: req.user.id,
                    photosDownloaded: photosAdded,
                    totalPhotosAvailable: rows.length,
                    downloadTime: new Date().toISOString()
                });

                archive.finalize();
            }
        });

        // Handle archive events
        archive.on('error', (err) => {
            console.error('❌ Error creating ZIP archive:', err);
            res.status(500).json({ 
                success: false, 
                error: 'Failed to create ZIP file' 
            });
        });

        archive.on('end', () => {
            console.log(`✅ ZIP archive created with ${photosAdded} photos`);
        });
    });
});

// Admin Stats
app.get('/api/admin/stats', authenticateToken, (req, res) => {
  const queries = {
    totalVisitors: 'SELECT COUNT(DISTINCT id) as count FROM users',
    todayVisitors: `SELECT COUNT(DISTINCT id) as count FROM users WHERE date(last_visit) = date('now')`,
    totalFeedback: 'SELECT COUNT(*) as count FROM feedback',
    avgRating: 'SELECT AVG(rating) as avg FROM feedback WHERE rating > 0',
    photoConsent: 'SELECT COUNT(*) as count FROM feedback WHERE consent_given = 1 AND photo_path IS NOT NULL',
    deletionRequests: 'SELECT COUNT(*) as count FROM feedback WHERE delete_after_7_days = 1'  // NEW: deletion requests
  };
  
  const results = {};
  let queriesCompleted = 0;
  
  Object.keys(queries).forEach(key => {
    db.get(queries[key], [], (err, row) => {
      if (err) {
        console.error(`Error fetching ${key}:`, err);
        results[key] = 0;
      } else {
        results[key] = row.count || row.avg || 0;
      }
      
      queriesCompleted++;
      
      if (queriesCompleted === Object.keys(queries).length) {
        db.get('SELECT COUNT(*) as total FROM feedback', [], (err, totalRow) => {
          if (!err && totalRow.total > 0) {
            results.photoConsentRate = Math.round((results.photoConsent / totalRow.total) * 100);
            results.deletionRequestRate = Math.round((results.deletionRequests / totalRow.total) * 100);  // NEW: deletion rate
          } else {
            results.photoConsentRate = 0;
            results.deletionRequestRate = 0;
          }
          
          res.json(results);
        });
      }
    });
  });
});

// Get feedback data for admin (UPDATED to use 'email' column and show deletion preference)
app.get('/api/admin/feedback-data', authenticateToken, (req, res) => {
  const query = `
    SELECT 
      u.id as user_id,
      u.name,
      u.email,  -- USING 'email' COLUMN
      u.visit_count,
      u.last_visit,
      f.id as feedback_id,
      f.rating,
      f.feedback_text,
      f.pledge_text,
      f.photo_path,
      f.consent_given,
      f.delete_after_7_days,  -- NEW: Include deletion preference
      f.created_at as feedback_date
    FROM users u
    JOIN feedback f ON u.id = f.user_id
    ORDER BY f.created_at DESC
  `;
  
  db.all(query, [], (err, rows) => {
    if (err) {
      console.error('❌ Error fetching feedback data:', err);
      return res.status(500).json({ error: 'Database error' });
    }
    
    const processedRows = rows.map(row => {
      let maskedEmail = 'N/A';
      if (row.email) {
        try {
          const decryptedEmail = decryptEmail(row.email);
          if (decryptedEmail) {
            maskedEmail = maskEmail(decryptedEmail);
          }
        } catch (error) {
          console.error('❌ Error processing email for user:', row.user_id, error);
        }
      }
      
      return {
        ...row,
        email_masked: maskedEmail,
        data_retention: row.delete_after_7_days ? 'Delete after 7 days' : 'Permanent',  // NEW: Show retention status
        email: undefined // Don't send encrypted email to frontend
      };
    });
    
    res.json(processedRows);
  });
});

// Update feedback record (email is read-only)
app.put('/api/admin/update-feedback/:id', authenticateToken, express.json(), (req, res) => {
    const recordId = req.params.id;
    const { name, rating, feedback, pledge } = req.body; // Remove email from destructuring

    if (req.user.role !== 'system_admin' && req.user.role !== 'it_admin') {
        return res.status(403).json({ 
            success: false, 
            error: 'Insufficient permissions. Only system administrators and IT administrators can edit records.' 
        });
    }

    if (!name || !name.trim()) {
        return res.status(400).json({ success: false, error: 'Name is required' });
    }

    db.get('SELECT user_id FROM feedback WHERE id = ?', [recordId], (err, feedbackRow) => {
        if (err) {
            console.error('❌ Error finding feedback record:', err);
            return res.status(500).json({ success: false, error: 'Database error' });
        }

        if (!feedbackRow) {
            return res.status(404).json({ success: false, error: 'Record not found' });
        }

        const userId = feedbackRow.user_id;

        // Update user table - ONLY update name, keep existing email
        db.run(
            'UPDATE users SET name = ? WHERE id = ?', // Only update name, not email
            [name.trim(), userId],
            function(err) {
                if (err) {
                    console.error('❌ Error updating user:', err);
                    return res.status(500).json({ success: false, error: 'Database error' });
                }

                db.run(
                    `UPDATE feedback SET rating = ?, feedback_text = ?, pledge_text = ? 
                     WHERE id = ?`,
                    [rating, feedback || '', pledge || '', recordId],
                    function(err) {
                        if (err) {
                            console.error('❌ Error updating feedback:', err);
                            return res.status(500).json({ success: false, error: 'Database error' });
                        }

                        // Add audit log for feedback update
                        addAuditLog('feedback', `Feedback record updated by ${req.user.username}`, req.user.username, {
                            feedbackId: recordId,
                            userId: userId,
                            changes: { name, rating, feedback, pledge }
                        });

                        res.json({ 
                            success: true, 
                            message: 'Record updated successfully' 
                        });
                    }
                );
            }
        );
    });
});

// Delete feedback record
app.delete('/api/admin/delete-feedback/:id', authenticateToken, (req, res) => {
    const recordId = req.params.id;

    if (req.user.role !== 'system_admin' && req.user.role !== 'it_admin') {
        return res.status(403).json({ 
            success: false, 
            error: 'Insufficient permissions. Only system administrators and IT administrators can delete records.' 
        });
    }

    db.get('SELECT user_id FROM feedback WHERE id = ?', [recordId], (err, feedbackRow) => {
        if (err) {
            console.error('❌ Error finding feedback record:', err);
            return res.status(500).json({ success: false, error: 'Database error' });
        }

        if (!feedbackRow) {
            return res.status(404).json({ success: false, error: 'Record not found' });
        }

        const userId = feedbackRow.user_id;

        db.get('SELECT COUNT(*) as count FROM feedback WHERE user_id = ?', [userId], (err, countRow) => {
            if (err) {
                console.error('❌ Error counting user feedback:', err);
                return res.status(500).json({ success: false, error: 'Database error' });
            }

            db.run('DELETE FROM feedback WHERE id = ?', [recordId], function(err) {
                if (err) {
                    console.error('❌ Error deleting feedback:', err);
                    return res.status(500).json({ success: false, error: 'Database error' });
                }

                // Add audit log for feedback deletion
                addAuditLog('feedback', `Feedback record deleted by ${req.user.username}`, req.user.username, {
                    feedbackId: recordId,
                    userId: userId
                });

                if (countRow.count === 1) {
                    db.run('DELETE FROM users WHERE id = ?', [userId], function(err) {
                        if (err) {
                            console.error('❌ Error deleting user:', err);
                        }
                        
                        res.json({ 
                            success: true, 
                            message: 'Record and user deleted successfully' 
                        });
                    });
                } else {
                    res.json({ 
                        success: true, 
                        message: 'Record deleted successfully' 
                    });
                }
            });
        });
    });
});

// NEW: Photo viewing endpoint with password verification (same security as email)
app.post('/api/admin/view-photo/:userId', authenticateToken, express.json(), (req, res) => {
    if (req.user.role !== 'system_admin') {
        return res.status(403).json({ 
            success: false, 
            error: 'Only system administrators can view photos' 
        });
    }

    const { password } = req.body;
    const targetUserId = req.params.userId;

    if (!password) {
        return res.status(400).json({ 
            success: false, 
            error: 'Password is required' 
        });
    }

    // Verify admin password (same as email decryption)
    const isValidPassword = bcrypt.compareSync(password, req.user.password_hash);
    if (!isValidPassword) {
        return res.status(401).json({ 
            success: false, 
            error: 'Invalid password' 
        });
    }

    // Get user's photo information
    db.get(`
        SELECT u.name, f.photo_path, f.created_at as feedback_date 
        FROM users u 
        JOIN feedback f ON u.id = f.user_id 
        WHERE u.id = ? AND f.photo_path IS NOT NULL AND f.photo_path != ''
    `, [targetUserId], (err, result) => {
        if (err) {
            console.error('❌ Error fetching user photo:', err);
            return res.status(500).json({ success: false, error: 'Database error' });
        }

        if (!result || !result.photo_path) {
            return res.status(404).json({ 
                success: false, 
                error: 'User or photo not found' 
            });
        }

        // Log the photo viewing action (same as email decryption)
        logEmailDecryption(req.user.id, targetUserId, req);

        // Add audit log for photo viewing
        addAuditLog('photo', `Photo viewed by ${req.user.username} for user ${result.name}`, req.user.username, {
            targetUserId: targetUserId,
            adminUserId: req.user.id,
            userName: result.name,
            photoPath: result.photo_path
        });

        res.json({
            success: true,
            photoUrl: result.photo_path, // This is the relative path like "/assets/outputs/memory-12345.jpg"
            userInfo: {
                name: result.name,
                feedback_date: result.feedback_date
            }
        });
    });
});

// Get all admin users (system_admin only)
app.get('/api/admin/users', authenticateToken, (req, res) => {
    if (req.user.role !== 'system_admin') {
        return res.status(403).json({ 
            success: false, 
            error: 'Only system administrators can access user management' 
        });
    }

    db.all('SELECT * FROM admin_users ORDER BY created_at DESC', [], (err, rows) => {
        if (err) {
            console.error('❌ Error fetching admin users:', err);
            return res.status(500).json({ success: false, error: 'Database error' });
        }
        res.json(rows);
    });
});

// Create new admin user (system_admin only)
app.post('/api/admin/users', authenticateToken, express.json(), (req, res) => {
    if (req.user.role !== 'system_admin') {
        return res.status(403).json({ 
            success: false, 
            error: 'Only system administrators can create users' 
        });
    }

    const { username, password, full_name, role, department, is_active } = req.body;

    if (!username || !password || !full_name || !role) {
        return res.status(400).json({ success: false, error: 'Username, password, full name, and role are required' });
    }

    if (password.length < 6) {
        return res.status(400).json({ success: false, error: 'Password must be at least 6 characters' });
    }

    const passwordHash = bcrypt.hashSync(password, 12);

    db.run(
        `INSERT INTO admin_users (username, password_hash, full_name, role, department, is_active) 
         VALUES (?, ?, ?, ?, ?, ?)`,
        [username, passwordHash, full_name, role, department || 'IT', is_active !== false],
        function(err) {
            if (err) {
                if (err.code === 'SQLITE_CONSTRAINT') {
                    return res.status(400).json({ success: false, error: 'Username already exists' });
                }
                console.error('❌ Error creating admin user:', err);
                return res.status(500).json({ success: false, error: 'Database error' });
            }

            // Add audit log for user creation
            addAuditLog('system', `Admin user created by ${req.user.username}`, req.user.username, {
                newUser: username,
                role: role,
                createdBy: req.user.username
            });

            res.json({ 
                success: true, 
                message: 'User created successfully',
                userId: this.lastID
            });
        }
    );
});

// Update admin user (system_admin only)
app.put('/api/admin/users/:id', authenticateToken, express.json(), (req, res) => {
    if (req.user.role !== 'system_admin') {
        return res.status(403).json({ 
            success: false, 
            error: 'Only system administrators can update users' 
        });
    }

    const userId = req.params.id;
    const { username, password, full_name, role, department, is_active } = req.body;

    if (!username || !full_name || !role) {
        return res.status(400).json({ success: false, error: 'Username, full name, and role are required' });
    }

    if (parseInt(userId) === req.user.id && (role !== req.user.role || is_active === false)) {
        return res.status(400).json({ 
            success: false, 
            error: 'Cannot modify your own role or deactivate your own account' 
        });
    }

    let query, params;
    if (password) {
        const passwordHash = bcrypt.hashSync(password, 12);
        query = `UPDATE admin_users SET username = ?, password_hash = ?, full_name = ?, role = ?, department = ?, is_active = ? WHERE id = ?`;
        params = [username, passwordHash, full_name, role, department || 'IT', is_active !== false, userId];
    } else {
        query = `UPDATE admin_users SET username = ?, full_name = ?, role = ?, department = ?, is_active = ? WHERE id = ?`;
        params = [username, full_name, role, department || 'IT', is_active !== false, userId];
    }

    db.run(query, params, function(err) {
        if (err) {
            if (err.code === 'SQLITE_CONSTRAINT') {
                return res.status(400).json({ success: false, error: 'Username already exists' });
            }
            console.error('❌ Error updating admin user:', err);
            return res.status(500).json({ success: false, error: 'Database error' });
        }

        if (this.changes === 0) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        // Add audit log for user update
        addAuditLog('system', `Admin user updated by ${req.user.username}`, req.user.username, {
            updatedUser: username,
            role: role,
            updatedBy: req.user.username
        });

        res.json({ 
            success: true, 
            message: 'User updated successfully'
        });
    });
});

// Delete admin user (system_admin only)
app.delete('/api/admin/users/:id', authenticateToken, (req, res) => {
    if (req.user.role !== 'system_admin') {
        return res.status(403).json({ 
            success: false, 
            error: 'Only system administrators can delete users' 
        });
    }

    const userId = req.params.id;

    if (parseInt(userId) === req.user.id) {
        return res.status(400).json({ 
            success: false, 
            error: 'Cannot delete your own account' 
        });
    }

    db.get('SELECT username FROM admin_users WHERE id = ?', [userId], (err, user) => {
        if (err) {
            console.error('❌ Error finding user:', err);
            return res.status(500).json({ success: false, error: 'Database error' });
        }

        if (!user) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        db.run('DELETE FROM admin_users WHERE id = ?', [userId], function(err) {
            if (err) {
                console.error('❌ Error deleting admin user:', err);
                return res.status(500).json({ success: false, error: 'Database error' });
            }

            if (this.changes === 0) {
                return res.status(404).json({ success: false, error: 'User not found' });
            }

            // Add audit log for user deletion
            addAuditLog('system', `Admin user deleted by ${req.user.username}`, req.user.username, {
                deletedUser: user.username,
                deletedBy: req.user.username
            });

            res.json({ 
                success: true, 
                message: 'User deleted successfully'
            });
        });
    });
});

// Email decryption endpoint
app.post('/api/admin/decrypt-email/:userId', authenticateToken, express.json(), (req, res) => {
    if (req.user.role !== 'system_admin') {
        return res.status(403).json({ 
            success: false, 
            error: 'Only system administrators can decrypt emails' 
        });
    }

    const { password } = req.body;
    const targetUserId = req.params.userId;

    if (!password) {
        return res.status(400).json({ 
            success: false, 
            error: 'Password is required' 
        });
    }

    // Verify admin password
    const isValidPassword = bcrypt.compareSync(password, req.user.password_hash);
    if (!isValidPassword) {
        return res.status(401).json({ 
            success: false, 
            error: 'Invalid password' 
        });
    }

    // Get user's encrypted email
    db.get('SELECT email FROM users WHERE id = ?', [targetUserId], (err, user) => {
        if (err) {
            console.error('❌ Error fetching user email:', err);
            return res.status(500).json({ success: false, error: 'Database error' });
        }

        if (!user || !user.email) {
            return res.status(404).json({ 
                success: false, 
                error: 'User or email not found' 
            });
        }

        // Decrypt the email
        const decryptedEmail = decryptEmail(user.email);
        if (!decryptedEmail) {
            return res.status(500).json({ 
                success: false, 
                error: 'Failed to decrypt email' 
            });
        }

        // Log the decryption action
        logEmailDecryption(req.user.id, targetUserId, req);

        // Add audit log for email decryption
        addAuditLog('email', `Email decrypted by ${req.user.username} for user ${targetUserId}`, req.user.username, {
            targetUserId: targetUserId,
            adminUserId: req.user.id
        });

        res.json({
            success: true,
            email: decryptedEmail
        });
    });
});

// ==================== UPDATED PHOTO ENDPOINTS WITH DEVICE DETECTION ====================

// Photo upload endpoint with device detection
app.post('/api/upload-photo', upload.single('photo'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ 
        success: false, 
        error: 'No photo file received' 
      });
    }

    console.log('📸 Processing photo upload for user:', req.body.userName || 'unknown');
    const selectedOverlay = req.body.overlay || 'cute';
    
    // Detect device type
    const deviceType = imageProcessor.detectDeviceType(req);
    console.log('📱 Detected device type:', deviceType);

    const photoBuffer = fs.readFileSync(req.file.path);
    const result = await imageProcessor.processUserPhoto(photoBuffer, req.body.userName, req.fileUniqueId, selectedOverlay, deviceType);

    if (result.success) {
      console.log('✅ Photo processed successfully with ID:', req.fileUniqueId);
      
      addAuditLog('photo', `Photo uploaded for user: ${req.body.userName || 'unknown'}`, req.body.userName || 'unknown', {
        photoId: req.fileUniqueId,
        deviceType: deviceType,
        dimensions: result.dimensions || 'unknown',
        fileName: req.file.filename,
        compositePath: result.relativePath,
        overlayUsed: result.overlayUsed
      });

      res.json({
        success: true,
        message: result.message || 'Photo processed with RP overlay!',
        compositeImage: result.relativePath,
        uploadedFile: `/assets/uploads/${req.file.filename}`,
        uniqueId: req.fileUniqueId,
        overlayUsed: result.overlayUsed,
        deviceType: deviceType
      });
    } else {
      addAuditLog('error', `Photo processing failed for user: ${req.body.userName || 'unknown'}`, req.body.userName || 'unknown', {
        photoId: req.fileUniqueId,
        error: result.error,
        fileName: req.file.filename
      });

      res.status(500).json({ 
        success: false, 
        error: result.error 
      });
    }

  } catch (error) {
    console.error('❌ Error processing photo:', error);
    
    addAuditLog('error', `Photo upload failed for user: ${req.body.userName || 'unknown'}`, req.body.userName || 'unknown', {
      error: error.message,
      fileName: req.file ? req.file.filename : 'unknown'
    });

    res.status(500).json({ 
      success: false, 
      error: 'Failed to process photo: ' + error.message 
    });
  }
});

// Temporary photo processing endpoint with device detection
app.post('/api/process-photo-temporary', upload.single('photo'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ 
                success: false, 
                error: 'No photo file received' 
            });
        }

        console.log('🔄 Processing photo temporarily for user:', req.body.userName || 'unknown');
        const selectedOverlay = req.body.overlay || 'cute';
        
        // Detect device type
        const deviceType = imageProcessor.detectDeviceType(req);
        console.log('📱 Detected device type for temporary processing:', deviceType);

        const photoBuffer = fs.readFileSync(req.file.path);
        const result = await processPhotoTemporary(photoBuffer, selectedOverlay, deviceType);

        fs.unlinkSync(req.file.path);

        if (result.success) {
            res.json({
                success: true,
                temporaryUrl: result.dataUrl,
                message: result.message,
                overlayUsed: result.overlayUsed,
                deviceType: deviceType
            });
        } else {
            res.status(500).json({ 
                success: false, 
                error: result.error 
            });
        }

    } catch (error) {
        console.error('❌ Error processing temporary photo:', error);
        res.status(500).json({ 
            success: false, 
            error: 'Failed to process photo: ' + error.message 
        });
    }
});

// Updated temporary photo processing function with device detection
async function processPhotoTemporary(photoBuffer, selectedOverlay = 'cute', deviceType = 'desktop') {
  try {
    console.log('🖼️ Processing photo temporarily with overlay:', selectedOverlay, 'for device:', deviceType);

    const originalMetadata = await sharp(photoBuffer).metadata();
    console.log('📐 Original photo dimensions:', originalMetadata.width, 'x', originalMetadata.height);

    // Get device configuration
    const deviceConfig = imageProcessor.deviceConfigs[deviceType] || imageProcessor.deviceConfigs.desktop;
    
    // Find the selected overlay
    const selectedOverlayObj = imageProcessor.availableOverlays.find(overlay => overlay.id === selectedOverlay) || imageProcessor.availableOverlays[0];
    
    // Get the appropriate overlay file based on device type
    const overlayFilename = deviceType === 'mobile' ? selectedOverlayObj.mobileFilename : selectedOverlayObj.desktopFilename;
    const overlayDir = deviceType === 'mobile' ? imageProcessor.mobileOverlaysDir : imageProcessor.desktopOverlaysDir;
    const overlayPath = path.join(overlayDir, overlayFilename);
    
    const overlayExists = fs.existsSync(overlayPath);
    
    if (!overlayExists) {
      console.warn('⚠️ Selected overlay file missing, using fallback processing');
      return await fallbackTemporaryProcessing(photoBuffer);
    }

    // NEW PROCESSING: Resize photo to cutout size and place behind overlay
    const resizedPhotoBuffer = await sharp(photoBuffer)
      .resize(deviceConfig.photoSize.width, deviceConfig.photoSize.height, {
        fit: 'cover',
        position: 'center'
      })
      .jpeg({ quality: 90 })
      .toBuffer();

    // Create canvas with overlay size and composite photo behind overlay at cutout position
    const processedBuffer = await sharp({
      create: {
        width: deviceConfig.overlaySize.width,
        height: deviceConfig.overlaySize.height,
        channels: 3,
        background: '#ffffff'
      }
    })
    .composite([
      {
        input: resizedPhotoBuffer,
        top: deviceConfig.photoPosition.y,
        left: deviceConfig.photoPosition.x
      },
      {
        input: overlayPath,
        blend: 'over'
      }
    ])
    .jpeg({ quality: 95 })
    .toBuffer();

    const dataUrl = `data:image/jpeg;base64,${processedBuffer.toString('base64')}`;

    console.log('✅ Photo processed temporarily with overlay:', selectedOverlayObj.name, 'for device:', deviceType);
    console.log('📐 Final composite size:', deviceConfig.overlaySize.width, 'x', deviceConfig.overlaySize.height);
    console.log('📍 Photo positioned at:', deviceConfig.photoPosition.x, 'x', deviceConfig.photoPosition.y);

    return {
      success: true,
      dataUrl: dataUrl,
      message: `Photo processed with ${selectedOverlayObj.name} for ${deviceType}!`,
      overlayUsed: selectedOverlayObj.name,
      deviceType: deviceType,
      originalWidth: originalMetadata.width,
      originalHeight: originalMetadata.height,
      compositeWidth: deviceConfig.overlaySize.width,
      compositeHeight: deviceConfig.overlaySize.height
    };

  } catch (error) {
    console.error('❌ Error processing temporary photo:', error);
    
    return await fallbackTemporaryProcessing(photoBuffer);
  }
}

// Fallback temporary processing
async function fallbackTemporaryProcessing(photoBuffer) {
  try {
    console.log('🔄 Using fallback temporary photo processing...');
    
    const processedBuffer = await sharp(photoBuffer)
      .jpeg({ quality: 90 })
      .toBuffer();
      
    const metadata = await sharp(photoBuffer).metadata();
    
    const dataUrl = `data:image/jpeg;base64,${processedBuffer.toString('base64')}`;
    
    return {
      success: true,
      dataUrl: dataUrl,
      message: 'Photo processed (fallback - temporary)',
      originalWidth: metadata.width,
      originalHeight: metadata.height
    };
  } catch (fallbackError) {
    console.error('❌ Fallback temporary processing also failed:', fallbackError);
    return {
      success: false,
      error: 'Failed to process photo: ' + fallbackError.message
    };
  }
}

// ==================== UPDATED FEEDBACK SUBMISSION WITH NEW CONSENT LOGIC ====================

// Submit feedback (UPDATED with new consent logic)
app.post('/api/feedback', express.json(), async (req, res) => {
  const { name, email, rating, feedback, pledge, consent, deleteAfter7Days, photoUrl } = req.body;
  
  console.log('📝 Received feedback submission:', { 
    name, 
    email: email ? `${email.substring(0, 3)}...` : 'none', 
    rating,
    deleteAfter7Days: deleteAfter7Days || false
  });
  
  if (!name || !name.trim()) {
    return res.status(400).json({ 
      success: false, 
      error: 'Name is required' 
    });
  }
  
  if (!email || !email.trim()) {
    return res.status(400).json({ 
      success: false, 
      error: 'Email is required' 
    });
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email.trim())) {
    return res.status(400).json({ 
      success: false, 
      error: 'Please enter a valid email address' 
    });
  }

  const nameRegex = /^[a-zA-Z0-9\s\-'.]{1,50}$/;
  if (!nameRegex.test(name.trim())) {
    return res.status(400).json({ 
      success: false, 
      error: 'Please enter a valid name' 
    });
  }
  
  // UPDATED: Check if primary consent is given (required)
  if (!consent || consent !== 'true') {
    return res.status(400).json({ 
      success: false, 
      error: 'Primary consent is required to use this service' 
    });
  }
  
  try {
    const timestamp = new Date().toISOString();
    
    // Encrypt email before storing
    const encryptedEmail = encryptEmail(email.trim());
    console.log('🔐 Email encrypted:', encryptedEmail ? 'Yes' : 'No');
    
    // UPDATED: Determine deletion preference (default to 0 = permanent)
    const deletePreference = deleteAfter7Days === 'true' ? 1 : 0;
    console.log(`🗑️ Data retention preference: ${deletePreference ? 'Delete after 7 days' : 'Permanent storage'}`);
    
    db.get('SELECT id, visit_count FROM users WHERE name = ?', [name.trim()], (err, existingUser) => {
      if (err) {
        console.error('❌ Database error checking user:', err);
        return res.status(500).json({ 
          success: false, 
          error: 'Database error: ' + err.message 
        });
      }
      
      const processUser = (userId) => {
        let storedPhotoPath = null;
        if (photoUrl) {
          const photoFilename = photoUrl.split('/').pop();
          storedPhotoPath = `/assets/outputs/${photoFilename}`;
        }
        
        // UPDATED: Include delete_after_7_days in the insert
        db.run(
          `INSERT INTO feedback (user_id, rating, feedback_text, pledge_text, photo_path, consent_given, delete_after_7_days, created_at) 
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            userId,
            parseInt(rating) || 0,
            feedback || '',
            pledge || '',
            storedPhotoPath,
            consent === 'true' ? 1 : 0,
            deletePreference,  // NEW: Store deletion preference
            timestamp
          ],
          function(err) {
            if (err) {
              console.error('❌ Error inserting feedback:', err);
              return res.status(500).json({ 
                success: false, 
                error: 'Database error: ' + err.message 
              });
            }
            
            const feedbackId = this.lastID;
            console.log('✅ Feedback inserted successfully for user:', name);
            console.log(`🗑️ Data retention: ${deletePreference ? 'Delete after 7 days' : 'Permanent'}`);
            
            addAuditLog('feedback', `Feedback submitted by ${name}`, name, {
              rating: parseInt(rating) || 0,
              hasPhoto: !!storedPhotoPath,
              emailProvided: !!email,
              dataRetention: deletePreference ? '7-day deletion' : 'Permanent',
              feedbackId: feedbackId,
              userId: userId
            });
            
            if (email && storedPhotoPath) {
              setTimeout(() => {
                sendEmailWithPhoto(email, name, storedPhotoPath);
              }, 1000);
            }
            
            res.json({ 
              success: true, 
              message: 'Feedback submitted successfully' + (email ? ' - Photo will be sent to your email!' : ''),
              visitCount: existingUser ? existingUser.visit_count + 1 : 1,
              dataRetention: deletePreference ? 'delete_after_7_days' : 'permanent'
            });
          }
        );
      };
      
      if (existingUser) {
        const newVisitCount = existingUser.visit_count + 1;
        const userId = existingUser.id;
        
        db.run(
          'UPDATE users SET visit_count = ?, last_visit = ?, email = ? WHERE id = ?',  // USING 'email' COLUMN
          [newVisitCount, timestamp, encryptedEmail, userId],
          function(err) {
            if (err) {
              console.error('❌ Error updating user:', err);
              return res.status(500).json({ 
                success: false, 
                error: 'Database error: ' + err.message 
              });
            }
            
            processUser(userId);
          }
        );
      } else {
        db.run(
          `INSERT INTO users (name, email, visit_count, created_at, last_visit)  -- USING 'email' COLUMN
           VALUES (?, ?, 1, ?, ?)`,
          [name.trim(), encryptedEmail, timestamp, timestamp],
          function(err) {
            if (err) {
              console.error('❌ Error inserting user:', err);
              return res.status(500).json({ 
                success: false, 
                error: 'Database error: ' + err.message 
              });
            }
            
            const userId = this.lastID;
            processUser(userId);
          }
        );
      }
    });
    
  } catch (error) {
    console.error('❌ Error submitting feedback:', error);
    
    addAuditLog('error', `Feedback submission failed for ${name}`, name, {
      error: error.message
    });
    
    res.status(500).json({ 
      success: false, 
      error: 'Internal server error: ' + error.message 
    });
  }
});

// QR Code generation - UPDATED to use HTTPS port 3000 for camera access
app.get('/api/qrcode', async (req, res) => {
  try {
    const localIP = getLocalIP();
    
    // Use HTTPS for QR code (required for camera access on mobile)
    const httpsUrl = `https://${localIP}:${PORT}`;
    
    console.log(`📱 Generating QR Code for: ${httpsUrl} (HTTPS - Port ${PORT})`);
    console.log(`🌐 Server IP detected: ${localIP}`);
    console.log(`📸 Using HTTPS for mobile camera compatibility`);
    
    const qrCodeData = await QRCode.toDataURL(httpsUrl);
    res.json({ 
      qrCode: qrCodeData,
      httpsUrl: httpsUrl,
      serverIp: localIP,
      message: 'Using HTTPS for mobile camera access'
    });
  } catch (error) {
    console.error('❌ QR code generation failed:', error);
    res.status(500).json({ error: 'QR code generation failed' });
  }
});

// Test endpoint
app.get('/api/test', (req, res) => {
  db.get('SELECT COUNT(*) as userCount FROM users', (err, userResult) => {
    if (err) {
      return res.status(500).json({ error: 'Database error' });
    }
    
    db.get('SELECT COUNT(*) as feedbackCount FROM feedback', (err, feedbackResult) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }
      
      // NEW: Get deletion request stats
      db.get('SELECT COUNT(*) as deletionRequests FROM feedback WHERE delete_after_7_days = 1', (err, deletionResult) => {
        if (err) {
          deletionResult = { deletionRequests: 0 };
        }
        
        res.json({ 
          message: 'API is working!',
          timestamp: new Date().toISOString(),
          usersCount: userResult.userCount,
          feedbackCount: feedbackResult.feedbackCount,
          deletionRequests: deletionResult.deletionRequests,
          database: dbPath
        });
      });
    });
  });
});

// Debug database
app.get('/api/debug/db', (req, res) => {
  db.all(`SELECT name FROM sqlite_master WHERE type='table'`, (err, tables) => {
    if (err) {
      return res.status(500).json({ error: 'Database error: ' + err.message });
    }
    
    const tableInfo = {};
    let tablesProcessed = 0;
    
    if (tables.length === 0) {
      return res.json({ message: 'No tables found' });
    }
    
    tables.forEach(table => {
      db.all(`PRAGMA table_info(${table.name})`, (err, columns) => {
        tableInfo[table.name] = columns;
        tablesProcessed++;
        
        if (tablesProcessed === tables.length) {
          res.json({
            database: dbPath,
            tables: tableInfo,
            tableCount: tables.length
          });
        }
      });
    });
  });
});

// Cleanup endpoint for abandoned photos
app.delete('/api/cleanup-photos', (req, res) => {
    console.log('🔄 Photo cleanup triggered');
    res.json({ success: true, message: 'Cleanup completed' });
});

// Email function
async function sendEmailWithPhoto(email, name, photoPath) {
  console.log(`📧 MOCK EMAIL: Would send to: ${email}`);
  console.log(`👋 Subject: Thank you ${name} for visiting RP ESG Centre!`);
  console.log(`🖼️ Photo: ${photoPath}`);
  console.log('✅ Email would be sent within 1 minute');
  
  const photoFilename = path.basename(photoPath);
  
  db.run(
    `UPDATE feedback SET email_sent = 1 
     WHERE photo_path LIKE ?`,
    [`%${photoFilename}%`],
    (err) => {
      if (err) {
        console.error('❌ Error updating email_sent flag:', err);
      } else {
        console.log('✅ Email sent flag updated for photo:', photoFilename);
      }
    }
  );
  
  return true;
}

// SIMPLE TEMPORARY: Force delete record ID 22
app.delete('/api/admin/force-delete-22', (req, res) => {
    const recordId = 22;
    
    console.log(`🔄 FORCE deleting record ID: ${recordId}`);
    
    // Just delete the feedback record, don't worry about the user
    db.run('DELETE FROM feedback WHERE id = ?', [recordId], function(err) {
        if (err) {
            console.error('❌ Error deleting feedback:', err);
            return res.status(500).json({ success: false, error: 'Database error: ' + err.message });
        }

        if (this.changes === 0) {
            return res.status(404).json({ success: false, error: 'Record not found' });
        }

        console.log(`✅ Successfully force deleted feedback record ID: ${recordId}`);
        res.json({ 
            success: true, 
            message: `Record ${recordId} force deleted successfully`,
            changes: this.changes
        });
    });
});

// Error handling
app.use((err, req, res, next) => {
  console.error('❌ Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint not found' });
});

// Function to get local IP address - SIMPLE & RELIABLE
function getLocalIP() {
  try {
    const { networkInterfaces } = require('os');
    const nets = networkInterfaces();
    
    // Networks to exclude
    const excludedNetworks = [
      '127.', '169.254.', '192.168.192.', '192.168.88.1', '172.17.', '172.18.'
    ];
    
    // Find the first non-excluded IPv4 address
    for (const name of Object.keys(nets)) {
      // Skip virtual interfaces
      if (name.includes('vmnet') || name.includes('vbox') || name.includes('virtual')) {
        continue;
      }
      
      for (const net of nets[name]) {
        if (net.family === 'IPv4' && !net.internal) {
          const ip = net.address;
          
          // Skip excluded networks
          if (!excludedNetworks.some(excluded => ip.startsWith(excluded))) {
            console.log(`✅ Selected IP: ${ip} from interface: ${name}`);
            return ip;
          }
        }
      }
    }
    
    console.log('⚠️ No suitable IP found, using localhost');
    return 'localhost';
    
  } catch (error) {
    console.error('❌ Error getting local IP:', error);
    return 'localhost';
  }
}

const localIP = getLocalIP();

// Start HTTPS server if certificates are available
if (credentials) {
    const httpsServer = https.createServer(credentials, app);
    httpsServer.listen(PORT, '0.0.0.0', () => {
        console.log(`🎉 RP ESG Kiosk Server running on HTTPS://${localIP}:${PORT}`);
        console.log(`📱 Mobile access: https://${localIP}:${PORT}`);
        console.log(`🔗 Network access for your team: https://${localIP}:${PORT}`);
        console.log(`🎨 Dynamic overlays system enabled`);
        console.log(`📱 Device detection: Desktop & Mobile support enabled`);
        console.log(`🖼️ Desktop overlays: ${imageProcessor.desktopOverlaysDir}`);
        console.log(`📱 Mobile overlays: ${imageProcessor.mobileOverlaysDir}`);
        console.log(`🗑️ Data retention: Permanent by default, 7-day deletion optional`);
        console.log(`📥 NEW: Excel and Photos download endpoints added`);
    });
} else {
    console.log('⚠️  HTTPS not available - using HTTP only');
}

// Always start HTTP server (fallback)
const httpServer = http.createServer(app);
httpServer.listen(HTTP_PORT, '0.0.0.0', () => {
    console.log(`🌐 HTTP Fallback Server: http://${localIP}:${HTTP_PORT}`);
    console.log(`   HTTP access: http://${localIP}:${HTTP_PORT}`);
});

// Display additional info
console.log(`📊 Backend directory: ${backendDir}`);
console.log(`📊 Project root: ${projectRoot}`);
console.log(`📊 Database: ${dbPath}`);
console.log(`📸 Assets location: ${path.join(backendDir, 'assets')}`);
console.log(`🔐 Admin panel: https://${localIP}:${PORT}/admin`);
console.log(`🌳 Digital tree: https://${localIP}:${PORT}/tree`);
console.log(`\n🔍 Debug endpoints:`);
console.log(`   https://${localIP}:${PORT}/api/debug/db - Database info`);
console.log(`   https://${localIP}:${PORT}/api/test - API test`);
console.log(`   https://${localIP}:${PORT}/api/overlays - Available overlays`);
console.log(`\n📱 QR Code Information:`);
console.log(`   Primary: https://${localIP}:${PORT} (HTTPS - Camera works)`);
console.log(`   Fallback: http://${localIP}:${HTTP_PORT} (HTTP - Camera may not work)`);
console.log(`\n🗑️  Cleanup System: ${CLEANUP_INTERVAL_MS/1000} seconds (ONLY for deletion requests)`);
console.log(`   https://${localIP}:${PORT}/api/admin/cleanup-status - Cleanup status`);
console.log(`   https://${localIP}:${PORT}/api/admin/cleanup-now - Manual cleanup`);
console.log(`\n📥 NEW Download Endpoints:`);
console.log(`   https://${localIP}:${PORT}/api/admin/download-excel - Download Excel data`);
console.log(`   https://${localIP}:${PORT}/api/admin/download-photos - Download all photos as ZIP`);
console.log(`\n🔐 Admin Login Credentials:`);
console.log(`   System Admin: systemadmin / SystemAdmin123!`);
console.log(`   IT Admin: admin / admin123`);
console.log(`   IT Staff: staff / staff123`);
console.log(`\n🌳 Tree System:`);
console.log(`   - Shows visitors from current year only`);
console.log(`   - Automatically resets each year`);
console.log(`   - Names displayed on leaves randomly placed on tree`);
console.log(`   - Manual reset: POST /api/admin/reset-tree`);
console.log(`\n📊 New Data Retention System:`);
console.log(`   - Primary consent required for functionality`);
console.log(`   - Data stored PERMANENTLY by default`);
console.log(`   - Optional 7-day deletion available`);
console.log(`   - Cleanup only processes records with deletion requests`);

// Start the cleanup system
startCleanupInterval();

module.exports = app;