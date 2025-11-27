const path = require('path');
const { db } = require('../services/database');
const { addAuditLog } = require('../services/auditLogger');
const { MESSAGES } = require('../config/constants');

// Mock email function (replace with actual email service integration)
async function sendEmailWithPhoto(email, name, photoPath) {
  console.log(`📧 MOCK EMAIL: Would send to: ${email}`);
  console.log(`👋 Subject: Thank you ${name} for visiting RP ESG Centre!`);
  console.log(`🖼️ Photo: ${photoPath}`);
  console.log('✅ Email would be sent within 1 minute');
  
  const photoFilename = path.basename(photoPath);
  
  // Update email sent flag in database
  db.run(
    `UPDATE feedback SET email_sent = 1 
     WHERE photo_path LIKE ?`,
    [`%${photoFilename}%`],
    (err) => {
      if (err) {
        console.error('❌ Error updating email_sent flag:', err);
      } else {
        console.log('✅ Email sent flag updated for photo:', photoFilename);
        
        // Add audit log for email
        addAuditLog('email', `Mock email sent to ${email} for user ${name}`, name, {
          email: email,
          photoPath: photoPath,
          photoFilename: photoFilename
        });
      }
    }
  );
  
  return true;
}

// Send welcome email (without photo)
async function sendWelcomeEmail(email, name) {
  console.log(`📧 MOCK WELCOME EMAIL: Would send to: ${email}`);
  console.log(`👋 Subject: Welcome to RP ESG Centre, ${name}!`);
  console.log('📝 Body: Thank you for visiting our ESG Centre and providing your feedback.');
  console.log('✅ Welcome email would be sent');
  
  // Add audit log for welcome email
  addAuditLog('email', `Mock welcome email sent to ${email} for user ${name}`, name, {
    email: email,
    type: 'welcome'
  });
  
  return true;
}

// Send feedback confirmation email
async function sendFeedbackConfirmation(email, name, rating, feedbackText = '') {
  console.log(`📧 MOCK FEEDBACK CONFIRMATION: Would send to: ${email}`);
  console.log(`👋 Subject: Feedback Received - Thank you ${name}!`);
  console.log(`⭐ Rating: ${rating}/5`);
  console.log(`💬 Feedback: ${feedbackText.substring(0, 50)}${feedbackText.length > 50 ? '...' : ''}`);
  console.log('✅ Feedback confirmation email would be sent');
  
  // Add audit log for feedback confirmation
  addAuditLog('email', `Mock feedback confirmation sent to ${email} for user ${name}`, name, {
    email: email,
    rating: rating,
    feedbackLength: feedbackText.length,
    type: 'feedback_confirmation'
  });
  
  return true;
}

// Send data retention confirmation email
async function sendDataRetentionConfirmation(email, name, retentionType) {
  console.log(`📧 MOCK DATA RETENTION CONFIRMATION: Would send to: ${email}`);
  console.log(`👋 Subject: Data Retention Preference Confirmed`);
  console.log(`👤 User: ${name}`);
  console.log(`🗑️ Retention: ${retentionType === 'delete_after_7_days' ? 'Delete after 7 days' : 'Permanent storage'}`);
  console.log('✅ Data retention confirmation email would be sent');
  
  // Add audit log for data retention confirmation
  addAuditLog('email', `Mock data retention confirmation sent to ${email} for user ${name}`, name, {
    email: email,
    retentionType: retentionType,
    type: 'data_retention_confirmation'
  });
  
  return true;
}

// Batch email sending (for admin purposes)
async function sendBatchEmails(emails, subject, message) {
  console.log(`📧 MOCK BATCH EMAIL: Would send to ${emails.length} recipients`);
  console.log(`📫 Recipients: ${emails.join(', ')}`);
  console.log(`📋 Subject: ${subject}`);
  console.log(`💌 Message: ${message.substring(0, 100)}${message.length > 100 ? '...' : ''}`);
  console.log('✅ Batch email would be sent');
  
  // Add audit log for batch email
  addAuditLog('email', `Mock batch email sent to ${emails.length} recipients`, 'system', {
    recipientCount: emails.length,
    subject: subject,
    messageLength: message.length,
    type: 'batch'
  });
  
  return {
    success: true,
    sent: emails.length,
    failed: 0,
    recipients: emails
  };
}

// Get email statistics from database
function getEmailStats() {
  return new Promise((resolve, reject) => {
    const stats = {};
    
    const queries = {
      totalEmails: 'SELECT COUNT(*) as count FROM users WHERE email IS NOT NULL AND email != ""',
      emailsWithPhotos: `SELECT COUNT(DISTINCT u.id) as count 
                        FROM users u 
                        JOIN feedback f ON u.id = f.user_id 
                        WHERE u.email IS NOT NULL AND f.photo_path IS NOT NULL`,
      emailsSent: 'SELECT COUNT(*) as count FROM feedback WHERE email_sent = 1',
      permanentStorage: 'SELECT COUNT(DISTINCT u.id) as count FROM users u JOIN feedback f ON u.id = f.user_id WHERE f.delete_after_7_days = 0 AND u.email IS NOT NULL',
      deletionRequested: 'SELECT COUNT(DISTINCT u.id) as count FROM users u JOIN feedback f ON u.id = f.user_id WHERE f.delete_after_7_days = 1 AND u.email IS NOT NULL'
    };
    
    let completed = 0;
    const total = Object.keys(queries).length;
    
    Object.keys(queries).forEach(key => {
      db.get(queries[key], [], (err, row) => {
        if (err) {
          console.error(`Error getting ${key} stats:`, err);
          stats[key] = 0;
        } else {
          stats[key] = row.count;
        }
        
        completed++;
        if (completed === total) {
          resolve(stats);
        }
      });
    });
  });
}

// Validate email format
function validateEmail(email) {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

// Mask email for display (similar to encryption service but kept here for email-specific use)
function maskEmailForDisplay(email) {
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

// Extract domain from email for analytics
function getEmailDomain(email) {
  if (!email || !email.includes('@')) return null;
  
  try {
    return email.split('@')[1].toLowerCase();
  } catch (error) {
    console.error('❌ Error extracting email domain:', error);
    return null;
  }
}

// Get email domains statistics
function getEmailDomainStats() {
  return new Promise((resolve, reject) => {
    db.all(
      `SELECT 
        LOWER(SUBSTR(email, INSTR(email, '@') + 1)) as domain,
        COUNT(*) as count
       FROM users 
       WHERE email IS NOT NULL AND email != ''
       GROUP BY LOWER(SUBSTR(email, INSTR(email, '@') + 1))
       ORDER BY count DESC`,
      [],
      (err, rows) => {
        if (err) {
          console.error('❌ Error getting email domain stats:', err);
          reject(err);
        } else {
          resolve(rows);
        }
      }
    );
  });
}

// Check if email service is configured (for future real email integration)
function isEmailServiceConfigured() {
  // For now, always return true since we're using mock emails
  // In production, this would check for SMTP configuration, API keys, etc.
  return true;
}

// Get email service status
function getEmailServiceStatus() {
  return {
    configured: isEmailServiceConfigured(),
    service: 'mock', // 'smtp', 'sendgrid', 'mailgun', etc.
    canSendEmails: true,
    dailyLimit: 'unlimited',
    features: ['welcome_emails', 'photo_emails', 'feedback_confirmation', 'batch_emails']
  };
}

module.exports = {
  sendEmailWithPhoto,
  sendWelcomeEmail,
  sendFeedbackConfirmation,
  sendDataRetentionConfirmation,
  sendBatchEmails,
  getEmailStats,
  validateEmail,
  maskEmailForDisplay,
  getEmailDomain,
  getEmailDomainStats,
  isEmailServiceConfigured,
  getEmailServiceStatus
};