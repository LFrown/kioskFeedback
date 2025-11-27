/**
 * Overlays Tab Management
 * Handles photo overlay themes management
 */

import apiClient from '../components/api.js';
import modalManager from '../components/modals.js';

class OverlaysTab {
    constructor() {
        this.overlaysData = [];
        this.maxOverlays = 6;
        this.isLoading = false;
    }

    init() {
        // Only initialize if user is system admin
        if (!this.hasPermission()) {
            this.showPermissionError();
            return;
        }

        this.setupEventListeners();
        this.loadOverlaysData();
    }

    hasPermission() {
        return window.adminApp?.currentUser?.role === 'system_admin';
    }

    showPermissionError() {
        const errorDiv = document.getElementById('overlaysError');
        if (errorDiv) {
            errorDiv.textContent = 'Access denied. Only System Administrators can manage overlays.';
            errorDiv.style.display = 'block';
        }
        
        // Hide action buttons
        const addBtn = document.getElementById('addOverlayBtn');
        if (addBtn) addBtn.style.display = 'none';
    }

    setupEventListeners() {
        // Refresh button
        const refreshBtn = document.querySelector('#overlays .btn-primary');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', () => this.loadOverlaysData());
        }

        // Add overlay button
        const addBtn = document.getElementById('addOverlayBtn');
        if (addBtn) {
            addBtn.addEventListener('click', () => this.addOverlay());
        }

        // Modal events
        modalManager.on('formSubmit', (e) => {
            if (e.detail.modalId === 'overlayModal') {
                this.handleOverlayFormSubmit(e.detail.form);
            } else if (e.detail.modalId === 'editOverlayModal') {
                this.handleEditOverlayFormSubmit(e.detail.form);
            }
        });

        // File input validation
        this.setupFileValidation();
    }

    setupFileValidation() {
        // This will be used when the overlay modal is opened
        document.addEventListener('modal:opened', (e) => {
            if (e.detail.modalId === 'overlayModal') {
                this.setupOverlayFileInputs();
            }
        });
    }

    setupOverlayFileInputs() {
        const desktopInput = document.getElementById('overlayDesktopFile');
        const mobileInput = document.getElementById('overlayMobileFile');

        [desktopInput, mobileInput].forEach(input => {
            if (input) {
                input.addEventListener('change', (e) => {
                    this.validateFileInput(e.target);
                });
            }
        });
    }

    validateFileInput(input) {
        const file = input.files[0];
        if (!file) return;

        // Check file type
        if (file.type !== 'image/png') {
            this.showFileError(input, 'Only PNG files are allowed');
            return;
        }

        // Check file size (max 5MB)
        if (file.size > 5 * 1024 * 1024) {
            this.showFileError(input, 'File size must be less than 5MB');
            return;
        }

        // Clear any previous errors
        this.clearFileError(input);

        // Preview image if possible
        this.previewImage(input, file);
    }

    showFileError(input, message) {
        // Clear existing error
        this.clearFileError(input);
        
        // Create error element
        const errorDiv = document.createElement('div');
        errorDiv.className = 'file-error';
        errorDiv.style.color = '#e74c3c';
        errorDiv.style.fontSize = '0.8em';
        errorDiv.style.marginTop = '5px';
        errorDiv.textContent = message;
        
        input.parentNode.appendChild(errorDiv);
        input.value = ''; // Clear the invalid file
    }

    clearFileError(input) {
        const existingError = input.parentNode.querySelector('.file-error');
        if (existingError) {
            existingError.remove();
        }
    }

    previewImage(input, file) {
        // Simple preview - you could enhance this to show actual image preview
        console.log('File selected:', file.name, file.size, file.type);
    }

    async loadOverlaysData() {
        if (this.isLoading) return;
        
        this.isLoading = true;
        this.showLoading(true);

        try {
            const result = await apiClient.getOverlays();
            this.overlaysData = result.overlays || [];
            
            this.displayOverlaysData();
            this.updateUIState();
            
            console.log(`✅ Overlays data loaded: ${this.overlaysData.length} overlays`);
            
        } catch (error) {
            console.error('Error loading overlays data:', error);
            this.showError('Failed to load overlays data: ' + error.message);
        } finally {
            this.isLoading = false;
            this.showLoading(false);
        }
    }

    displayOverlaysData() {
        const listDiv = document.getElementById('overlaysList');
        if (!listDiv) return;

        listDiv.innerHTML = '';

        if (this.overlaysData.length === 0) {
            this.showNoData();
            return;
        }

        // Sort by display order
        const sortedOverlays = [...this.overlaysData].sort((a, b) => 
            a.display_order - b.display_order
        );

        sortedOverlays.forEach(overlay => {
            const overlayCard = this.createOverlayCard(overlay);
            listDiv.appendChild(overlayCard);
        });
    }

    createOverlayCard(overlay) {
        const card = document.createElement('div');
        card.className = 'overlay-card';
        card.dataset.overlayId = overlay.id;

        card.innerHTML = `
            <div class="overlay-header">
                <div>
                    <div class="overlay-name">${this.escapeHtml(overlay.display_name)}</div>
                    <div class="overlay-id">ID: ${this.escapeHtml(overlay.theme_id)}</div>
                </div>
                <div style="font-size: 0.9em; color: var(--text-light);">
                    Order: ${overlay.display_order}
                </div>
            </div>
            
            <div class="overlay-files">
                <div class="file-info">
                    <strong>Desktop Version:</strong>
                    <div class="filename">${this.escapeHtml(overlay.desktop_filename)}</div>
                    ${this.createFilePreview(overlay, 'desktop')}
                </div>
                <div class="file-info">
                    <strong>Mobile Version:</strong>
                    <div class="filename">${this.escapeHtml(overlay.mobile_filename)}</div>
                    ${this.createFilePreview(overlay, 'mobile')}
                </div>
            </div>
            
            <div class="overlay-actions">
                <button class="btn-edit" onclick="overlaysTab.editOverlayDetails(
                    ${overlay.id},
                    '${this.escapeHtml(overlay.display_name)}',
                    ${overlay.display_order}
                )">
                    ✏️ Edit Details
                </button>
                <button class="btn btn-danger" onclick="overlaysTab.deleteOverlayConfirm(
                    ${overlay.id},
                    '${this.escapeHtml(overlay.display_name)}'
                )">
                    🗑️ Delete
                </button>
            </div>
        `;

        return card;
    }

    createFilePreview(overlay, type) {
        // In a real implementation, you might want to show actual image previews
        // For now, we'll just show a placeholder
        return `
            <div style="margin-top: 8px; font-size: 0.8em; color: var(--text-light);">
                <i class="fas fa-image"></i> PNG overlay file
            </div>
        `;
    }

    updateUIState() {
        const countSpan = document.getElementById('overlaysCount');
        const warningDiv = document.getElementById('maxOverlayWarning');
        const addBtn = document.getElementById('addOverlayBtn');
        const noDataDiv = document.getElementById('noOverlaysData');
        const listDiv = document.getElementById('overlaysList');

        if (countSpan) {
            countSpan.textContent = `${this.overlaysData.length} overlays`;
        }

        // Show/hide max overlay warning
        if (warningDiv) {
            if (this.overlaysData.length >= this.maxOverlays) {
                warningDiv.style.display = 'block';
                if (addBtn) {
                    addBtn.disabled = true;
                    addBtn.innerHTML = '➕ Add New Overlay (Max Reached)';
                }
            } else {
                warningDiv.style.display = 'none';
                if (addBtn) {
                    addBtn.disabled = false;
                    addBtn.innerHTML = '➕ Add New Overlay';
                }
            }
        }

        // Show/hide no data message
        if (noDataDiv && listDiv) {
            if (this.overlaysData.length === 0) {
                noDataDiv.style.display = 'block';
                listDiv.style.display = 'none';
            } else {
                noDataDiv.style.display = 'none';
                listDiv.style.display = 'block';
            }
        }
    }

    // Public methods for UI interactions
    addOverlay() {
        modalManager.showOverlayModal('add');
    }

    editOverlayDetails(overlayId, displayName, displayOrder) {
        modalManager.showEditOverlayModal({
            id: overlayId,
            display_name: displayName,
            display_order: displayOrder
        });
    }

    async handleOverlayFormSubmit(form) {
        const displayName = document.getElementById('overlayDisplayName').value.trim();
        const themeId = document.getElementById('overlayThemeId').value.trim();
        const desktopFile = document.getElementById('overlayDesktopFile').files[0];
        const mobileFile = document.getElementById('overlayMobileFile').files[0];

        // Validation
        const validation = this.validateOverlayForm(displayName, themeId, desktopFile, mobileFile);
        if (!validation.valid) {
            alert(validation.message);
            return;
        }

        try {
            modalManager.showLoading('overlayModal', true);

            const formData = new FormData();
            formData.append('display_name', displayName);
            formData.append('theme_id', themeId);
            formData.append('desktop_file', desktopFile);
            formData.append('mobile_file', mobileFile);

            const result = await apiClient.createOverlay(formData);
            
            if (result.success) {
                modalManager.showMessage('overlayModal', `✅ Overlay "${displayName}" created successfully!`, 'success');
                setTimeout(() => {
                    modalManager.closeModal('overlayModal');
                    this.loadOverlaysData(); // Refresh data
                }, 1500);
            } else {
                throw new Error(result.error || 'Creation failed');
            }
        } catch (error) {
            console.error('Error creating overlay:', error);
            modalManager.showMessage('overlayModal', '❌ Error creating overlay: ' + error.message, 'error');
        } finally {
            modalManager.showLoading('overlayModal', false);
        }
    }

    async handleEditOverlayFormSubmit(form) {
        const overlayId = document.getElementById('editOverlayId').value;
        const displayName = document.getElementById('editOverlayDisplayName').value.trim();
        const displayOrder = parseInt(document.getElementById('editOverlayDisplayOrder').value);

        // Validation
        if (!displayName) {
            alert('Display name is required');
            return;
        }

        if (displayOrder < 1 || displayOrder > this.maxOverlays) {
            alert(`Display order must be between 1 and ${this.maxOverlays}`);
            return;
        }

        try {
            modalManager.showLoading('editOverlayModal', true);

            const result = await apiClient.updateOverlay(overlayId, {
                display_name: displayName,
                display_order: displayOrder
            });
            
            if (result.success) {
                modalManager.showMessage('editOverlayModal', '✅ Overlay updated successfully!', 'success');
                setTimeout(() => {
                    modalManager.closeModal('editOverlayModal');
                    this.loadOverlaysData(); // Refresh data
                }, 1500);
            } else {
                throw new Error(result.error || 'Update failed');
            }
        } catch (error) {
            console.error('Error updating overlay:', error);
            modalManager.showMessage('editOverlayModal', '❌ Error updating overlay: ' + error.message, 'error');
        } finally {
            modalManager.showLoading('editOverlayModal', false);
        }
    }

    validateOverlayForm(displayName, themeId, desktopFile, mobileFile) {
        if (!displayName) {
            return { valid: false, message: 'Display name is required' };
        }

        if (!themeId) {
            return { valid: false, message: 'Theme ID is required' };
        }

        if (!/^[a-z0-9]+$/.test(themeId)) {
            return { valid: false, message: 'Theme ID must contain only lowercase letters and numbers, no spaces' };
        }

        if (!desktopFile || !mobileFile) {
            return { valid: false, message: 'Both desktop and mobile overlay files are required' };
        }

        if (desktopFile.type !== 'image/png' || mobileFile.type !== 'image/png') {
            return { valid: false, message: 'Both files must be PNG images' };
        }

        return { valid: true };
    }

    deleteOverlayConfirm(overlayId, overlayName) {
        if (!confirm(`⚠️ Are you sure you want to delete overlay "${overlayName}"?\n\nThis will:\n• Remove the overlay from the database\n• Delete both desktop and mobile overlay files\n• This action cannot be undone!`)) {
            return;
        }

        this.deleteOverlay(overlayId);
    }

    async deleteOverlay(overlayId) {
        try {
            const result = await apiClient.deleteOverlay(overlayId);
            
            if (result.success) {
                this.showNotification('✅ Overlay deleted successfully!', 'success');
                this.loadOverlaysData(); // Refresh data
            } else {
                throw new Error(result.error || 'Delete failed');
            }
        } catch (error) {
            console.error('Error deleting overlay:', error);
            this.showNotification('❌ Error deleting overlay: ' + error.message, 'error');
        }
    }

    // Utility methods
    showLoading(show = true) {
        const loadingDiv = document.getElementById('overlaysLoading');
        const refreshBtn = document.querySelector('#overlays .btn-primary');
        
        if (loadingDiv) {
            loadingDiv.style.display = show ? 'block' : 'none';
        }
        
        if (refreshBtn) {
            if (show) {
                refreshBtn.classList.add('btn-refreshing');
                refreshBtn.disabled = true;
            } else {
                refreshBtn.classList.remove('btn-refreshing');
                refreshBtn.disabled = false;
            }
        }
    }

    showError(message) {
        const errorDiv = document.getElementById('overlaysError');
        if (errorDiv) {
            errorDiv.textContent = message;
            errorDiv.style.display = 'block';
        }
        
        this.showNotification(message, 'error');
    }

    showNoData() {
        const listDiv = document.getElementById('overlaysList');
        if (listDiv) {
            listDiv.innerHTML = '';
        }
    }

    showNotification(message, type = 'info') {
        // Use dashboard's notification system if available
        if (window.dashboardTab && window.dashboardTab.showNotification) {
            window.dashboardTab.showNotification(message, type);
        } else {
            alert(message);
        }
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    // Public methods for external access
    refresh() {
        this.loadOverlaysData();
    }

    getOverlays() {
        return [...this.overlaysData];
    }

    canAddMoreOverlays() {
        return this.overlaysData.length < this.maxOverlays;
    }

    // Cleanup
    destroy() {
        console.log('🧹 Overlays tab cleaned up');
    }
}

// Initialize when DOM is ready
let overlaysTab = null;

function initOverlays() {
    if (!overlaysTab) {
        overlaysTab = new OverlaysTab();
        overlaysTab.init();
        
        // Make globally available for other components
        window.overlaysTab = overlaysTab;
    }
    return overlaysTab;
}

// Auto-initialize when script loads
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initOverlays);
} else {
    initOverlays();
}

export default initOverlays;