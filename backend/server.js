const express = require('express');
const path = require('path');
const https = require('https');
const http = require('http');
const fs = require('fs');

// Configurations
const { generateSSLCertificates } = require('./config/ssl');
const constants = require('./config/constants');

// Services
const { initializeDatabase } = require('./services/database');
const { startCleanupInterval } = require('./services/cleanup');

// Utils
const { getLocalIP } = require('./utils/network');

// Routes
const adminRoutes = require('./routes/admin');
const feedbackRoutes = require('./routes/feedback');
const overlayRoutes = require('./routes/overlays');
const photoRoutes = require('./routes/photos');
const treeRoutes = require('./routes/tree');
const { router: auditRoutes } = require('./routes/audit');

const app = express();
const PORT = constants.SERVER_CONFIG.PORT;
const HTTP_PORT = constants.SERVER_CONFIG.HTTP_PORT;

// Generate SSL certificates
let credentials;
try {
    credentials = generateSSLCertificates();
} catch (error) {
    console.error('❌ Failed to generate SSL certificates. Using HTTP only.');
    credentials = null;
}

// Middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Static file serving
app.use(express.static(path.join(constants.SERVER_CONFIG.PROJECT_ROOT, 'frontend')));
app.use('/admin', express.static(path.join(constants.SERVER_CONFIG.PROJECT_ROOT, 'admin')));
app.use('/assets', express.static(path.join(constants.SERVER_CONFIG.BACKEND_DIR, 'assets')));

// Root routes
app.get('/', (req, res) => {
    res.sendFile(path.join(constants.SERVER_CONFIG.PROJECT_ROOT, 'frontend', 'index.html'));
});

app.get('/tree', (req, res) => {
    res.sendFile(path.join(constants.SERVER_CONFIG.PROJECT_ROOT, 'frontend', 'tree.html'));
});

app.get('/tree-tech1', (req, res) => {
    res.sendFile(path.join(constants.SERVER_CONFIG.PROJECT_ROOT, 'frontend', 'tree-tech1.html'));
});

app.get('/admin', (req, res) => {
    res.sendFile(path.join(constants.SERVER_CONFIG.PROJECT_ROOT, 'admin', 'admin.html'));
});

// Serve admin static files explicitly
app.use('/admin/static', express.static(path.join(constants.SERVER_CONFIG.PROJECT_ROOT, 'admin')));
app.use('/admin/assets', express.static(path.join(constants.SERVER_CONFIG.BACKEND_DIR, 'assets')));

// API Routes
app.use('/api/admin', adminRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/api/overlays', overlayRoutes);
app.use('/api', photoRoutes);
app.use('/api/tree', treeRoutes);
app.use('/api/admin', auditRoutes);

// NEW DOWNLOAD ENDPOINTS (moved from admin.js but kept in server.js for now)
const { authenticateToken, requireSystemAdmin, verifyAdminPassword } = require('./middleware/auth');
const { logEmailDecryption } = require('./middleware/auth');
const { decryptEmail } = require('./services/encryption');
const archiver = require('archiver');

// NEW: Download Excel with all feedback data (including decrypted emails)
app.post('/api/admin/download-excel', authenticateToken, requireSystemAdmin, verifyAdminPassword, (req, res) => {
    const { db } = require('./services/database');
    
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
app.post('/api/admin/download-photos', authenticateToken, requireSystemAdmin, verifyAdminPassword, (req, res) => {
    const { db } = require('./services/database');
    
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
                const photoPath = path.join(constants.SERVER_CONFIG.BACKEND_DIR, 'assets', 'outputs', originalFilename);
                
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

// Error handling
app.use((err, req, res, next) => {
  console.error('❌ Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint not found' });
});

// Initialize and start server
async function startServer() {
    try {
        // Initialize database
        await initializeDatabase();
        
        // Start cleanup system
        startCleanupInterval();
        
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
        console.log(`📊 Backend directory: ${constants.SERVER_CONFIG.BACKEND_DIR}`);
        console.log(`📊 Project root: ${constants.SERVER_CONFIG.PROJECT_ROOT}`);
        console.log(`📊 Database: ${constants.DATABASE_CONFIG.DB_PATH}`);
        console.log(`📸 Assets location: ${path.join(constants.SERVER_CONFIG.BACKEND_DIR, 'assets')}`);
        console.log(`🔐 Admin panel: https://${localIP}:${PORT}/admin`);
        console.log(`🌳 Digital tree: https://${localIP}:${PORT}/tree`);
        console.log(`\n🔍 Debug endpoints:`);
        console.log(`   https://${localIP}:${PORT}/api/debug/db - Database info`);
        console.log(`   https://${localIP}:${PORT}/api/test - API test`);
        console.log(`   https://${localIP}:${PORT}/api/overlays - Available overlays`);
        console.log(`\n📱 QR Code Information:`);
        console.log(`   Primary: https://${localIP}:${PORT} (HTTPS - Camera works)`);
        console.log(`   Fallback: http://${localIP}:${HTTP_PORT} (HTTP - Camera may not work)`);
        console.log(`\n🗑️  Cleanup System: ${constants.CLEANUP_CONFIG.CLEANUP_INTERVAL_MS/1000} seconds (ONLY for deletion requests)`);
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
        
    } catch (error) {
        console.error('❌ Failed to start server:', error);
        process.exit(1);
    }
}

startServer();

module.exports = app;