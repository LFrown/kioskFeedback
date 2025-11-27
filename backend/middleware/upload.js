const multer = require('multer');
const path = require('path');
const { UPLOAD_CONFIG } = require('../config/constants');

// Configure multer for user photo uploads
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadsDir = path.join(__dirname, '..', 'assets', 'uploads');
    const fs = require('fs');
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }
    cb(null, uploadsDir);
  },
  filename: function (req, file, cb) {
    const timestamp = Date.now();
    const randomNum = Math.round(Math.random() * 1E9);
    const uniqueId = `${timestamp}-${randomNum}`;
    
    req.fileUniqueId = uniqueId;
    
    cb(null, `upload-${uniqueId}.jpg`);
  }
});

const upload = multer({ 
  storage: storage,
  limits: { fileSize: UPLOAD_CONFIG.MAX_FILE_SIZE },
  fileFilter: function (req, file, cb) {
    // Check if file is an image
    if (UPLOAD_CONFIG.ALLOWED_MIME_TYPES.PHOTOS.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'), false);
    }
  }
});

// Configure multer for overlay file uploads
const overlayStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    const fileType = file.fieldname === 'desktop_file' ? 'DesktopOverlay' : 'MobileOverlay';
    const uploadDir = path.join(__dirname, '..', 'assets', 'backgrounds', fileType);
    const fs = require('fs');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const themeId = req.body.theme_id;
    const fileType = file.fieldname === 'desktop_file' ? 'Desktop' : 'Mobile';
    const filename = `${themeId}Theme${fileType}.png`;
    cb(null, filename);
  }
});

const overlayUpload = multer({ 
  storage: overlayStorage,
  limits: { fileSize: UPLOAD_CONFIG.MAX_OVERLAY_FILE_SIZE },
  fileFilter: function (req, file, cb) {
    // Check if file is PNG
    if (file.mimetype === 'image/png') {
      cb(null, true);
    } else {
      cb(new Error('Only PNG files are allowed'), false);
    }
  }
});

// Multer error handling middleware
function handleMulterError(error, req, res, next) {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        success: false,
        error: `File too large. Maximum size is ${UPLOAD_CONFIG.MAX_FILE_SIZE / 1024 / 1024}MB`
      });
    }
    return res.status(400).json({
      success: false,
      error: `Upload error: ${error.message}`
    });
  } else if (error) {
    return res.status(400).json({
      success: false,
      error: error.message
    });
  }
  next();
}

module.exports = {
  upload,
  overlayUpload,
  handleMulterError
};