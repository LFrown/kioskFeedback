const fs = require('fs');
const path = require('path');
const { db } = require('./database');
const { addAuditLog } = require('./auditLogger');
const { CLEANUP_CONFIG, SERVER_CONFIG } = require('../config/constants');

// Function to delete old photos and emails - ONLY for users who requested deletion
function cleanupOldData() {
    console.log('🔄 Starting automatic cleanup of old photos and emails...');
    
    const cutoffTime = new Date(Date.now() - CLEANUP_CONFIG.CLEANUP_INTERVAL_MS);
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
                    const photoPath = path.join(SERVER_CONFIG.BACKEND_DIR, 'assets', 'outputs', photoFilename);
                    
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

// UPLOADS FOLDER CLEANUP (Internal Storage Only)
function cleanupUploadsFolder() {
    console.log('🔄 Starting cleanup of old raw photos from uploads folder...');
    
    const cutoffTime = new Date(Date.now() - CLEANUP_CONFIG.CLEANUP_INTERVAL_MS);
    console.log(`⏰ Uploads cleanup cutoff time: ${cutoffTime.toISOString()}`);
    
    const uploadsDir = path.join(SERVER_CONFIG.BACKEND_DIR, 'assets', 'uploads');
    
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
    console.log(`🔄 Starting cleanup interval: ${CLEANUP_CONFIG.CLEANUP_INTERVAL_MS/1000/60/60/24} days`);
    
    // Run immediately on startup (wait a bit for server to stabilize)
    setTimeout(() => {
        cleanupOldData(); // This cleans database records and processed photos (only for deletion requests)
        cleanupUploadsFolder(); // This cleans raw uploads separately
    }, CLEANUP_CONFIG.INITIAL_CLEANUP_DELAY); // Wait 30 seconds after startup
    
    // Then run both cleanups every 6 hours for production
    setInterval(() => {
        cleanupOldData(); // Database + processed photos (only for deletion requests)
        cleanupUploadsFolder(); // Raw uploads only
    }, CLEANUP_CONFIG.CLEANUP_CHECK_INTERVAL); // Check every 6 hours for production
    
    console.log('✅ Both database and uploads folder cleanup systems are active');
    console.log('📝 Database cleanup: Only processes records where delete_after_7_days = 1');
}

// Manual cleanup trigger function
function triggerManualCleanup() {
    console.log('🔄 Manual cleanup triggered');
    cleanupOldData();
    cleanupUploadsFolder();
}

// Get cleanup status information
function getCleanupStatus() {
    const nextCleanup = new Date(Date.now() + CLEANUP_CONFIG.CLEANUP_CHECK_INTERVAL);
    
    return {
        cleanupInterval: `${CLEANUP_CONFIG.CLEANUP_INTERVAL_MS/1000} seconds`,
        nextScheduledCleanup: nextCleanup.toISOString(),
        description: 'Database records and processed photos are automatically deleted ONLY for users who requested deletion (delete_after_7_days = 1). Other records are kept permanently.',
        systems: [
            'Database cleanup: Removes emails and processed photo references ONLY for deletion requests',
            'Outputs folder: Deletes processed photos with RP overlay ONLY for deletion requests', 
            'Uploads folder: Deletes raw uploaded photos (internal storage only)'
        ]
    };
}

module.exports = {
    cleanupOldData,
    cleanupUploadsFolder,
    startCleanupInterval,
    triggerManualCleanup,
    getCleanupStatus,
    forceAdminDataRefresh
};