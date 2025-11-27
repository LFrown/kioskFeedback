const { db } = require('./database');
const { MESSAGES, CLEANUP_CONFIG } = require('../config/constants');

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
    if (auditLogs.length > CLEANUP_CONFIG.MAX_AUDIT_LOGS) {
        auditLogs = auditLogs.slice(-CLEANUP_CONFIG.MAX_AUDIT_LOGS);
    }
    
    console.log(`📋 AUDIT: [${type}] ${message}${user ? ` - User: ${user}` : ''}`);
    return logEntry;
}

// Initialize with some sample logs if empty
if (auditLogs.length === 0) {
    addAuditLog('system', 'Audit log system initialized');
    addAuditLog('system', 'Server started successfully');
}

// Get all audit logs
function getAuditLogs() {
    return auditLogs;
}

// Get filtered audit logs
function getFilteredLogs(type = null, date = null) {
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
    
    return filteredLogs;
}

// Clear audit logs
function clearAuditLogs(clearedBy = 'system') {
    const logsCleared = auditLogs.length;
    auditLogs = [];
    
    // Add a log entry about the clearing
    addAuditLog('system', `Audit logs cleared by ${clearedBy}`, clearedBy, { 
        logsCleared: logsCleared 
    });
    
    return logsCleared;
}

// Log database audit entry (for email decryption, etc.)
function logDatabaseAudit(adminUserId, action, targetUserId, req) {
    const ipAddress = req.ip || req.connection.remoteAddress;
    const userAgent = req.get('User-Agent') || 'Unknown';
    
    db.run(
        `INSERT INTO audit_logs (admin_user_id, action, target_user_id, ip_address, user_agent) 
         VALUES (?, ?, ?, ?, ?)`,
        [adminUserId, action, targetUserId, ipAddress, userAgent],
        function(err) {
            if (err) {
                console.error('❌ Error logging database audit:', err);
            } else {
                console.log(`✅ Database audit logged: ${action} for admin ${adminUserId}, target ${targetUserId}`);
            }
        }
    );
}

// Get system statistics for audit purposes
function getSystemStats() {
    return new Promise((resolve, reject) => {
        const queries = {
            totalVisitors: 'SELECT COUNT(DISTINCT id) as count FROM users',
            totalFeedback: 'SELECT COUNT(*) as count FROM feedback',
            photoConsent: 'SELECT COUNT(*) as count FROM feedback WHERE consent_given = 1 AND photo_path IS NOT NULL',
            deletionRequests: 'SELECT COUNT(*) as count FROM feedback WHERE delete_after_7_days = 1',
            adminUsers: 'SELECT COUNT(*) as count FROM admin_users WHERE is_active = 1'
        };
        
        const results = {};
        let queriesCompleted = 0;
        
        Object.keys(queries).forEach(key => {
            db.get(queries[key], [], (err, row) => {
                if (err) {
                    console.error(`Error fetching ${key}:`, err);
                    results[key] = 0;
                } else {
                    results[key] = row.count || 0;
                }
                
                queriesCompleted++;
                
                if (queriesCompleted === Object.keys(queries).length) {
                    results.uptime = Math.floor(process.uptime()) + ' seconds';
                    results.memoryUsage = Math.round(process.memoryUsage().heapUsed / 1024 / 1024) + ' MB';
                    results.auditLogCount = auditLogs.length;
                    resolve(results);
                }
            });
        });
    });
}

// Export functions
module.exports = {
    addAuditLog,
    getAuditLogs,
    getFilteredLogs,
    clearAuditLogs,
    logDatabaseAudit,
    getSystemStats,
    auditLogs // Export the array for direct access if needed
};