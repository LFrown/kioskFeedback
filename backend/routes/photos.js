const express = require('express');
const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');
const { upload, handleMulterError } = require('../middleware/upload');
const { imageProcessor } = require('../services/ImageProcessor');
const { addAuditLog } = require('../services/auditLogger');
const { getLocalIP } = require('../utils/network');
const { MESSAGES, SERVER_CONFIG } = require('../config/constants');

const router = express.Router();

// Photo upload endpoint with device detection
router.post('/upload-photo', upload.single('photo'), handleMulterError, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ 
        success: false, 
        error: MESSAGES.ERROR.FILE_UPLOAD_ERROR 
      });
    }

    console.log('📸 Processing photo upload for user:', req.body.userName || 'unknown');
    const selectedOverlay = req.body.overlay || 'cute';
    
    // Detect device type
    const deviceType = imageProcessor.detectDeviceType(req);
    console.log('📱 Detected device type:', deviceType);

    const photoBuffer = fs.readFileSync(req.file.path);
    const result = await imageProcessor.processUserPhoto(photoBuffer, req.body.userName, req.fileUniqueId, selectedOverlay, deviceType);

    if (result.success) {
      console.log('✅ Photo processed successfully with ID:', req.fileUniqueId);
      
      addAuditLog('photo', `Photo uploaded for user: ${req.body.userName || 'unknown'}`, req.body.userName || 'unknown', {
        photoId: req.fileUniqueId,
        deviceType: deviceType,
        dimensions: result.dimensions || 'unknown',
        fileName: req.file.filename,
        compositePath: result.relativePath,
        overlayUsed: result.overlayUsed
      });

      res.json({
        success: true,
        message: result.message || MESSAGES.SUCCESS.PHOTO_PROCESSED,
        compositeImage: result.relativePath,
        uploadedFile: `/assets/uploads/${req.file.filename}`,
        uniqueId: req.fileUniqueId,
        overlayUsed: result.overlayUsed,
        deviceType: deviceType
      });
    } else {
      addAuditLog('error', `Photo processing failed for user: ${req.body.userName || 'unknown'}`, req.body.userName || 'unknown', {
        photoId: req.fileUniqueId,
        error: result.error,
        fileName: req.file.filename
      });

      res.status(500).json({ 
        success: false, 
        error: result.error 
      });
    }

  } catch (error) {
    console.error('❌ Error processing photo:', error);
    
    addAuditLog('error', `Photo upload failed for user: ${req.body.userName || 'unknown'}`, req.body.userName || 'unknown', {
      error: error.message,
      fileName: req.file ? req.file.filename : 'unknown'
    });

    res.status(500).json({ 
      success: false, 
      error: MESSAGES.ERROR.PHOTO_PROCESSING_ERROR 
    });
  }
});

// Temporary photo processing endpoint with device detection
router.post('/process-photo-temporary', upload.single('photo'), handleMulterError, async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ 
                success: false, 
                error: MESSAGES.ERROR.FILE_UPLOAD_ERROR 
            });
        }

        console.log('🔄 Processing photo temporarily for user:', req.body.userName || 'unknown');
        const selectedOverlay = req.body.overlay || 'cute';
        
        // Detect device type
        const deviceType = imageProcessor.detectDeviceType(req);
        console.log('📱 Detected device type for temporary processing:', deviceType);

        const photoBuffer = fs.readFileSync(req.file.path);
        const result = await processPhotoTemporary(photoBuffer, selectedOverlay, deviceType);

        fs.unlinkSync(req.file.path);

        if (result.success) {
            res.json({
                success: true,
                temporaryUrl: result.dataUrl,
                message: result.message,
                overlayUsed: result.overlayUsed,
                deviceType: deviceType
            });
        } else {
            res.status(500).json({ 
                success: false, 
                error: result.error 
            });
        }

    } catch (error) {
        console.error('❌ Error processing temporary photo:', error);
        res.status(500).json({ 
            success: false, 
            error: MESSAGES.ERROR.PHOTO_PROCESSING_ERROR 
        });
    }
});

// QR Code generation
router.get('/qrcode', async (req, res) => {
  try {
    const localIP = getLocalIP();
    
    // Use HTTPS for QR code (required for camera access on mobile)
    const httpsUrl = `https://${localIP}:${SERVER_CONFIG.PORT}`;
    
    console.log(`📱 Generating QR Code for: ${httpsUrl} (HTTPS - Port ${SERVER_CONFIG.PORT})`);
    console.log(`🌐 Server IP detected: ${localIP}`);
    console.log(`📸 Using HTTPS for mobile camera compatibility`);
    
    const qrCodeData = await QRCode.toDataURL(httpsUrl);
    res.json({ 
      qrCode: qrCodeData,
      httpsUrl: httpsUrl,
      serverIp: localIP,
      message: 'Using HTTPS for mobile camera access'
    });
  } catch (error) {
    console.error('❌ QR code generation failed:', error);
    res.status(500).json({ error: 'QR code generation failed' });
  }
});

// Temporary photo processing function with device detection
async function processPhotoTemporary(photoBuffer, selectedOverlay = 'cute', deviceType = 'desktop') {
  try {
    console.log('🖼️ Processing photo temporarily with overlay:', selectedOverlay, 'for device:', deviceType);

    const sharp = require('sharp');
    const originalMetadata = await sharp(photoBuffer).metadata();
    console.log('📐 Original photo dimensions:', originalMetadata.width, 'x', originalMetadata.height);

    // Get device configuration
    const deviceConfig = imageProcessor.deviceConfigs[deviceType] || imageProcessor.deviceConfigs.desktop;
    
    // Find the selected overlay
    const selectedOverlayObj = imageProcessor.availableOverlays.find(overlay => overlay.id === selectedOverlay) || imageProcessor.availableOverlays[0];
    
    // Get the appropriate overlay file based on device type
    const overlayFilename = deviceType === 'mobile' ? selectedOverlayObj.mobileFilename : selectedOverlayObj.desktopFilename;
    const overlayDir = deviceType === 'mobile' ? imageProcessor.mobileOverlaysDir : imageProcessor.desktopOverlaysDir;
    const overlayPath = path.join(overlayDir, overlayFilename);
    
    const overlayExists = fs.existsSync(overlayPath);
    
    if (!overlayExists) {
      console.warn('⚠️ Selected overlay file missing, using fallback processing');
      return await fallbackTemporaryProcessing(photoBuffer);
    }

    // NEW PROCESSING: Resize photo to cutout size and place behind overlay
    const resizedPhotoBuffer = await sharp(photoBuffer)
      .resize(deviceConfig.photoSize.width, deviceConfig.photoSize.height, {
        fit: 'cover',
        position: 'center'
      })
      .jpeg({ quality: 90 })
      .toBuffer();

    // Create canvas with overlay size and composite photo behind overlay at cutout position
    const processedBuffer = await sharp({
      create: {
        width: deviceConfig.overlaySize.width,
        height: deviceConfig.overlaySize.height,
        channels: 3,
        background: '#ffffff'
      }
    })
    .composite([
      {
        input: resizedPhotoBuffer,
        top: deviceConfig.photoPosition.y,
        left: deviceConfig.photoPosition.x
      },
      {
        input: overlayPath,
        blend: 'over'
      }
    ])
    .jpeg({ quality: 95 })
    .toBuffer();

    const dataUrl = `data:image/jpeg;base64,${processedBuffer.toString('base64')}`;

    console.log('✅ Photo processed temporarily with overlay:', selectedOverlayObj.name, 'for device:', deviceType);
    console.log('📐 Final composite size:', deviceConfig.overlaySize.width, 'x', deviceConfig.overlaySize.height);
    console.log('📍 Photo positioned at:', deviceConfig.photoPosition.x, 'x', deviceConfig.photoPosition.y);

    return {
      success: true,
      dataUrl: dataUrl,
      message: `Photo processed with ${selectedOverlayObj.name} for ${deviceType}!`,
      overlayUsed: selectedOverlayObj.name,
      deviceType: deviceType,
      originalWidth: originalMetadata.width,
      originalHeight: originalMetadata.height,
      compositeWidth: deviceConfig.overlaySize.width,
      compositeHeight: deviceConfig.overlaySize.height
    };

  } catch (error) {
    console.error('❌ Error processing temporary photo:', error);
    
    return await fallbackTemporaryProcessing(photoBuffer);
  }
}

// Fallback temporary processing
async function fallbackTemporaryProcessing(photoBuffer) {
  try {
    console.log('🔄 Using fallback temporary photo processing...');
    
    const sharp = require('sharp');
    const processedBuffer = await sharp(photoBuffer)
      .jpeg({ quality: 90 })
      .toBuffer();
      
    const metadata = await sharp(photoBuffer).metadata();
    
    const dataUrl = `data:image/jpeg;base64,${processedBuffer.toString('base64')}`;
    
    return {
      success: true,
      dataUrl: dataUrl,
      message: 'Photo processed (fallback - temporary)',
      originalWidth: metadata.width,
      originalHeight: metadata.height
    };
  } catch (fallbackError) {
    console.error('❌ Fallback temporary processing also failed:', fallbackError);
    return {
      success: false,
      error: MESSAGES.ERROR.PHOTO_PROCESSING_ERROR
    };
  }
}

module.exports = router;