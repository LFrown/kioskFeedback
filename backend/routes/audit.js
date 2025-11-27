const express = require('express');
const { authenticateToken, requireSystemAdmin } = require('../middleware/auth');
const { addAuditLog, getAuditLogs, getFilteredLogs, clearAuditLogs } = require('../services/auditLogger');
const { MESSAGES } = require('../config/constants');

const router = express.Router();

// Remove the duplicate addAuditLog function from here - it's now in auditLogger.js

// Get audit logs
router.get('/audit-logs', authenticateToken, requireSystemAdmin, (req, res) => {
    try {
        const logs = getAuditLogs();
        res.json(logs);
    } catch (error) {
        console.error('Error getting audit logs:', error);
        res.status(500).json({ 
            success: false, 
            error: MESSAGES.ERROR.DATABASE_ERROR 
        });
    }
});

// Get detailed logs with filtering
router.get('/detailed-logs', authenticateToken, requireSystemAdmin, (req, res) => {
    try {
        const { type, date } = req.query;
        const filteredLogs = getFilteredLogs(type, date);
        res.json(filteredLogs);
    } catch (error) {
        console.error('Error getting detailed logs:', error);
        res.status(500).json({ 
            success: false, 
            error: MESSAGES.ERROR.DATABASE_ERROR 
        });
    }
});

// Get system info
router.get('/system-info', authenticateToken, requireSystemAdmin, (req, res) => {
    const { db } = require('../services/database');
    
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
            error: MESSAGES.ERROR.DATABASE_ERROR 
        });
    }
});

// Clear audit logs
router.post('/clear-logs', authenticateToken, requireSystemAdmin, (req, res) => {
    try {
        const logsCleared = clearAuditLogs(req.user.username);
        
        res.json({ 
            success: true, 
            message: `Cleared ${logsCleared} log entries` 
        });
    } catch (error) {
        console.error('Error clearing audit logs:', error);
        res.status(500).json({ 
            success: false, 
            error: MESSAGES.ERROR.DATABASE_ERROR 
        });
    }
});

// Cleanup status
router.get('/cleanup-status', authenticateToken, requireSystemAdmin, (req, res) => {
    const { getCleanupStatus } = require('../services/cleanup');
    
    const status = getCleanupStatus();
    res.json({
        success: true,
        ...status
    });
});

// Manual outputs folder cleanup endpoint
router.post('/cleanup-now', authenticateToken, requireSystemAdmin, (req, res) => {
    const { triggerManualCleanup } = require('../services/cleanup');
    
    console.log('🔄 Manual cleanup triggered by:', req.user.username);
    triggerManualCleanup();
    
    res.json({ 
        success: true, 
        message: MESSAGES.SUCCESS.CLEANUP_STARTED 
    });
});

// Manual uploads folder cleanup endpoint
router.post('/cleanup-uploads', authenticateToken, requireSystemAdmin, (req, res) => {
    const { cleanupUploadsFolder } = require('../services/cleanup');
    
    console.log('🔄 Manual uploads folder cleanup triggered by:', req.user.username);
    cleanupUploadsFolder();
    
    res.json({ 
        success: true, 
        message: 'Uploads folder cleanup process started manually' 
    });
});

// Manual yearly reset endpoint
router.post('/reset-tree', authenticateToken, requireSystemAdmin, (req, res) => {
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

// Force delete record ID 22 (temporary endpoint)
router.delete('/force-delete-22', (req, res) => {
    const { db } = require('../services/database');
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

module.exports = {
    router
    // Remove auditLogs and addAuditLog from exports since they're in auditLogger.js now
};