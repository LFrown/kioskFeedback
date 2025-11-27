const crypto = require('crypto');
const { ENCRYPTION_CONFIG } = require('../config/constants');

console.log('🔐 Encryption configured successfully');
console.log('🔐 Key length:', ENCRYPTION_CONFIG.ENCRYPTION_KEY.length); // Should show 32

// Encryption function
function encryptEmail(email) {
    if (!email || email.trim() === '') return null;
    
    try {
        // Ensure the key is exactly 32 bytes
        const keyBuffer = Buffer.from(ENCRYPTION_CONFIG.ENCRYPTION_KEY);
        if (keyBuffer.length !== 32) {
            console.error('❌ Invalid key length:', keyBuffer.length);
            return null;
        }
        
        const iv = crypto.randomBytes(ENCRYPTION_CONFIG.IV_LENGTH);
        const cipher = crypto.createCipheriv(ENCRYPTION_CONFIG.ALGORITHM, keyBuffer, iv);
        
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
        
        const keyBuffer = Buffer.from(ENCRYPTION_CONFIG.ENCRYPTION_KEY);
        const iv = Buffer.from(parts[0], 'hex');
        const encryptedText = parts[1];
        
        const decipher = crypto.createDecipheriv(ENCRYPTION_CONFIG.ALGORITHM, keyBuffer, iv);
        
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

// Validate encryption key
function validateEncryptionKey() {
    const keyBuffer = Buffer.from(ENCRYPTION_CONFIG.ENCRYPTION_KEY);
    
    if (keyBuffer.length !== 32) {
        console.error('❌ Invalid encryption key length:', keyBuffer.length);
        console.error('❌ Key must be exactly 32 bytes (256 bits) for AES-256');
        return false;
    }
    
    console.log('✅ Encryption key validation passed');
    console.log('✅ Key length:', keyBuffer.length, 'bytes');
    return true;
}

// Test encryption/decryption (for debugging)
function testEncryption() {
    console.log('🧪 Testing encryption/decryption...');
    
    const testEmail = 'test@example.com';
    const encrypted = encryptEmail(testEmail);
    
    if (!encrypted) {
        console.error('❌ Encryption test failed');
        return false;
    }
    
    console.log('✅ Email encrypted:', encrypted.substring(0, 20) + '...');
    
    const decrypted = decryptEmail(encrypted);
    
    if (decrypted !== testEmail) {
        console.error('❌ Decryption test failed');
        console.error('❌ Expected:', testEmail);
        console.error('❌ Got:', decrypted);
        return false;
    }
    
    console.log('✅ Email decrypted:', decrypted);
    console.log('✅ Masked email:', maskEmail(decrypted));
    console.log('✅ All encryption tests passed!');
    return true;
}

// Generate a new encryption key (for development/testing)
function generateEncryptionKey() {
    try {
        const key = crypto.randomBytes(32).toString('hex');
        console.log('🔑 Generated new encryption key:');
        console.log('ENCRYPTION_KEY: ' + key);
        console.log('⚠️  WARNING: This will break existing encrypted data!');
        console.log('⚠️  Only use for new installations or data migration.');
        return key;
    } catch (error) {
        console.error('❌ Error generating encryption key:', error);
        return null;
    }
}

// Check if encrypted data can be decrypted (for data validation)
function validateEncryptedData(encryptedData) {
    if (!encryptedData) return false;
    
    try {
        const decrypted = decryptEmail(encryptedData);
        return decrypted !== null && decrypted.includes('@');
    } catch (error) {
        return false;
    }
}

// Batch decrypt emails (for admin/data migration purposes)
function batchDecryptEmails(encryptedEmails) {
    if (!Array.isArray(encryptedEmails)) {
        console.error('❌ batchDecryptEmails requires an array');
        return [];
    }
    
    const results = [];
    let successCount = 0;
    let failureCount = 0;
    
    encryptedEmails.forEach((encryptedEmail, index) => {
        try {
            const decrypted = decryptEmail(encryptedEmail);
            if (decrypted) {
                results.push({
                    original: encryptedEmail,
                    decrypted: decrypted,
                    masked: maskEmail(decrypted),
                    success: true
                });
                successCount++;
            } else {
                results.push({
                    original: encryptedEmail,
                    decrypted: null,
                    masked: 'N/A',
                    success: false,
                    error: 'Decryption failed'
                });
                failureCount++;
            }
        } catch (error) {
            results.push({
                original: encryptedEmail,
                decrypted: null,
                masked: 'N/A',
                success: false,
                error: error.message
            });
            failureCount++;
        }
    });
    
    console.log(`🔐 Batch decryption completed: ${successCount} successful, ${failureCount} failed`);
    return {
        results: results,
        summary: {
            total: encryptedEmails.length,
            successful: successCount,
            failed: failureCount,
            successRate: (successCount / encryptedEmails.length * 100).toFixed(1) + '%'
        }
    };
}

module.exports = {
    encryptEmail,
    decryptEmail,
    maskEmail,
    validateEncryptionKey,
    testEncryption,
    generateEncryptionKey,
    validateEncryptedData,
    batchDecryptEmails
};