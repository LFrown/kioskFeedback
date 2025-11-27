const bcrypt = require('bcryptjs');
const { db } = require('../services/database');
const { MESSAGES } = require('../config/constants');
const { addAuditLog } = require('../services/auditLogger');

// Admin Authentication Middleware
function authenticateToken(req, res, next) {
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: MESSAGES.ERROR.UNAUTHORIZED });
    }
    
    const token = authHeader.replace('Bearer ', '');
    
    try {
        const tokenData = JSON.parse(Buffer.from(token, 'base64').toString());
        
        db.get(
            'SELECT * FROM admin_users WHERE id = ? AND username = ? AND is_active = 1',
            [tokenData.id, tokenData.username],
            (err, adminUser) => {
                if (err || !adminUser) {
                    return res.status(401).json({ error: MESSAGES.ERROR.INVALID_TOKEN });
                }
                
                req.user = adminUser;
                next();
            }
        );
    } catch (error) {
        res.status(401).json({ error: MESSAGES.ERROR.INVALID_TOKEN });
    }
}

// Role-based authorization middleware
function requireRole(allowedRoles) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ error: MESSAGES.ERROR.UNAUTHORIZED });
        }
        
        if (!allowedRoles.includes(req.user.role)) {
            return res.status(403).json({ error: MESSAGES.ERROR.FORBIDDEN });
        }
        
        next();
    };
}

// Specific role checkers
const requireSystemAdmin = requireRole(['system_admin']);
const requireAdmin = requireRole(['system_admin', 'it_admin']);
const requireStaff = requireRole(['system_admin', 'it_admin', 'it_staff']);

// Password verification middleware (for sensitive operations)
function verifyAdminPassword(req, res, next) {
    const { password } = req.body;

    if (!password) {
        return res.status(400).json({ 
            success: false, 
            error: MESSAGES.ERROR.INVALID_PASSWORD 
        });
    }

    // Verify admin password
    const isValidPassword = bcrypt.compareSync(password, req.user.password_hash);
    if (!isValidPassword) {
        return res.status(401).json({ 
            success: false, 
            error: MESSAGES.ERROR.INVALID_PASSWORD 
        });
    }

    next();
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

// Login function (moved from server.js)
function adminLogin(req, res) {
    const { username, password } = req.body;

    if (!username || !password) {
        return res.status(400).json({ 
            success: false, 
            error: MESSAGES.ERROR.MISSING_REQUIRED_FIELDS 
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
                    error: MESSAGES.ERROR.DATABASE_ERROR 
                });
            }

            if (!adminUser) {
                return res.status(401).json({ 
                    success: false, 
                    error: MESSAGES.ERROR.INVALID_CREDENTIALS 
                });
            }

            // Verify password
            const isValidPassword = bcrypt.compareSync(password, adminUser.password_hash);
            if (!isValidPassword) {
                return res.status(401).json({ 
                    success: false, 
                    error: MESSAGES.ERROR.INVALID_CREDENTIALS 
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
            addAuditLog('login', `Admin user logged in: ${username}`, username, {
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
}

module.exports = {
    authenticateToken,
    requireRole,
    requireSystemAdmin,
    requireAdmin,
    requireStaff,
    verifyAdminPassword,
    logEmailDecryption,
    adminLogin
};