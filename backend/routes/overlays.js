const express = require('express');
const { db } = require('../services/database');
const { authenticateToken, requireSystemAdmin } = require('../middleware/auth');
const { overlayUpload, handleMulterError } = require('../middleware/upload');
const { addAuditLog } = require('../services/auditLogger');
const { imageProcessor } = require('../services/ImageProcessor');
const { MESSAGES, VALIDATION_CONFIG, DATABASE_CONFIG } = require('../config/constants');

const router = express.Router();

// Get available overlays for kiosk
router.get('/', (req, res) => {
  try {
    db.all('SELECT theme_id as id, display_name as name, desktop_filename, mobile_filename FROM overlays ORDER BY display_order', (err, rows) => {
      if (err) {
        console.error('❌ Error getting overlays from database:', err);
        // Fallback to image processor overlays
        return res.json({
          success: true,
          overlays: imageProcessor.getAvailableOverlays()
        });
      }
      
      if (rows.length === 0) {
        // Fallback if database is empty
        return res.json({
          success: true,
          overlays: imageProcessor.getAvailableOverlays()
        });
      }
      
      res.json({
        success: true,
        overlays: rows
      });
    });
  } catch (error) {
    console.error('❌ Error getting overlays:', error);
    res.status(500).json({ 
      success: false, 
      error: MESSAGES.ERROR.DATABASE_ERROR 
    });
  }
});

// ==================== ADMIN OVERLAY MANAGEMENT ENDPOINTS ====================

// Get all overlays for admin management
router.get('/admin/overlays', authenticateToken, requireSystemAdmin, (req, res) => {
  db.all('SELECT * FROM overlays ORDER BY display_order', (err, rows) => {
    if (err) {
      console.error('❌ Error fetching overlays:', err);
      return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
    }
    res.json({ success: true, overlays: rows });
  });
});

// Add new overlay
router.post('/admin/overlays', authenticateToken, requireSystemAdmin, overlayUpload.fields([
  { name: 'desktop_file', maxCount: 1 },
  { name: 'mobile_file', maxCount: 1 }
]), handleMulterError, async (req, res) => {
  try {
    // Check if both files are uploaded
    if (!req.files || !req.files.desktop_file || !req.files.mobile_file) {
      return res.status(400).json({
        success: false,
        error: 'Both desktop and mobile overlay files are required'
      });
    }

    const { display_name, theme_id } = req.body;

    if (!display_name || !theme_id) {
      return res.status(400).json({
        success: false,
        error: MESSAGES.ERROR.MISSING_REQUIRED_FIELDS
      });
    }

    // Validate theme_id format (lowercase, no spaces)
    if (!VALIDATION_CONFIG.THEME_ID_REGEX.test(theme_id)) {
      return res.status(400).json({
        success: false,
        error: 'Theme ID must contain only lowercase letters and numbers, no spaces'
      });
    }

    // Check current overlay count
    db.get('SELECT COUNT(*) as count FROM overlays', (err, result) => {
      if (err) {
        console.error('❌ Error counting overlays:', err);
        return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
      }

      if (result.count >= DATABASE_CONFIG.MAX_OVERLAYS) {
        return res.status(400).json({ 
          success: false, 
          error: `Maximum ${DATABASE_CONFIG.MAX_OVERLAYS} overlays allowed. Please delete an existing overlay first.` 
        });
      }

      // Generate filenames based on theme_id
      const desktop_filename = `${theme_id}ThemeDesktop.png`;
      const mobile_filename = `${theme_id}ThemeMobile.png`;

      // Get the highest display order
      db.get('SELECT MAX(display_order) as max_order FROM overlays', (err, orderResult) => {
        if (err) {
          console.error('❌ Error getting max display order:', err);
          return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
        }

        const display_order = (orderResult.max_order || 0) + 1;

        // Insert into database
        db.run(
          `INSERT INTO overlays (display_name, theme_id, desktop_filename, mobile_filename, display_order) 
           VALUES (?, ?, ?, ?, ?)`,
          [display_name, theme_id, desktop_filename, mobile_filename, display_order],
          function(err) {
            if (err) {
              if (err.code === 'SQLITE_CONSTRAINT') {
                return res.status(400).json({ 
                  success: false, 
                  error: MESSAGES.ERROR.THEME_ID_EXISTS 
                });
              }
              console.error('❌ Error creating overlay:', err);
              return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
            }

            // Refresh the image processor overlays
            imageProcessor.refreshOverlays();

            // Add audit log for overlay creation
            addAuditLog('system', `Overlay created: ${display_name}`, req.user.username, {
              overlayId: theme_id,
              displayName: display_name,
              createdBy: req.user.username
            });

            res.json({ 
              success: true, 
              message: MESSAGES.SUCCESS.OVERLAY_CREATED,
              overlayId: this.lastID
            });
          }
        );
      });
    });

  } catch (error) {
    console.error('❌ Error creating overlay:', error);
    res.status(500).json({ 
      success: false, 
      error: 'Failed to create overlay: ' + error.message 
    });
  }
});

// Update overlay (display name and order only)
router.put('/admin/overlays/:id', authenticateToken, requireSystemAdmin, express.json(), (req, res) => {
  const overlayId = req.params.id;
  const { display_name, display_order } = req.body;

  if (!display_name) {
    return res.status(400).json({ 
      success: false, 
      error: MESSAGES.ERROR.MISSING_REQUIRED_FIELDS 
    });
  }

  db.run(
    'UPDATE overlays SET display_name = ?, display_order = ? WHERE id = ?',
    [display_name, display_order || 0, overlayId],
    function(err) {
      if (err) {
        console.error('❌ Error updating overlay:', err);
        return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
      }

      if (this.changes === 0) {
        return res.status(404).json({ success: false, error: MESSAGES.ERROR.OVERLAY_NOT_FOUND });
      }

      // Refresh the image processor overlays
      imageProcessor.refreshOverlays();

      // Add audit log for overlay update
      addAuditLog('system', `Overlay updated: ${display_name}`, req.user.username, {
        overlayId: overlayId,
        displayName: display_name,
        displayOrder: display_order,
        updatedBy: req.user.username
      });

      res.json({ 
        success: true, 
        message: MESSAGES.SUCCESS.OVERLAY_UPDATED
      });
    }
  );
});

// Delete overlay
router.delete('/admin/overlays/:id', authenticateToken, requireSystemAdmin, (req, res) => {
  const overlayId = req.params.id;

  // First get overlay details for file deletion
  db.get('SELECT * FROM overlays WHERE id = ?', [overlayId], (err, overlay) => {
    if (err) {
      console.error('❌ Error finding overlay:', err);
      return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
    }

    if (!overlay) {
      return res.status(404).json({ success: false, error: MESSAGES.ERROR.OVERLAY_NOT_FOUND });
    }

    // Delete the overlay from database
    db.run('DELETE FROM overlays WHERE id = ?', [overlayId], function(err) {
      if (err) {
        console.error('❌ Error deleting overlay:', err);
        return res.status(500).json({ success: false, error: MESSAGES.ERROR.DATABASE_ERROR });
      }

      if (this.changes === 0) {
        return res.status(404).json({ success: false, error: MESSAGES.ERROR.OVERLAY_NOT_FOUND });
      }

      // Delete the overlay files
      const desktopPath = require('path').join(imageProcessor.desktopOverlaysDir, overlay.desktop_filename);
      const mobilePath = require('path').join(imageProcessor.mobileOverlaysDir, overlay.mobile_filename);

      let filesDeleted = 0;
      const totalFiles = 2;

      const checkCompletion = () => {
        filesDeleted++;
        if (filesDeleted === totalFiles) {
          // Refresh the image processor overlays
          imageProcessor.refreshOverlays();

          // Add audit log for overlay deletion
          addAuditLog('system', `Overlay deleted: ${overlay.display_name}`, req.user.username, {
            overlayId: overlay.theme_id,
            displayName: overlay.display_name,
            deletedBy: req.user.username
          });

          res.json({ 
            success: true, 
            message: MESSAGES.SUCCESS.OVERLAY_DELETED
          });
        }
      };

      // Delete desktop file
      if (require('fs').existsSync(desktopPath)) {
        require('fs').unlink(desktopPath, (err) => {
          if (err) {
            console.error('❌ Error deleting desktop overlay file:', desktopPath, err);
          } else {
            console.log('✅ Deleted desktop overlay file:', desktopPath);
          }
          checkCompletion();
        });
      } else {
        console.log('ℹ️ Desktop overlay file not found (may already be deleted):', desktopPath);
        checkCompletion();
      }

      // Delete mobile file
      if (require('fs').existsSync(mobilePath)) {
        require('fs').unlink(mobilePath, (err) => {
          if (err) {
            console.error('❌ Error deleting mobile overlay file:', mobilePath, err);
          } else {
            console.log('✅ Deleted mobile overlay file:', mobilePath);
          }
          checkCompletion();
        });
      } else {
        console.log('ℹ️ Mobile overlay file not found (may already be deleted):', mobilePath);
        checkCompletion();
      }
    });
  });
});

module.exports = router;