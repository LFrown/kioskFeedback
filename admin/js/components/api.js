/**
 * API Client for Admin Panel
 * Handles all API communication with the backend
 */

class ApiClient {
    constructor() {
        this.baseURL = '/api/admin';
        this.authToken = null;
    }

    setAuthToken(token) {
        this.authToken = token;
    }

    async request(endpoint, options = {}) {
        const url = `${this.baseURL}${endpoint}`;
        const config = {
            headers: {
                'Content-Type': 'application/json',
                ...options.headers
            },
            ...options
        };

        // Add authorization header if token exists
        if (this.authToken) {
            config.headers['Authorization'] = `Bearer ${this.authToken}`;
        }

        try {
            const response = await fetch(url, config);
            
            // Handle unauthorized responses
            if (response.status === 401) {
                this.handleUnauthorized();
                throw new Error('Session expired. Please log in again.');
            }

            // Handle other error responses
            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.error || `HTTP ${response.status}: ${response.statusText}`);
            }

            return await response.json();
        } catch (error) {
            console.error(`API Request failed: ${endpoint}`, error);
            throw error;
        }
    }

    handleUnauthorized() {
        // Clear auth token and redirect to login
        this.authToken = null;
        localStorage.removeItem('adminToken');
        sessionStorage.removeItem('adminToken');
        
        // Trigger logout event
        window.dispatchEvent(new CustomEvent('admin:logout'));
    }

    // Auth endpoints
    async login(username, password) {
        return this.request('/login', {
            method: 'POST',
            body: JSON.stringify({ username, password })
        });
    }

    // Dashboard endpoints
    async getStats() {
        return this.request('/stats');
    }

    // Feedback endpoints
    async getFeedbackData() {
        return this.request('/feedback-data');
    }

    async updateFeedback(feedbackId, data) {
        return this.request(`/update-feedback/${feedbackId}`, {
            method: 'PUT',
            body: JSON.stringify(data)
        });
    }

    async deleteFeedback(feedbackId) {
        return this.request(`/delete-feedback/${feedbackId}`, {
            method: 'DELETE'
        });
    }

    // Email decryption
    async decryptEmail(userId, password) {
        return this.request(`/decrypt-email/${userId}`, {
            method: 'POST',
            body: JSON.stringify({ password })
        });
    }

    // Photo viewing
    async viewPhoto(userId, password) {
        return this.request(`/view-photo/${userId}`, {
            method: 'POST',
            body: JSON.stringify({ password })
        });
    }

    // Download endpoints
    async downloadExcel(password) {
        const response = await fetch(`${this.baseURL}/download-excel`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${this.authToken}`
            },
            body: JSON.stringify({ password })
        });

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error(errorData.error || 'Download failed');
        }

        return response;
    }

    async downloadPhotos(password) {
        const response = await fetch(`${this.baseURL}/download-photos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${this.authToken}`
            },
            body: JSON.stringify({ password })
        });

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error(errorData.error || 'Download failed');
        }

        return response;
    }

    // Overlay management endpoints
    async getOverlays() {
        return this.request('/overlays');
    }

    async createOverlay(formData) {
        const response = await fetch(`${this.baseURL}/overlays`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${this.authToken}`
            },
            body: formData
        });

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error(errorData.error || 'Failed to create overlay');
        }

        return response.json();
    }

    async updateOverlay(overlayId, data) {
        return this.request(`/overlays/${overlayId}`, {
            method: 'PUT',
            body: JSON.stringify(data)
        });
    }

    async deleteOverlay(overlayId) {
        return this.request(`/overlays/${overlayId}`, {
            method: 'DELETE'
        });
    }

    // User management endpoints
    async getUsers() {
        return this.request('/users');
    }

    async createUser(userData) {
        return this.request('/users', {
            method: 'POST',
            body: JSON.stringify(userData)
        });
    }

    async updateUser(userId, userData) {
        return this.request(`/users/${userId}`, {
            method: 'PUT',
            body: JSON.stringify(userData)
        });
    }

    async deleteUser(userId) {
        return this.request(`/users/${userId}`, {
            method: 'DELETE'
        });
    }

    // Audit logs endpoints
    async getAuditLogs() {
        return this.request('/audit-logs');
    }

    async getDetailedLogs() {
        return this.request('/detailed-logs');
    }

    async getSystemInfo() {
        return this.request('/system-info');
    }

    async exportAuditLogs() {
        return this.request('/export-logs');
    }

    async clearAuditLogs() {
        return this.request('/clear-logs', {
            method: 'POST'
        });
    }

    // Cleanup endpoints
    async triggerCleanup() {
        return this.request('/cleanup-now', {
            method: 'POST'
        });
    }

    async getCleanupStatus() {
        return this.request('/cleanup-status');
    }

    // Tree data endpoint (public, no auth required)
    async getTreeData() {
        try {
            const response = await fetch('/api/tree');
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }
            return await response.json();
        } catch (error) {
            console.error('Error fetching tree data:', error);
            throw error;
        }
    }

    // Utility method for file downloads
    async downloadFile(response, defaultFilename) {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        
        // Get filename from content-disposition header or use default
        const contentDisposition = response.headers.get('content-disposition');
        let filename = defaultFilename;
        if (contentDisposition) {
            const filenameMatch = contentDisposition.match(/filename="(.+)"/);
            if (filenameMatch) {
                filename = filenameMatch[1];
            }
        }
        
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        
        return filename;
    }
}

// Create and export a singleton instance
const apiClient = new ApiClient();
export default apiClient;