const path = require('path');

// Server Configuration
const SERVER_CONFIG = {
    PORT: 3000,
    HTTP_PORT: 3001,
    BACKEND_DIR: __dirname,
    PROJECT_ROOT: path.join(__dirname, '..', '..'),
    ASSETS_DIR: path.join(__dirname, '..', 'assets')
};

// Encryption Configuration
const ENCRYPTION_CONFIG = {
    ENCRYPTION_KEY: '12345678901234567890123456789012',
    ALGORITHM: 'aes-256-cbc',
    IV_LENGTH: 16
};

// Cleanup Configuration
const CLEANUP_CONFIG = {
    CLEANUP_INTERVAL_MS: 7 * 24 * 60 * 60 * 1000, // 7 days
    CLEANUP_CHECK_INTERVAL: 6 * 60 * 60 * 1000, // 6 hours
    INITIAL_CLEANUP_DELAY: 30000, // 30 seconds after startup
    MAX_AUDIT_LOGS: 1000
};

// Database Configuration
const DATABASE_CONFIG = {
    DB_PATH: path.join(SERVER_CONFIG.PROJECT_ROOT, 'feedback.db'),
    MAX_OVERLAYS: 6
};

// File Upload Configuration
const UPLOAD_CONFIG = {
    MAX_FILE_SIZE: 10 * 1024 * 1024, // 10MB
    MAX_OVERLAY_FILE_SIZE: 5 * 1024 * 1024, // 5MB
    ALLOWED_MIME_TYPES: {
        PHOTOS: ['image/jpeg', 'image/jpg', 'image/png'],
        OVERLAYS: ['image/png']
    }
};

// Image Processing Configuration
const IMAGE_PROCESSING_CONFIG = {
    OUTPUT_DIR: path.join(SERVER_CONFIG.ASSETS_DIR, 'outputs'),
    UPLOADS_DIR: path.join(SERVER_CONFIG.ASSETS_DIR, 'uploads'),
    DESKTOP_OVERLAYS_DIR: path.join(SERVER_CONFIG.ASSETS_DIR, 'backgrounds', 'DesktopOverlay'),
    MOBILE_OVERLAYS_DIR: path.join(SERVER_CONFIG.ASSETS_DIR, 'backgrounds', 'MobileOverlay'),
    
    // Device-specific configurations
    DEVICE_CONFIGS: {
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
    },
    
    // Default overlays (fallback if database is empty)
    DEFAULT_OVERLAYS: [
        { id: 'cute', name: 'Cute Theme', desktopFilename: 'CuteThemeDesktop.png', mobileFilename: 'CuteThemeMobile.png', display_order: 1 },
        { id: 'energy', name: 'Energy Theme', desktopFilename: 'EnergyThemeDesktop.png', mobileFilename: 'EnergyThemeMobile.png', display_order: 2 },
        { id: 'nature', name: 'Nature Theme', desktopFilename: 'NatureThemeDesktop.png', mobileFilename: 'NatureThemeMobile.png', display_order: 3 },
        { id: 'ocean', name: 'Ocean Theme', desktopFilename: 'OceanThemeDesktop.png', mobileFilename: 'OceanThemeMobile.png', display_order: 4 },
        { id: 'recycle', name: 'Recycle Theme', desktopFilename: 'RecycleThemeDesktop.png', mobileFilename: 'RecycleThemeMobile.png', display_order: 5 },
        { id: 'tech', name: 'Tech Theme', desktopFilename: 'TechThemeDesktop.png', mobileFilename: 'TechThemeMobile.png', display_order: 6 }
    ]
};

// Admin User Configuration
const ADMIN_CONFIG = {
    DEFAULT_USERS: [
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
    ],
    
    ROLES: {
        SYSTEM_ADMIN: 'system_admin',
        IT_ADMIN: 'it_admin',
        IT_STAFF: 'it_staff'
    },
    
    PERMISSIONS: {
        SYSTEM_ADMIN: ['all'],
        IT_ADMIN: ['view_feedback', 'edit_feedback', 'delete_feedback', 'view_stats'],
        IT_STAFF: ['view_feedback', 'view_stats']
    }
};

// Validation Configuration
const VALIDATION_CONFIG = {
    NAME_REGEX: /^[a-zA-Z0-9\s\-'.]{1,50}$/,
    EMAIL_REGEX: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    THEME_ID_REGEX: /^[a-z0-9]+$/,
    MIN_PASSWORD_LENGTH: 6
};

// Audit Log Types
const AUDIT_LOG_TYPES = {
    SYSTEM: 'system',
    FEEDBACK: 'feedback',
    PHOTO: 'photo',
    EMAIL: 'email',
    EXPORT: 'export',
    ERROR: 'error',
    LOGIN: 'login'
};

// Response Messages
const MESSAGES = {
    SUCCESS: {
        FEEDBACK_SUBMITTED: 'Feedback submitted successfully',
        PHOTO_PROCESSED: 'Photo processed successfully',
        OVERLAY_CREATED: 'Overlay created successfully',
        OVERLAY_UPDATED: 'Overlay updated successfully',
        OVERLAY_DELETED: 'Overlay deleted successfully',
        USER_CREATED: 'User created successfully',
        USER_UPDATED: 'User updated successfully',
        USER_DELETED: 'User deleted successfully',
        RECORD_UPDATED: 'Record updated successfully',
        RECORD_DELETED: 'Record deleted successfully',
        CLEANUP_STARTED: 'Cleanup process started'
    },
    ERROR: {
        DATABASE_ERROR: 'Database error',
        UNAUTHORIZED: 'Authentication required',
        FORBIDDEN: 'Insufficient permissions',
        INVALID_CREDENTIALS: 'Invalid username or password',
        INVALID_TOKEN: 'Invalid token',
        USER_NOT_FOUND: 'User not found',
        RECORD_NOT_FOUND: 'Record not found',
        FILE_NOT_FOUND: 'File not found',
        EMAIL_NOT_FOUND: 'Email not found',
        PHOTO_NOT_FOUND: 'Photo not found',
        OVERLAY_NOT_FOUND: 'Overlay not found',
        INVALID_EMAIL: 'Please enter a valid email address',
        INVALID_NAME: 'Please enter a valid name',
        INVALID_PASSWORD: 'Invalid password',
        MISSING_REQUIRED_FIELDS: 'Required fields are missing',
        FILE_UPLOAD_ERROR: 'File upload failed',
        PHOTO_PROCESSING_ERROR: 'Photo processing failed',
        EMAIL_DECRYPTION_FAILED: 'Failed to decrypt email',
        MAX_OVERLAYS_REACHED: 'Maximum overlays limit reached',
        THEME_ID_EXISTS: 'Theme ID already exists',
        CANNOT_MODIFY_SELF: 'Cannot modify your own account',
        CANNOT_DELETE_SELF: 'Cannot delete your own account',
        CONSENT_REQUIRED: 'Primary consent is required to use this service'
    }
};

// Export all constants
module.exports = {
    SERVER_CONFIG,
    ENCRYPTION_CONFIG,
    CLEANUP_CONFIG,
    DATABASE_CONFIG,
    UPLOAD_CONFIG,
    IMAGE_PROCESSING_CONFIG,
    ADMIN_CONFIG,
    VALIDATION_CONFIG,
    AUDIT_LOG_TYPES,
    MESSAGES
};