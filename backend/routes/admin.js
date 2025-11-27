const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../services/database');
const { authenticateToken, requireSystemAdmin, requireAdmin, verifyAdminPassword, adminLogin } = require('../middleware/auth');
const { addAuditLog } = require('../services/auditLogger');
const { encryptEmail, decryptEmail, maskEmail } = require('../services/encryption');
const { MESSAGES, ADMIN_CONFIG } = require('../config/constants');

const router = express.Router();

// Admin Login
router.post('/login', adminLogin);

// Admin Stats
router.get('/stats', authenticateToken, (req, res) => {
  const queries = {
    totalVisitors: 'SELECT COUNT(DISTINCT id) as count FROM users',
    todayVisitors: `SELECT COUNT(DISTINCT id) as count FROM users WHERE date(last_visit) = date('now')`,
    totalFeedback: 'SELECT COUNT(*) as count FROM feedback',
    avgRating: 'SELECT AVG(rating) as avg FROM feedback WHERE rating > 0',
    photoConsent: 'SELECT COUNT(*) as count FROM feedback WHERE consent_given = 1 AND photo_path IS NOT NULL',
    deletionRequests: 'SELECT COUNT(*) as count FROM feedback WHERE delete_after_7_days = 1'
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
            results.deletionRequestRate = Math.round((results.deletionRequests / totalRow.total) * 100);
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

// Get feedback data for admin
router.get('/feedback-data', authenticateToken, (req, res) => {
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
      console.error('❌ Error fetching feedback data:', err);
      return res.status(500).json({ error: MESSAGES.ERROR.DATABASE_ERROR });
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
        data_retention: row.delete_after_7_days ? 'Delete after 7 days' : 'Permanent',
        email: undefined // Don't send encrypted email to frontend
      };
    });
    
    res.json(processedRows);
  });
});

// Update feedback record
router.put('/update-feedback/:id', authenticateToken, express.json(), (req, res) => {
    const recordId = req.params.id;
    const { name, rating, feedback, pledge } = req.body;

    if (req.user.role !== 'system_admin' && req.user.role !== 'it_admin') {
        return res.status(403).json({ 
            success: false, 
            error: MESSAGES.ERROR.FORBIDDEN 
        });
    }

    if (!name || !name.trim()) {
        return res.status(400).json({ success: false, error: 'Name is required' });
    }

    db.get('SELECT user_id FROM feedback WHERE id = ?', [recordId], (err, feedbackRow) => {
        if (err) {
            console.error('❌ Error finding feedback record:', err);
            return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
        }

        if (!feedbackRow) {
            return res.status(404).json({ success: false, error: MESSAGES.ERROR.RECORD_NOT_FOUND });
        }

        const userId = feedbackRow.user_id;

        // Update user table - ONLY update name, keep existing email
        db.run(
            'UPDATE users SET name = ? WHERE id = ?',
            [name.trim(), userId],
            function(err) {
                if (err) {
                    console.error('❌ Error updating user:', err);
                    return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
                }

                db.run(
                    `UPDATE feedback SET rating = ?, feedback_text = ?, pledge_text = ? 
                     WHERE id = ?`,
                    [rating, feedback || '', pledge || '', recordId],
                    function(err) {
                        if (err) {
                            console.error('❌ Error updating feedback:', err);
                            return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
                        }

                        // Add audit log for feedback update
                        addAuditLog('feedback', `Feedback record updated by ${req.user.username}`, req.user.username, {
                            feedbackId: recordId,
                            userId: userId,
                            changes: { name, rating, feedback, pledge }
                        });

                        res.json({ 
                            success: true, 
                            message: MESSAGES.SUCCESS.RECORD_UPDATED 
                        });
                    }
                );
            }
        );
    });
});

// Delete feedback record
router.delete('/delete-feedback/:id', authenticateToken, (req, res) => {
    const recordId = req.params.id;

    if (req.user.role !== 'system_admin' && req.user.role !== 'it_admin') {
        return res.status(403).json({ 
            success: false, 
            error: MESSAGES.ERROR.FORBIDDEN 
        });
    }

    db.get('SELECT user_id FROM feedback WHERE id = ?', [recordId], (err, feedbackRow) => {
        if (err) {
            console.error('❌ Error finding feedback record:', err);
            return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
        }

        if (!feedbackRow) {
            return res.status(404).json({ success: false, error: MESSAGES.ERROR.RECORD_NOT_FOUND });
        }

        const userId = feedbackRow.user_id;

        db.get('SELECT COUNT(*) as count FROM feedback WHERE user_id = ?', [userId], (err, countRow) => {
            if (err) {
                console.error('❌ Error counting user feedback:', err);
                return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
            }

            db.run('DELETE FROM feedback WHERE id = ?', [recordId], function(err) {
                if (err) {
                    console.error('❌ Error deleting feedback:', err);
                    return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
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
                            message: MESSAGES.SUCCESS.RECORD_DELETED 
                        });
                    });
                } else {
                    res.json({ 
                        success: true, 
                        message: MESSAGES.SUCCESS.RECORD_DELETED 
                    });
                }
            });
        });
    });
});

// Email decryption endpoint
router.post('/decrypt-email/:userId', authenticateToken, requireSystemAdmin, verifyAdminPassword, (req, res) => {
    const targetUserId = req.params.userId;

    // Get user's encrypted email
    db.get('SELECT email FROM users WHERE id = ?', [targetUserId], (err, user) => {
        if (err) {
            console.error('❌ Error fetching user email:', err);
            return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
        }

        if (!user || !user.email) {
            return res.status(404).json({ 
                success: false, 
                error: MESSAGES.ERROR.EMAIL_NOT_FOUND 
            });
        }

        // Decrypt the email
        const decryptedEmail = decryptEmail(user.email);
        if (!decryptedEmail) {
            return res.status(500).json({ 
                success: false, 
                error: MESSAGES.ERROR.EMAIL_DECRYPTION_FAILED 
            });
        }

        // Log the decryption action
        require('../middleware/auth').logEmailDecryption(req.user.id, targetUserId, req);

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

// Photo viewing endpoint with password verification
router.post('/view-photo/:userId', authenticateToken, requireSystemAdmin, verifyAdminPassword, (req, res) => {
    const targetUserId = req.params.userId;

    // Get user's photo information
    db.get(`
        SELECT u.name, f.photo_path, f.created_at as feedback_date 
        FROM users u 
        JOIN feedback f ON u.id = f.user_id 
        WHERE u.id = ? AND f.photo_path IS NOT NULL AND f.photo_path != ''
    `, [targetUserId], (err, result) => {
        if (err) {
            console.error('❌ Error fetching user photo:', err);
            return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
        }

        if (!result || !result.photo_path) {
            return res.status(404).json({ 
                success: false, 
                error: MESSAGES.ERROR.PHOTO_NOT_FOUND 
            });
        }

        // Log the photo viewing action
        require('../middleware/auth').logEmailDecryption(req.user.id, targetUserId, req);

        // Add audit log for photo viewing
        addAuditLog('photo', `Photo viewed by ${req.user.username} for user ${result.name}`, req.user.username, {
            targetUserId: targetUserId,
            adminUserId: req.user.id,
            userName: result.name,
            photoPath: result.photo_path
        });

        res.json({
            success: true,
            photoUrl: result.photo_path,
            userInfo: {
                name: result.name,
                feedback_date: result.feedback_date
            }
        });
    });
});

// Get all admin users (system_admin only)
router.get('/users', authenticateToken, requireSystemAdmin, (req, res) => {
    db.all('SELECT * FROM admin_users ORDER BY created_at DESC', [], (err, rows) => {
        if (err) {
            console.error('❌ Error fetching admin users:', err);
            return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
        }
        res.json(rows);
    });
});

// Create new admin user (system_admin only)
router.post('/users', authenticateToken, requireSystemAdmin, express.json(), (req, res) => {
    const { username, password, full_name, role, department, is_active } = req.body;

    if (!username || !password || !full_name || !role) {
        return res.status(400).json({ success: false, error: MESSAGES.ERROR.MISSING_REQUIRED_FIELDS });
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
                    return res.status(400).json({ success: false, error: MESSAGES.ERROR.USER_EXISTS });
                }
                console.error('❌ Error creating admin user:', err);
                return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
            }

            // Add audit log for user creation
            addAuditLog('system', `Admin user created by ${req.user.username}`, req.user.username, {
                newUser: username,
                role: role,
                createdBy: req.user.username
            });

            res.json({ 
                success: true, 
                message: MESSAGES.SUCCESS.USER_CREATED,
                userId: this.lastID
            });
        }
    );
});

// Update admin user (system_admin only)
router.put('/users/:id', authenticateToken, requireSystemAdmin, express.json(), (req, res) => {
    const userId = req.params.id;
    const { username, password, full_name, role, department, is_active } = req.body;

    if (!username || !full_name || !role) {
        return res.status(400).json({ success: false, error: MESSAGES.ERROR.MISSING_REQUIRED_FIELDS });
    }

    if (parseInt(userId) === req.user.id && (role !== req.user.role || is_active === false)) {
        return res.status(400).json({ 
            success: false, 
            error: MESSAGES.ERROR.CANNOT_MODIFY_SELF 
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
                return res.status(400).json({ success: false, error: MESSAGES.ERROR.USER_EXISTS });
            }
            console.error('❌ Error updating admin user:', err);
            return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
        }

        if (this.changes === 0) {
            return res.status(404).json({ success: false, error: MESSAGES.ERROR.USER_NOT_FOUND });
        }

        // Add audit log for user update
        addAuditLog('system', `Admin user updated by ${req.user.username}`, req.user.username, {
            updatedUser: username,
            role: role,
            updatedBy: req.user.username
        });

        res.json({ 
            success: true, 
            message: MESSAGES.SUCCESS.USER_UPDATED
        });
    });
});

// Delete admin user (system_admin only)
router.delete('/users/:id', authenticateToken, requireSystemAdmin, (req, res) => {
    const userId = req.params.id;

    if (parseInt(userId) === req.user.id) {
        return res.status(400).json({ 
            success: false, 
            error: MESSAGES.ERROR.CANNOT_DELETE_SELF 
        });
    }

    db.get('SELECT username FROM admin_users WHERE id = ?', [userId], (err, user) => {
        if (err) {
            console.error('❌ Error finding user:', err);
            return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
        }

        if (!user) {
            return res.status(404).json({ success: false, error: MESSAGES.ERROR.USER_NOT_FOUND });
        }

        db.run('DELETE FROM admin_users WHERE id = ?', [userId], function(err) {
            if (err) {
                console.error('❌ Error deleting admin user:', err);
                return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
            }

            if (this.changes === 0) {
                return res.status(404).json({ success: false, error: MESSAGES.ERROR.USER_NOT_FOUND });
            }

            // Add audit log for user deletion
            addAuditLog('system', `Admin user deleted by ${req.user.username}`, req.user.username, {
                deletedUser: user.username,
                deletedBy: req.user.username
            });

            res.json({ 
                success: true, 
                message: MESSAGES.SUCCESS.USER_DELETED
            });
        });
    });
});

module.exports = router;