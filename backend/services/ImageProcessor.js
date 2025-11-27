const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { db } = require('./database');
const { IMAGE_PROCESSING_CONFIG, SERVER_CONFIG } = require('../config/constants');

class ImageProcessor {
  constructor() {
    this.backendDir = SERVER_CONFIG.BACKEND_DIR;
    this.outputDir = IMAGE_PROCESSING_CONFIG.OUTPUT_DIR;
    this.uploadsDir = IMAGE_PROCESSING_CONFIG.UPLOADS_DIR;
    this.desktopOverlaysDir = IMAGE_PROCESSING_CONFIG.DESKTOP_OVERLAYS_DIR;
    this.mobileOverlaysDir = IMAGE_PROCESSING_CONFIG.MOBILE_OVERLAYS_DIR;
    
    // Define available overlays mapping - will be populated from database
    this.availableOverlays = [];
    
    // Device-specific configurations
    this.deviceConfigs = IMAGE_PROCESSING_CONFIG.DEVICE_CONFIGS;
    
    this.ensureDirectories();
    this.loadOverlaysFromDatabase();
  }

  ensureDirectories() {
    [this.outputDir, this.uploadsDir, this.desktopOverlaysDir, this.mobileOverlaysDir].forEach(dir => {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
        console.log(`✅ Created directory: ${dir}`);
      }
    });
  }

  // Load overlays from database instead of hardcoding
  loadOverlaysFromDatabase() {
    db.all('SELECT * FROM overlays ORDER BY display_order', (err, rows) => {
      if (err) {
        console.error('❌ Error loading overlays from database:', err);
        // Fallback to hardcoded overlays
        this.availableOverlays = this.getHardcodedOverlays();
      } else if (rows.length > 0) {
        this.availableOverlays = rows.map(row => ({
          id: row.theme_id,
          name: row.display_name,
          desktopFilename: row.desktop_filename,
          mobileFilename: row.mobile_filename,
          displayOrder: row.display_order
        }));
        console.log(`✅ Loaded ${this.availableOverlays.length} overlays from database`);
      } else {
        // Fallback to hardcoded overlays if database is empty
        this.availableOverlays = this.getHardcodedOverlays();
        console.log('✅ Loaded hardcoded overlays (database empty)');
      }
      
      this.checkOverlayFiles();
    });
  }

  // Fallback to hardcoded overlays if database is empty
  getHardcodedOverlays() {
    return IMAGE_PROCESSING_CONFIG.DEFAULT_OVERLAYS.map(overlay => ({
      id: overlay.id,
      name: overlay.name,
      desktopFilename: overlay.desktopFilename,
      mobileFilename: overlay.mobileFilename,
      displayOrder: overlay.display_order
    }));
  }

  checkOverlayFiles() {
    console.log('🔍 Checking overlay files...');
    
    this.availableOverlays.forEach(overlay => {
      const desktopPath = path.join(this.desktopOverlaysDir, overlay.desktopFilename);
      const mobilePath = path.join(this.mobileOverlaysDir, overlay.mobileFilename);
      
      if (!fs.existsSync(desktopPath)) {
        console.warn(`⚠️ Desktop overlay file not found: ${desktopPath}`);
      } else {
        console.log(`✅ Desktop overlay found: ${overlay.desktopFilename}`);
      }
      
      if (!fs.existsSync(mobilePath)) {
        console.warn(`⚠️ Mobile overlay file not found: ${mobilePath}`);
      } else {
        console.log(`✅ Mobile overlay found: ${overlay.mobileFilename}`);
      }
    });
  }

  // Detect device type based on user agent or explicit parameter
  detectDeviceType(req) {
    // Check if device type is explicitly provided
    if (req.body.deviceType) {
      return req.body.deviceType; // 'desktop' or 'mobile'
    }
    
    // Fallback to user agent detection
    const userAgent = req.headers['user-agent'] || '';
    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent);
    
    return isMobile ? 'mobile' : 'desktop';
  }

  // Updated processUserPhoto method with device detection
  async processUserPhoto(photoBuffer, userName = '', uniqueId = '', selectedOverlay = 'cute', deviceType = 'desktop') {
    try {
      const finalUniqueId = uniqueId || `${Date.now()}-${Math.round(Math.random() * 1E9)}`;
      const outputFilename = `memory-${finalUniqueId}.jpg`;
      const outputPath = path.join(this.outputDir, outputFilename);

      console.log('🖼️ Processing photo for user:', userName, 'with ID:', finalUniqueId, 'Overlay:', selectedOverlay, 'Device:', deviceType);

      // Get device configuration
      const deviceConfig = this.deviceConfigs[deviceType] || this.deviceConfigs.desktop;
      
      // Find the selected overlay
      const selectedOverlayObj = this.availableOverlays.find(overlay => overlay.id === selectedOverlay) || this.availableOverlays[0];
      
      // Get the appropriate overlay file based on device type
      const overlayFilename = deviceType === 'mobile' ? selectedOverlayObj.mobileFilename : selectedOverlayObj.desktopFilename;
      const overlayDir = deviceType === 'mobile' ? this.mobileOverlaysDir : this.desktopOverlaysDir;
      const overlayPath = path.join(overlayDir, overlayFilename);
      
      const overlayExists = fs.existsSync(overlayPath);
      
      if (!overlayExists) {
        console.warn('⚠️ Selected overlay file missing, using fallback processing');
        return await this.fallbackProcessing(photoBuffer, outputPath, outputFilename, finalUniqueId);
      }

      const originalMetadata = await sharp(photoBuffer).metadata();
      console.log('📐 Original photo dimensions:', originalMetadata.width, 'x', originalMetadata.height);

      // NEW PROCESSING: Resize photo to cutout size and place behind overlay
      const resizedPhotoBuffer = await sharp(photoBuffer)
        .resize(deviceConfig.photoSize.width, deviceConfig.photoSize.height, {
          fit: 'cover',
          position: 'center'
        })
        .jpeg({ quality: 90 })
        .toBuffer();

      // Create canvas with overlay size and composite photo behind overlay at cutout position
      const compositeResult = await sharp({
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
      .toFile(outputPath);

      console.log('✅ Photo processed successfully with overlay:', selectedOverlayObj.name, 'for device:', deviceType);
      console.log('📐 Final composite size:', deviceConfig.overlaySize.width, 'x', deviceConfig.overlaySize.height);
      console.log('📍 Photo positioned at:', deviceConfig.photoPosition.x, 'x', deviceConfig.photoPosition.y);

      return {
        success: true,
        outputPath: outputPath,
        relativePath: `/assets/outputs/${outputFilename}`,
        message: `Photo processed with ${selectedOverlayObj.name} for ${deviceType}!`,
        overlayUsed: selectedOverlayObj.name,
        deviceType: deviceType,
        originalWidth: originalMetadata.width,
        originalHeight: originalMetadata.height,
        compositeWidth: deviceConfig.overlaySize.width,
        compositeHeight: deviceConfig.overlaySize.height
      };

    } catch (error) {
      console.error('❌ Error processing photo:', error);
      
      const finalUniqueId = uniqueId || `${Date.now()}-${Math.round(Math.random() * 1E9)}`;
      const outputFilename = `memory-${finalUniqueId}.jpg`;
      const outputPath = path.join(this.outputDir, outputFilename);
      
      return await this.fallbackProcessing(photoBuffer, outputPath, outputFilename, finalUniqueId);
    }
  }

  async fallbackProcessing(photoBuffer, outputPath, outputFilename, uniqueId = '') {
    try {
      console.log('🔄 Using fallback photo processing for ID:', uniqueId);
      
      await sharp(photoBuffer)
        .jpeg({ quality: 90 })
        .toFile(outputPath);
        
      const metadata = await sharp(photoBuffer).metadata();
      
      return {
        success: true,
        outputPath: outputPath,
        relativePath: `/assets/outputs/${outputFilename}`,
        message: 'Photo saved (fallback processing)',
        originalWidth: metadata.width,
        originalHeight: metadata.height
      };
    } catch (fallbackError) {
      console.error('❌ Fallback processing also failed:', fallbackError);
      return {
        success: false,
        error: 'Failed to process photo: ' + fallbackError.message
      };
    }
  }

  // Add method to get available overlays
  getAvailableOverlays() {
    return this.availableOverlays;
  }

  // Refresh overlays from database
  refreshOverlays() {
    this.loadOverlaysFromDatabase();
  }

  // Get overlay by ID
  getOverlayById(overlayId) {
    return this.availableOverlays.find(overlay => overlay.id === overlayId);
  }

  // Check if overlay exists
  overlayExists(overlayId) {
    return this.availableOverlays.some(overlay => overlay.id === overlayId);
  }

  // Validate overlay files exist
  validateOverlayFiles(overlayId) {
    const overlay = this.getOverlayById(overlayId);
    if (!overlay) return false;

    const desktopPath = path.join(this.desktopOverlaysDir, overlay.desktopFilename);
    const mobilePath = path.join(this.mobileOverlaysDir, overlay.mobileFilename);

    return fs.existsSync(desktopPath) && fs.existsSync(mobilePath);
  }

  // Get device configuration
  getDeviceConfig(deviceType) {
    return this.deviceConfigs[deviceType] || this.deviceConfigs.desktop;
  }

  // Get output directory info
  getOutputInfo() {
    return {
      outputDir: this.outputDir,
      uploadsDir: this.uploadsDir,
      desktopOverlaysDir: this.desktopOverlaysDir,
      mobileOverlaysDir: this.mobileOverlaysDir,
      availableOverlaysCount: this.availableOverlays.length
    };
  }

  // Clean up temporary files (optional utility method)
  async cleanupTemporaryFiles(maxAgeHours = 24) {
    try {
      const cutoffTime = Date.now() - (maxAgeHours * 60 * 60 * 1000);
      let filesDeleted = 0;

      const files = fs.readdirSync(this.uploadsDir);
      
      for (const file of files) {
        if (file.startsWith('upload-') && file.endsWith('.jpg')) {
          const filePath = path.join(this.uploadsDir, file);
          const stats = fs.statSync(filePath);
          
          if (stats.birthtime.getTime() < cutoffTime) {
            fs.unlinkSync(filePath);
            filesDeleted++;
            console.log(`✅ Deleted temporary file: ${file}`);
          }
        }
      }

      console.log(`✅ Cleaned up ${filesDeleted} temporary files older than ${maxAgeHours} hours`);
      return filesDeleted;
    } catch (error) {
      console.error('❌ Error cleaning up temporary files:', error);
      return 0;
    }
  }
}

// Create and export a singleton instance
const imageProcessor = new ImageProcessor();

module.exports = {
  ImageProcessor,
  imageProcessor
};