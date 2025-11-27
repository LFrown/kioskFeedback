/**
 * Modal Manager for Admin Panel
 * Handles all modal operations and state management
 */

class ModalManager {
    constructor() {
        this.modals = new Map();
        this.currentModal = null;
        this.init();
    }

    init() {
        this.setupEventListeners();
        this.registerModals();
    }

    setupEventListeners() {
        // Close modal when clicking outside
        document.addEventListener('click', (e) => {
            if (e.target.classList.contains('modal')) {
                this.closeCurrentModal();
            }
        });

        // Close modal with Escape key
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.currentModal) {
                this.closeCurrentModal();
            }
        });

        // Handle modal form submissions
        document.addEventListener('submit', (e) => {
            const form = e.target;
            if (form.closest('.modal')) {
                e.preventDefault();
                this.handleFormSubmit(form);
            }
        });
    }

    registerModals() {
        // Register all modal elements
        const modalIds = [
            'editModal', 'passwordModal', 'userModal', 
            'overlayModal', 'editOverlayModal', 'photoModal', 'downloadModal'
        ];

        modalIds.forEach(modalId => {
            const modal = document.getElementById(modalId);
            if (modal) {
                this.modals.set(modalId, modal);
                
                // Register close buttons
                const closeBtn = modal.querySelector('.close');
                if (closeBtn) {
                    closeBtn.addEventListener('click', () => this.closeModal(modalId));
                }
            }
        });
    }

    // Generic modal methods
    showModal(modalId) {
        const modal = this.modals.get(modalId);
        if (modal) {
            // Close current modal if open
            if (this.currentModal && this.currentModal !== modal) {
                this.closeModal(this.currentModal.id);
            }

            modal.style.display = 'flex';
            this.currentModal = modal;

            // Focus first input if any
            setTimeout(() => {
                const firstInput = modal.querySelector('input, select, textarea');
                if (firstInput) firstInput.focus();
            }, 100);

            // Emit event
            this.emitEvent('modal:opened', { modalId });
        }
    }

    closeModal(modalId) {
        const modal = this.modals.get(modalId);
        if (modal) {
            modal.style.display = 'none';
            
            if (this.currentModal === modal) {
                this.currentModal = null;
            }

            // Reset form if exists
            const form = modal.querySelector('form');
            if (form) form.reset();

            // Emit event
            this.emitEvent('modal:closed', { modalId });
        }
    }

    closeCurrentModal() {
        if (this.currentModal) {
            this.closeModal(this.currentModal.id);
        }
    }

    // Specific modal methods
    showEditModal(recordId, name, email, rating, feedback, pledge) {
        document.getElementById('editRecordId').value = recordId;
        document.getElementById('editName').value = name;
        document.getElementById('editEmail').value = email || 'N/A';
        document.getElementById('editRating').value = rating;
        document.getElementById('editFeedback').value = feedback || '';
        document.getElementById('editPledge').value = pledge || '';
        
        this.showModal('editModal');
    }

    showPasswordModal(userId, actionType, customTitle = null, customMessage = null) {
        const titleMap = {
            'email': '🔒 Verify Identity to View Email',
            'photo': '🔒 Verify Identity to View Photo'
        };

        const messageMap = {
            'email': 'For security reasons, you need to verify your identity to view the full email address.',
            'photo': 'For security reasons, you need to verify your identity to view the user photo.'
        };

        document.getElementById('passwordModalTitle').textContent = 
            customTitle || titleMap[actionType] || '🔒 Verify Identity';
        document.getElementById('passwordModalMessage').textContent = 
            customMessage || messageMap[actionType] || 'For security reasons, you need to verify your identity.';
        
        // Store action context
        document.getElementById('passwordModal').dataset.userId = userId;
        document.getElementById('passwordModal').dataset.actionType = actionType;
        
        document.getElementById('adminPassword').value = '';
        this.showModal('passwordModal');
    }

    showDownloadModal(downloadType) {
        const titleMap = {
            'excel': '🔒 Verify Identity to Download Excel Data',
            'photos': '🔒 Verify Identity to Download Photos'
        };

        const messageMap = {
            'excel': 'For security reasons, you need to verify your identity to download all feedback data including actual email addresses.',
            'photos': 'For security reasons, you need to verify your identity to download all user photos as a ZIP file.'
        };

        document.getElementById('downloadModalTitle').textContent = titleMap[downloadType];
        document.getElementById('downloadModalMessage').textContent = messageMap[downloadType];
        document.getElementById('downloadSubmitBtn').textContent = 
            `Verify & Download ${downloadType === 'excel' ? 'Excel' : 'Photos'}`;
        
        document.getElementById('downloadModal').dataset.downloadType = downloadType;
        document.getElementById('downloadPassword').value = '';
        
        this.showModal('downloadModal');
    }

    showPhotoModal(photoUrl, userInfo = null) {
        const photoDisplay = document.getElementById('photoDisplay');
        const photoLoading = document.getElementById('photoLoading');
        const photoError = document.getElementById('photoError');
        const photoInfo = document.getElementById('photoInfo');

        // Reset display
        photoDisplay.style.display = 'none';
        photoError.style.display = 'none';
        photoLoading.style.display = 'block';
        photoInfo.style.display = 'none';

        this.showModal('photoModal');

        // Set photo source
        photoDisplay.onload = () => {
            photoLoading.style.display = 'none';
            photoDisplay.style.display = 'block';

            // Show photo info if available
            if (userInfo) {
                document.getElementById('photoUserName').textContent = userInfo.name || 'Unknown';
                document.getElementById('photoDate').textContent = userInfo.feedback_date ? 
                    new Date(userInfo.feedback_date).toLocaleString() : 'Unknown';
                document.getElementById('photoViewedBy').textContent = 
                    window.adminApp?.currentUser?.username || 'Admin';
                photoInfo.style.display = 'block';
            }
        };

        photoDisplay.onerror = () => {
            photoLoading.style.display = 'none';
            photoError.textContent = 'Failed to load photo. The image may have been deleted or is unavailable.';
            photoError.style.display = 'block';
        };

        photoDisplay.src = photoUrl;
    }

    showUserModal(mode = 'add', userData = null) {
        if (mode === 'add') {
            document.getElementById('userModalTitle').textContent = '👥 Add New Admin User';
            document.getElementById('userSubmitBtn').textContent = 'Add User';
            document.getElementById('deleteUserBtn').style.display = 'none';
            document.getElementById('userPassword').required = true;
            document.getElementById('userPassword').placeholder = '';
            document.getElementById('userForm').reset();
            document.getElementById('userId').value = '';
            document.getElementById('userDepartment').value = 'IT';
            document.getElementById('userStatus').value = '1';
            document.getElementById('userRole').value = 'it_staff';
        } else if (mode === 'edit' && userData) {
            document.getElementById('userModalTitle').textContent = '✏️ Edit Admin User';
            document.getElementById('userSubmitBtn').textContent = 'Update User';
            document.getElementById('deleteUserBtn').style.display = 'block';
            document.getElementById('userPassword').required = false;
            document.getElementById('userPassword').placeholder = 'Leave blank to keep current password';
            
            document.getElementById('userId').value = userData.id;
            document.getElementById('userUsername').value = userData.username;
            document.getElementById('userFullName').value = userData.full_name || '';
            document.getElementById('userRole').value = userData.role;
            document.getElementById('userDepartment').value = userData.department || '';
            document.getElementById('userStatus').value = userData.is_active ? '1' : '0';
        }

        this.showModal('userModal');
    }

    showOverlayModal(mode = 'add', overlayData = null) {
        if (mode === 'add') {
            document.getElementById('overlayModalTitle').textContent = '🎨 Add New Overlay';
            document.getElementById('overlaySubmitBtn').textContent = 'Add Overlay';
            document.getElementById('deleteOverlayBtn').style.display = 'none';
            document.getElementById('overlayForm').reset();
            document.getElementById('overlayId').value = '';
        } else if (mode === 'edit' && overlayData) {
            document.getElementById('overlayModalTitle').textContent = '✏️ Edit Overlay';
            document.getElementById('overlaySubmitBtn').textContent = 'Update Overlay';
            document.getElementById('deleteOverlayBtn').style.display = 'block';
            
            document.getElementById('overlayId').value = overlayData.id;
            document.getElementById('overlayDisplayName').value = overlayData.display_name;
            document.getElementById('overlayThemeId').value = overlayData.theme_id;
            // Note: File inputs can't be pre-filled for security reasons
        }

        this.showModal('overlayModal');
    }

    showEditOverlayModal(overlayData) {
        document.getElementById('editOverlayDisplayName').value = overlayData.display_name;
        document.getElementById('editOverlayDisplayOrder').value = overlayData.display_order;
        document.getElementById('editOverlayId').value = overlayData.id;
        
        this.showModal('editOverlayModal');
    }

    // Form handling
    handleFormSubmit(form) {
        const modal = form.closest('.modal');
        const modalId = modal.id;

        // Emit form submission event
        const formData = new FormData(form);
        const submitEvent = this.emitEvent('modal:formSubmit', { 
            modalId, 
            formData,
            form 
        });

        // Prevent default if event was cancelled
        if (submitEvent.defaultPrevented) {
            return;
        }

        // Handle specific modal forms
        switch (modalId) {
            case 'editModal':
                window.adminApp?.feedbackTab?.updateRecord();
                break;
            case 'passwordModal':
                window.adminApp?.verifyPasswordAndAccess();
                break;
            case 'downloadModal':
                window.adminApp?.verifyPasswordAndDownload();
                break;
            case 'userModal':
                window.adminApp?.usersTab?.saveUser();
                break;
            case 'overlayModal':
                window.adminApp?.overlaysTab?.saveOverlay();
                break;
            case 'editOverlayModal':
                window.adminApp?.overlaysTab?.updateOverlayDetails();
                break;
        }
    }

    // Utility methods
    showLoading(modalId, show = true) {
        const modal = this.modals.get(modalId);
        if (modal) {
            const submitBtn = modal.querySelector('button[type="submit"]');
            if (submitBtn) {
                if (show) {
                    submitBtn.disabled = true;
                    submitBtn.innerHTML = '<span class="loading-spinner"></span> Processing...';
                } else {
                    submitBtn.disabled = false;
                    // Restore original text - you might want to store this
                    const originalText = submitBtn.dataset.originalText || 'Submit';
                    submitBtn.textContent = originalText;
                }
            }
        }
    }

    showMessage(modalId, message, type = 'info') {
        const modal = this.modals.get(modalId);
        if (modal) {
            // Remove existing message
            const existingMsg = modal.querySelector('.modal-message');
            if (existingMsg) existingMsg.remove();

            // Create new message
            const messageDiv = document.createElement('div');
            messageDiv.className = `modal-message alert alert-${type}`;
            messageDiv.textContent = message;
            
            modal.querySelector('.modal-content').insertBefore(
                messageDiv, 
                modal.querySelector('.modal-content').firstChild
            );

            // Auto-remove after 5 seconds
            setTimeout(() => {
                if (messageDiv.parentNode) {
                    messageDiv.remove();
                }
            }, 5000);
        }
    }

    // Event system
    on(event, callback) {
        document.addEventListener(`modal:${event}`, callback);
    }

    off(event, callback) {
        document.removeEventListener(`modal:${event}`, callback);
    }

    emitEvent(event, detail) {
        const customEvent = new CustomEvent(`modal:${event}`, { detail });
        return document.dispatchEvent(customEvent);
    }

    // Getters
    getCurrentModal() {
        return this.currentModal;
    }

    isModalOpen(modalId = null) {
        if (modalId) {
            const modal = this.modals.get(modalId);
            return modal && modal.style.display === 'flex';
        }
        return this.currentModal !== null;
    }
}

// Create and export a singleton instance
const modalManager = new ModalManager();
export default modalManager;