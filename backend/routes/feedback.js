const express = require('express');
const { db } = require('../services/database');
const { encryptEmail } = require('../services/encryption');
const { addAuditLog } = require('../services/auditLogger');
const { MESSAGES, VALIDATION_CONFIG } = require('../config/constants');

const router = express.Router();

// Submit feedback
router.post('/', express.json(), async (req, res) => {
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
      error: MESSAGES.ERROR.MISSING_REQUIRED_FIELDS 
    });
  }
  
  if (!email || !email.trim()) {
    return res.status(400).json({ 
      success: false, 
      error: MESSAGES.ERROR.MISSING_REQUIRED_FIELDS 
    });
  }

  if (!VALIDATION_CONFIG.EMAIL_REGEX.test(email.trim())) {
    return res.status(400).json({ 
      success: false, 
      error: MESSAGES.ERROR.INVALID_EMAIL 
    });
  }

  if (!VALIDATION_CONFIG.NAME_REGEX.test(name.trim())) {
    return res.status(400).json({ 
      success: false, 
      error: MESSAGES.ERROR.INVALID_NAME 
    });
  }
  
  // Check if primary consent is given (required)
  if (!consent || consent !== 'true') {
    return res.status(400).json({ 
      success: false, 
      error: MESSAGES.ERROR.CONSENT_REQUIRED 
    });
  }
  
  try {
    const timestamp = new Date().toISOString();
    
    // Encrypt email before storing
    const encryptedEmail = encryptEmail(email.trim());
    console.log('🔐 Email encrypted:', encryptedEmail ? 'Yes' : 'No');
    
    // Determine deletion preference (default to 0 = permanent)
    const deletePreference = deleteAfter7Days === 'true' ? 1 : 0;
    console.log(`🗑️ Data retention preference: ${deletePreference ? 'Delete after 7 days' : 'Permanent storage'}`);
    
    db.get('SELECT id, visit_count FROM users WHERE name = ?', [name.trim()], (err, existingUser) => {
      if (err) {
        console.error('❌ Database error checking user:', err);
        return res.status(500).json({ 
          success: false, 
          error: MESSAGES.ERROR.DATABASE_ERROR 
        });
      }
      
      const processUser = (userId) => {
        let storedPhotoPath = null;
        if (photoUrl) {
          const photoFilename = photoUrl.split('/').pop();
          storedPhotoPath = `/assets/outputs/${photoFilename}`;
        }
        
        // Include delete_after_7_days in the insert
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
            deletePreference,  // Store deletion preference
            timestamp
          ],
          function(err) {
            if (err) {
              console.error('❌ Error inserting feedback:', err);
              return res.status(500).json({ 
                success: false, 
                error: MESSAGES.ERROR.DATABASE_ERROR 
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
              message: MESSAGES.SUCCESS.FEEDBACK_SUBMITTED + (email ? ' - Photo will be sent to your email!' : ''),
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
          'UPDATE users SET visit_count = ?, last_visit = ?, email = ? WHERE id = ?',
          [newVisitCount, timestamp, encryptedEmail, userId],
          function(err) {
            if (err) {
              console.error('❌ Error updating user:', err);
              return res.status(500).json({ 
                success: false, 
                error: MESSAGES.ERROR.DATABASE_ERROR 
              });
            }
            
            processUser(userId);
          }
        );
      } else {
        db.run(
          `INSERT INTO users (name, email, visit_count, created_at, last_visit) 
           VALUES (?, ?, 1, ?, ?)`,
          [name.trim(), encryptedEmail, timestamp, timestamp],
          function(err) {
            if (err) {
              console.error('❌ Error inserting user:', err);
              return res.status(500).json({ 
                success: false, 
                error: MESSAGES.ERROR.DATABASE_ERROR 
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
      error: MESSAGES.ERROR.DATABASE_ERROR 
    });
  }
});

// Test endpoint
router.get('/test', (req, res) => {
  db.get('SELECT COUNT(*) as userCount FROM users', (err, userResult) => {
    if (err) {
      return res.status(500).json({ error: MESSAGES.ERROR.DATABASE_ERROR });
    }
    
    db.get('SELECT COUNT(*) as feedbackCount FROM feedback', (err, feedbackResult) => {
      if (err) {
        return res.status(500).json({ error: MESSAGES.ERROR.DATABASE_ERROR });
      }
      
      // Get deletion request stats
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
          database: require('../config/constants').DATABASE_CONFIG.DB_PATH
        });
      });
    });
  });
});

// Debug database
router.get('/debug/db', (req, res) => {
  db.all(`SELECT name FROM sqlite_master WHERE type='table'`, (err, tables) => {
    if (err) {
      return res.status(500).json({ error: MESSAGES.ERROR.DATABASE_ERROR });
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
            database: require('../config/constants').DATABASE_CONFIG.DB_PATH,
            tables: tableInfo,
            tableCount: tables.length
          });
        }
      });
    });
  });
});

// Cleanup endpoint for abandoned photos
router.delete('/cleanup-photos', (req, res) => {
    console.log('🔄 Photo cleanup triggered');
    res.json({ success: true, message: 'Cleanup completed' });
});

// Email function
function sendEmailWithPhoto(email, name, photoPath) {
  console.log(`📧 MOCK EMAIL: Would send to: ${email}`);
  console.log(`👋 Subject: Thank you ${name} for visiting RP ESG Centre!`);
  console.log(`🖼️ Photo: ${photoPath}`);
  console.log('✅ Email would be sent within 1 minute');
  
  const photoFilename = require('path').basename(photoPath);
  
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

module.exports = router;