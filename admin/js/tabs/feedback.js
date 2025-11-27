/**
 * Feedback Tab Management
 * Handles visitor feedback data display and operations
 */

import apiClient from '../components/api.js';
import modalManager from '../components/modals.js';

class FeedbackTab {
    constructor() {
        this.feedbackData = [];
        this.filteredData = [];
        this.currentSort = { field: 'feedback_date', direction: 'desc' };
        this.searchTerm = '';
        this.isLoading = false;
    }

    init() {
        this.setupEventListeners();
        this.loadFeedbackData();
    }

    setupEventListeners() {
        // Search input
        const searchInput = document.getElementById('searchFeedback');
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                this.searchTerm = e.target.value.toLowerCase();
                this.filterAndDisplayData();
            });
        }

        // Refresh button
        const refreshBtn = document.querySelector('#feedback .btn-primary');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', () => this.loadFeedbackData());
        }

        // Download buttons (handled by modal manager)

        // Table header clicks for sorting
        this.setupTableSorting();

        // Modal events
        modalManager.on('formSubmit', (e) => {
            if (e.detail.modalId === 'editModal') {
                this.handleEditFormSubmit(e.detail.form);
            }
        });

        // Custom tab activation event
        document.addEventListener('tab:activated', (e) => {
            if (e.detail.tabName === 'feedback') {
                this.onTabActivated();
            }
        });
    }

    setupTableSorting() {
        const table = document.getElementById('feedbackTable');
        if (!table) return;

        const headers = table.querySelectorAll('th');
        headers.forEach((header, index) => {
            const field = this.getSortField(header.textContent);
            if (field) {
                header.style.cursor = 'pointer';
                header.title = `Click to sort by ${header.textContent}`;
                
                header.addEventListener('click', () => {
                    this.sortData(field);
                });
            }
        });
    }

    getSortField(headerText) {
        const fieldMap = {
            'Name': 'name',
            'Email': 'email_masked',
            'Visits': 'visit_count',
            'Rating': 'rating',
            'Feedback': 'feedback_text',
            'Pledge': 'pledge_text',
            'Date': 'feedback_date'
        };
        return fieldMap[headerText.trim()];
    }

    async loadFeedbackData() {
        if (this.isLoading) return;
        
        this.isLoading = true;
        this.showLoading(true);

        try {
            const data = await apiClient.getFeedbackData();
            this.feedbackData = data;
            this.filteredData = [...data];
            
            this.displayFeedbackData();
            this.updateUIState();
            
            console.log(`✅ Feedback data loaded: ${data.length} records`);
            
        } catch (error) {
            console.error('Error loading feedback data:', error);
            this.showError('Failed to load feedback data: ' + error.message);
        } finally {
            this.isLoading = false;
            this.showLoading(false);
        }
    }

    displayFeedbackData() {
        const tbody = document.getElementById('feedbackTableBody');
        if (!tbody) return;

        tbody.innerHTML = '';

        if (this.filteredData.length === 0) {
            this.showNoData();
            return;
        }

        this.filteredData.forEach(item => {
            const row = this.createTableRow(item);
            tbody.appendChild(row);
        });
    }

    createTableRow(item) {
        const row = document.createElement('tr');
        const canEdit = window.adminApp?.currentUser?.role && 
                       ['system_admin', 'it_admin'].includes(window.adminApp.currentUser.role);
        
        const feedbackDate = new Date(item.feedback_date).toLocaleDateString();
        const ratingStars = '★'.repeat(item.rating || 0) + '☆'.repeat(5 - (item.rating || 0));
        
        // Email cell with decrypt button for system admins
        const emailCell = this.createEmailCell(item);
        
        // Photo cell with view button for system admins
        const photoCell = this.createPhotoCell(item);
        
        // Actions cell
        const actionsCell = this.createActionsCell(item, canEdit);

        row.innerHTML = `
            <td><strong>${this.escapeHtml(item.name)}</strong></td>
            ${emailCell}
            <td style="text-align: center;">${item.visit_count || 1}</td>
            <td>
                <div>${ratingStars}</div>
                <small>(${item.rating || 0}/5)</small>
            </td>
            <td>${this.escapeHtml(item.feedback_text || 'No feedback')}</td>
            <td>${this.escapeHtml(item.pledge_text || 'No pledge')}</td>
            ${photoCell}
            <td>${feedbackDate}</td>
            ${actionsCell}
        `;

        return row;
    }

    createEmailCell(item) {
        if (item.email_masked !== 'N/A' && 
            window.adminApp?.currentUser?.role === 'system_admin') {
            return `
                <td>
                    <div class="email-display">
                        <span class="masked-email">${this.escapeHtml(item.email_masked)}</span>
                        <button class="decrypt-btn" onclick="feedbackTab.viewEmail(${item.user_id})" 
                                title="Decrypt Email">
                            <i class="fas fa-key"></i> View
                        </button>
                    </div>
                </td>
            `;
        }
        return `<td>${this.escapeHtml(item.email_masked)}</td>`;
    }

    createPhotoCell(item) {
        if (item.photo_path && 
            window.adminApp?.currentUser?.role === 'system_admin') {
            return `
                <td>
                    <div class="photo-display">
                        <span class="photo-status">🔒 Protected</span>
                        <button class="view-photo-btn" onclick="feedbackTab.viewPhoto(${item.user_id})" 
                                title="View Photo">
                            <i class="fas fa-eye"></i> View
                        </button>
                    </div>
                </td>
            `;
        }
        return `<td>${item.photo_path ? '✅' : '❌'}</td>`;
    }

    createActionsCell(item, canEdit) {
        if (!canEdit) {
            return '<td>-</td>';
        }

        return `
            <td>
                <button class="btn-edit" onclick="feedbackTab.editRecord(
                    ${item.feedback_id}, 
                    '${this.escapeHtml(item.name)}', 
                    '${this.escapeHtml(item.email_masked)}',
                    ${item.rating}, 
                    '${this.escapeHtml(item.feedback_text || '')}', 
                    '${this.escapeHtml(item.pledge_text || '')}'
                )">
                    ✏️ Edit
                </button>
            </td>
        `;
    }

    filterAndDisplayData() {
        if (!this.searchTerm) {
            this.filteredData = [...this.feedbackData];
        } else {
            this.filteredData = this.feedbackData.filter(item => 
                item.name.toLowerCase().includes(this.searchTerm) ||
                (item.email_masked && item.email_masked.toLowerCase().includes(this.searchTerm)) ||
                (item.feedback_text && item.feedback_text.toLowerCase().includes(this.searchTerm)) ||
                (item.pledge_text && item.pledge_text.toLowerCase().includes(this.searchTerm))
            );
        }

        // Apply current sort
        this.sortData(this.currentSort.field, this.currentSort.direction, false);
        this.displayFeedbackData();
        this.updateUIState();
    }

    sortData(field, direction = null, updateDisplay = true) {
        // Toggle direction if same field, otherwise default to desc
        if (field === this.currentSort.field) {
            this.currentSort.direction = direction || 
                (this.currentSort.direction === 'asc' ? 'desc' : 'asc');
        } else {
            this.currentSort.field = field;
            this.currentSort.direction = direction || 'desc';
        }

        this.filteredData.sort((a, b) => {
            let aValue = a[field];
            let bValue = b[field];

            // Handle different data types
            if (field === 'feedback_date') {
                aValue = new Date(aValue);
                bValue = new Date(bValue);
            } else if (field === 'rating') {
                aValue = aValue || 0;
                bValue = bValue || 0;
            } else if (typeof aValue === 'string') {
                aValue = aValue.toLowerCase();
                bValue = bValue.toLowerCase();
            }

            if (aValue < bValue) return this.currentSort.direction === 'asc' ? -1 : 1;
            if (aValue > bValue) return this.currentSort.direction === 'asc' ? 1 : -1;
            return 0;
        });

        // Update table headers
        this.updateSortIndicators();

        if (updateDisplay) {
            this.displayFeedbackData();
        }
    }

    updateSortIndicators() {
        const headers = document.querySelectorAll('#feedbackTable th');
        headers.forEach(header => {
            header.classList.remove('sort-asc', 'sort-desc');
            const field = this.getSortField(header.textContent);
            if (field === this.currentSort.field) {
                header.classList.add(`sort-${this.currentSort.direction}`);
            }
        });
    }

    updateUIState() {
        const countSpan = document.getElementById('feedbackCount');
        const table = document.getElementById('feedbackTable');
        const noDataDiv = document.getElementById('noFeedbackData');
        const downloadButtons = document.getElementById('downloadButtons');

        if (countSpan) {
            countSpan.textContent = `${this.filteredData.length} of ${this.feedbackData.length} records`;
        }

        if (table && noDataDiv) {
            if (this.filteredData.length === 0) {
                table.style.display = 'none';
                noDataDiv.style.display = 'block';
            } else {
                table.style.display = 'table';
                noDataDiv.style.display = 'none';
            }
        }

        // Show download buttons for system admins
        if (downloadButtons && window.adminApp?.currentUser?.role === 'system_admin') {
            downloadButtons.style.display = 'flex';
        }
    }

    // Public methods for UI interactions
    editRecord(feedbackId, name, email, rating, feedback, pledge) {
        modalManager.showEditModal(feedbackId, name, email, rating, feedback, pledge);
    }

    async handleEditFormSubmit(form) {
        const recordId = document.getElementById('editRecordId').value;
        const formData = {
            name: document.getElementById('editName').value.trim(),
            rating: parseInt(document.getElementById('editRating').value),
            feedback: document.getElementById('editFeedback').value.trim(),
            pledge: document.getElementById('editPledge').value.trim()
        };

        // Validation
        if (!formData.name) {
            alert('Name is required');
            return;
        }

        try {
            modalManager.showLoading('editModal', true);
            
            const result = await apiClient.updateFeedback(recordId, formData);
            
            if (result.success) {
                modalManager.showMessage('editModal', '✅ Record updated successfully!', 'success');
                setTimeout(() => {
                    modalManager.closeModal('editModal');
                    this.loadFeedbackData(); // Refresh data
                }, 1500);
            } else {
                throw new Error(result.error || 'Update failed');
            }
        } catch (error) {
            console.error('Error updating record:', error);
            modalManager.showMessage('editModal', '❌ Error updating record: ' + error.message, 'error');
        } finally {
            modalManager.showLoading('editModal', false);
        }
    }

    async deleteRecord(recordId) {
        if (!confirm('⚠️ Are you sure you want to delete this record? This action cannot be undone.')) {
            return;
        }

        try {
            const result = await apiClient.deleteFeedback(recordId);
            
            if (result.success) {
                this.showNotification('✅ Record deleted successfully!', 'success');
                this.loadFeedbackData(); // Refresh data
            } else {
                throw new Error(result.error || 'Delete failed');
            }
        } catch (error) {
            console.error('Error deleting record:', error);
            this.showNotification('❌ Error deleting record: ' + error.message, 'error');
        }
    }

    viewEmail(userId) {
        modalManager.showPasswordModal(userId, 'email');
    }

    viewPhoto(userId) {
        modalManager.showPasswordModal(userId, 'photo');
    }

    downloadExcel() {
        modalManager.showDownloadModal('excel');
    }

    downloadPhotos() {
        modalManager.showDownloadModal('photos');
    }

    // Utility methods
    showLoading(show = true) {
        const loadingDiv = document.getElementById('feedbackLoading');
        const refreshBtn = document.querySelector('#feedback .btn-primary');
        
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
        const errorDiv = document.getElementById('feedbackError');
        if (errorDiv) {
            errorDiv.textContent = message;
            errorDiv.style.display = 'block';
        }
        
        this.showNotification(message, 'error');
    }

    showNoData() {
        const tbody = document.getElementById('feedbackTableBody');
        if (tbody) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="9" style="text-align: center; padding: 40px; color: var(--text-light);">
                        No feedback records found matching your criteria.
                    </td>
                </tr>
            `;
        }
    }

    showNotification(message, type = 'info') {
        // Use dashboard's notification system if available, or create simple alert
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

    onTabActivated() {
        // Refresh data when tab is activated
        if (this.feedbackData.length === 0) {
            this.loadFeedbackData();
        }
    }

    // Public methods for external access
    refresh() {
        this.loadFeedbackData();
    }

    getFilteredData() {
        return [...this.filteredData];
    }

    getAllData() {
        return [...this.feedbackData];
    }

    // Cleanup
    destroy() {
        // Cleanup event listeners if needed
        console.log('🧹 Feedback tab cleaned up');
    }
}

// Initialize when DOM is ready
let feedbackTab = null;

function initFeedback() {
    if (!feedbackTab) {
        feedbackTab = new FeedbackTab();
        feedbackTab.init();
        
        // Make globally available for other components
        window.feedbackTab = feedbackTab;
    }
    return feedbackTab;
}

// Auto-initialize when script loads
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initFeedback);
} else {
    initFeedback();
}

export default initFeedback;