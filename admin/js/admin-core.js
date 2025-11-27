/**
 * Admin Panel Core Application
 * Main application that initializes and coordinates all components
 */

import apiClient from './components/api.js';
import modalManager from './components/modals.js';
import initDashboard from './tabs/dashboard.js';
import initFeedback from './tabs/feedback.js';
import initOverlays from './tabs/overlays.js';
import initUsers from './tabs/users.js';

class AdminApp {
    constructor() {
        this.currentUser = null;
        this.authToken = null;
        this.isInitialized = false;
        
        // Tab instances
        this.dashboardTab = null;
        this.feedbackTab = null;
        this.overlaysTab = null;
        this.usersTab = null;
        
        // Application state
        this.state = {
            currentTab: 'dashboard',
            isLoggedIn: false,
            autoRefresh: true
        };
    }

    async init() {
        if (this.isInitialized) return;

        try {
            // Check for existing session
            await this.checkExistingSession();
            
            // Initialize event listeners
            this.setupEventListeners();
            
            // Initialize components based on auth state
            if (this.state.isLoggedIn) {
                await this.initializeAuthenticatedApp();
            } else {
                this.showLoginScreen();
            }
            
            this.isInitialized = true;
            console.log('✅ Admin app initialized');
            
        } catch (error) {
            console.error('Failed to initialize admin app:', error);
            this.showError('Failed to initialize application: ' + error.message);
        }
    }

    setupEventListeners() {
        // Global event listeners
        document.addEventListener('keydown', this.handleGlobalKeydown.bind(this));
        document.addEventListener('click', this.handleGlobalClick.bind(this));
        
        // Custom events
        document.addEventListener('admin:logout', this.handleLogout.bind(this));
        document.addEventListener('admin:login', this.handleLogin.bind(this));
        
        // Tab navigation
        this.setupTabNavigation();
        
        // Login form
        const loginForm = document.getElementById('loginScreen');
        if (loginForm) {
            loginForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.handleLoginSubmit();
            });
        }
    }

    setupTabNavigation() {
        const navTabs = document.querySelectorAll('.nav-tab');
        navTabs.forEach(tab => {
            tab.addEventListener('click', (e) => {
                const tabName = e.target.getAttribute('onclick')?.match(/'([^']+)'/)?.[1];
                if (tabName) {
                    this.showTab(tabName);
                }
            });
        });
    }

    async checkExistingSession() {
        // Check sessionStorage first (session-only persistence)
        const storedToken = sessionStorage.getItem('adminToken');
        const storedUser = sessionStorage.getItem('adminUser');
        
        if (storedToken && storedUser) {
            try {
                this.authToken = storedToken;
                this.currentUser = JSON.parse(storedUser);
                this.state.isLoggedIn = true;
                
                // Set API client token
                apiClient.setAuthToken(this.authToken);
                
                console.log('✅ Session restored for user:', this.currentUser.username);
                return true;
            } catch (error) {
                console.error('Error restoring session:', error);
                this.clearSession();
            }
        }
        
        return false;
    }

    async initializeAuthenticatedApp() {
        // Show admin panel
        this.showAdminPanel();
        
        // Initialize tabs
        await this.initializeTabs();
        
        // Load initial data
        await this.loadInitialData();
        
        // Start background processes
        this.startBackgroundProcesses();
    }

    async initializeTabs() {
        try {
            // Initialize dashboard (always available)
            this.dashboardTab = initDashboard();
            
            // Initialize feedback tab (available to all authenticated users)
            this.feedbackTab = initFeedback();
            
            // Initialize system admin only tabs
            if (this.currentUser.role === 'system_admin') {
                this.overlaysTab = initOverlays();
                this.usersTab = initUsers();
            }
            
            console.log('✅ All tabs initialized');
            
        } catch (error) {
            console.error('Error initializing tabs:', error);
            throw error;
        }
    }

    async loadInitialData() {
        try {
            // Load dashboard data immediately
            if (this.dashboardTab) {
                await this.dashboardTab.loadDashboard();
            }
            
            // Preload other tab data in background
            setTimeout(() => {
                if (this.feedbackTab) {
                    this.feedbackTab.loadFeedbackData().catch(console.error);
                }
                
                if (this.overlaysTab) {
                    this.overlaysTab.loadOverlaysData().catch(console.error);
                }
                
                if (this.usersTab) {
                    this.usersTab.loadUsersData().catch(console.error);
                }
            }, 1000);
            
        } catch (error) {
            console.error('Error loading initial data:', error);
        }
    }

    startBackgroundProcesses() {
        // Start any background processes here
        // (e.g., periodic data updates, connection monitoring)
        
        console.log('🔄 Background processes started');
    }

    // Authentication methods
    async handleLoginSubmit() {
        const username = document.getElementById('loginUsername').value;
        const password = document.getElementById('loginPassword').value;
        
        if (!username || !password) {
            this.showLoginError('Please enter both username and password');
            return;
        }

        this.showLoginLoading(true);

        try {
            const result = await apiClient.login(username, password);
            
            if (result.success) {
                this.authToken = result.token;
                this.currentUser = result;
                this.state.isLoggedIn = true;
                
                // Store in sessionStorage
                sessionStorage.setItem('adminToken', this.authToken);
                sessionStorage.setItem('adminUser', JSON.stringify(this.currentUser));
                
                // Set API client token
                apiClient.setAuthToken(this.authToken);
                
                // Initialize authenticated app
                await this.initializeAuthenticatedApp();
                
                // Emit login event
                document.dispatchEvent(new CustomEvent('admin:login', {
                    detail: { user: this.currentUser }
                }));
                
                console.log('✅ Login successful for user:', username);
                
            } else {
                throw new Error(result.error || 'Login failed');
            }
        } catch (error) {
            console.error('Login error:', error);
            this.showLoginError(error.message);
        } finally {
            this.showLoginLoading(false);
        }
    }

    async logout() {
        // Confirm logout
        if (!confirm('Are you sure you want to log out?')) {
            return;
        }

        try {
            // Stop background processes
            this.stopBackgroundProcesses();
            
            // Clear session data
            this.clearSession();
            
            // Reset application state
            this.resetAppState();
            
            // Show login screen
            this.showLoginScreen();
            
            // Emit logout event
            document.dispatchEvent(new CustomEvent('admin:logout'));
            
            console.log('✅ Logout successful');
            
        } catch (error) {
            console.error('Logout error:', error);
            // Force logout even if there's an error
            this.clearSession();
            this.showLoginScreen();
        }
    }

    clearSession() {
        this.authToken = null;
        this.currentUser = null;
        this.state.isLoggedIn = false;
        
        // Clear storage
        sessionStorage.removeItem('adminToken');
        sessionStorage.removeItem('adminUser');
        localStorage.removeItem('adminToken');
        localStorage.removeItem('adminUser');
        
        // Clear API client token
        apiClient.setAuthToken(null);
    }

    resetAppState() {
        this.state.currentTab = 'dashboard';
        this.state.autoRefresh = true;
        
        // Reset tab instances
        this.dashboardTab = null;
        this.feedbackTab = null;
        this.overlaysTab = null;
        this.usersTab = null;
    }

    stopBackgroundProcesses() {
        // Stop any running intervals or timeouts
        if (this.dashboardTab) {
            this.dashboardTab.stopAutoRefresh();
        }
        
        console.log('🔄 Background processes stopped');
    }

    // UI Management methods
    showLoginScreen() {
        document.getElementById('loginScreen').classList.remove('hidden');
        document.getElementById('adminPanel').classList.add('hidden');
        
        // Clear login form
        document.getElementById('loginUsername').value = '';
        document.getElementById('loginPassword').value = '';
        this.showLoginError('');
        
        console.log('🔐 Showing login screen');
    }

    showAdminPanel() {
        document.getElementById('loginScreen').classList.add('hidden');
        document.getElementById('adminPanel').classList.remove('hidden');
        
        // Update user info in header
        this.updateUserInfo();
        
        // Apply role-based UI restrictions
        this.applyRoleBasedUI();
        
        // Show default tab
        this.showTab('dashboard');
        
        console.log('🎛️ Showing admin panel');
    }

    updateUserInfo() {
        if (!this.currentUser) return;

        const usernameElement = document.getElementById('username');
        const userRoleElement = document.getElementById('userRole');
        const lastLoginElement = document.getElementById('lastLogin');

        if (usernameElement) {
            usernameElement.textContent = this.currentUser.username;
        }

        if (userRoleElement) {
            userRoleElement.textContent = this.currentUser.role.replace('_', ' ').toUpperCase();
            userRoleElement.className = `role-badge role-${this.currentUser.role}`;
        }

        if (lastLoginElement) {
            lastLoginElement.textContent = `Last login: ${new Date().toLocaleString()}`;
        }
    }

    applyRoleBasedUI() {
        if (!this.currentUser) return;

        const systemAdminOnlyElements = document.querySelectorAll('.system-admin-only');
        
        if (this.currentUser.role === 'system_admin') {
            // Show all system admin elements
            systemAdminOnlyElements.forEach(el => {
                el.style.display = 'flex';
            });
        } else {
            // Hide system admin only elements
            systemAdminOnlyElements.forEach(el => {
                el.style.display = 'none';
            });
        }
    }

    showTab(tabName) {
        // Validate tab access
        if (!this.canAccessTab(tabName)) {
            this.showError(`You don't have permission to access the ${tabName} tab`);
            return;
        }

        // Hide all tab contents
        document.querySelectorAll('.tab-content').forEach(tab => {
            tab.classList.remove('active');
        });

        // Deactivate all tab buttons
        document.querySelectorAll('.nav-tab').forEach(tab => {
            tab.classList.remove('active');
        });

        // Activate selected tab
        const tabContent = document.getElementById(tabName);
        const tabButton = document.querySelector(`.nav-tab[onclick="showTab('${tabName}')"]`);

        if (tabContent) tabContent.classList.add('active');
        if (tabButton) tabButton.classList.add('active');

        // Update state
        this.state.currentTab = tabName;

        // Emit tab activation event
        document.dispatchEvent(new CustomEvent('tab:activated', {
            detail: { tabName }
        }));

        // Load tab-specific data if needed
        this.loadTabData(tabName);

        console.log(`📁 Switched to tab: ${tabName}`);
    }

    canAccessTab(tabName) {
        if (!this.currentUser) return false;

        const systemAdminTabs = ['overlays', 'users', 'audit'];
        
        if (systemAdminTabs.includes(tabName)) {
            return this.currentUser.role === 'system_admin';
        }

        return true; // All other tabs are accessible to all authenticated users
    }

    loadTabData(tabName) {
        switch (tabName) {
            case 'dashboard':
                if (this.dashboardTab) {
                    this.dashboardTab.loadDashboard();
                }
                break;
            case 'feedback':
                if (this.feedbackTab) {
                    this.feedbackTab.loadFeedbackData();
                }
                break;
            case 'overlays':
                if (this.overlaysTab) {
                    this.overlaysTab.loadOverlaysData();
                }
                break;
            case 'users':
                if (this.usersTab) {
                    this.usersTab.loadUsersData();
                }
                break;
            case 'audit':
                // Audit tab would be loaded here
                break;
            case 'tree':
                // Tree tab would be loaded here
                break;
        }
    }

    // Security and verification methods
    async verifyPasswordAndAccess() {
        const password = document.getElementById('adminPassword').value;
        const modal = document.getElementById('passwordModal');
        const userId = modal?.dataset.userId;
        const actionType = modal?.dataset.actionType;

        if (!password) {
            alert('Please enter your password');
            return;
        }

        try {
            if (actionType === 'email') {
                const result = await apiClient.decryptEmail(userId, password);
                if (result.success) {
                    modalManager.closeModal('passwordModal');
                    alert(`Decrypted Email: ${result.email}\n\nThis action has been logged for security auditing.`);
                } else {
                    throw new Error(result.error);
                }
            } else if (actionType === 'photo') {
                const result = await apiClient.viewPhoto(userId, password);
                if (result.success) {
                    modalManager.closeModal('passwordModal');
                    modalManager.showPhotoModal(result.photoUrl, result.userInfo);
                } else {
                    throw new Error(result.error);
                }
            }
        } catch (error) {
            console.error('Password verification failed:', error);
            alert('Error: ' + error.message);
        }
    }

    async verifyPasswordAndDownload() {
        const password = document.getElementById('downloadPassword').value;
        const modal = document.getElementById('downloadModal');
        const downloadType = modal?.dataset.downloadType;

        if (!password) {
            alert('Please enter your password');
            return;
        }

        try {
            if (downloadType === 'excel') {
                const response = await apiClient.downloadExcel(password);
                const filename = await apiClient.downloadFile(response, 'feedback_data.csv');
                modalManager.closeModal('downloadModal');
                this.showNotification(`✅ ${filename} downloaded successfully!`, 'success');
            } else if (downloadType === 'photos') {
                const response = await apiClient.downloadPhotos(password);
                const filename = await apiClient.downloadFile(response, 'feedback_photos.zip');
                modalManager.closeModal('downloadModal');
                this.showNotification(`✅ ${filename} downloaded successfully!`, 'success');
            }
        } catch (error) {
            console.error('Download failed:', error);
            alert('Error: ' + error.message);
        }
    }

    // Utility methods
    showLoginLoading(show = true) {
        const loginBtn = document.querySelector('#loginScreen .btn-primary');
        const errorDiv = document.getElementById('loginError');
        
        if (loginBtn) {
            if (show) {
                loginBtn.disabled = true;
                loginBtn.innerHTML = '<span class="loading-spinner"></span> Logging in...';
            } else {
                loginBtn.disabled = false;
                loginBtn.textContent = 'Login';
            }
        }
        
        if (errorDiv && show) {
            errorDiv.style.display = 'none';
        }
    }

    showLoginError(message) {
        const errorDiv = document.getElementById('loginError');
        if (errorDiv) {
            errorDiv.textContent = message;
            errorDiv.style.display = message ? 'block' : 'none';
        }
    }

    showError(message) {
        console.error('Application error:', message);
        
        // Use dashboard notification system if available
        if (this.dashboardTab && this.dashboardTab.showNotification) {
            this.dashboardTab.showNotification(message, 'error');
        } else {
            alert('Error: ' + message);
        }
    }

    showNotification(message, type = 'info') {
        if (this.dashboardTab && this.dashboardTab.showNotification) {
            this.dashboardTab.showNotification(message, type);
        } else {
            alert(message);
        }
    }

    // Event handlers
    handleGlobalKeydown(event) {
        // Global keyboard shortcuts
        if (event.ctrlKey || event.metaKey) {
            switch (event.key) {
                case '1':
                    event.preventDefault();
                    this.showTab('dashboard');
                    break;
                case '2':
                    event.preventDefault();
                    this.showTab('feedback');
                    break;
                case 'l':
                    if (event.shiftKey) {
                        event.preventDefault();
                        this.logout();
                    }
                    break;
            }
        }
        
        // Escape key closes modals
        if (event.key === 'Escape') {
            modalManager.closeCurrentModal();
        }
    }

    handleGlobalClick(event) {
        // Handle global clicks if needed
    }

    handleLogout() {
        console.log('👋 Logout event received');
        // Additional cleanup can be done here
    }

    handleLogin(event) {
        console.log('👋 Login event received for user:', event.detail.user.username);
        // Additional setup can be done here
    }

    // Public API
    getCurrentUser() {
        return this.currentUser ? { ...this.currentUser } : null;
    }

    getAuthToken() {
        return this.authToken;
    }

    getCurrentTab() {
        return this.state.currentTab;
    }

    refreshCurrentTab() {
        this.loadTabData(this.state.currentTab);
    }

    // Cleanup
    destroy() {
        this.stopBackgroundProcesses();
        this.clearSession();
        
        // Clean up tab instances
        if (this.dashboardTab && this.dashboardTab.destroy) {
            this.dashboardTab.destroy();
        }
        if (this.feedbackTab && this.feedbackTab.destroy) {
            this.feedbackTab.destroy();
        }
        if (this.overlaysTab && this.overlaysTab.destroy) {
            this.overlaysTab.destroy();
        }
        if (this.usersTab && this.usersTab.destroy) {
            this.usersTab.destroy();
        }
        
        console.log('🧹 Admin app destroyed');
    }
}

// Create and export singleton instance
const adminApp = new AdminApp();

// Initialize when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => adminApp.init());
} else {
    adminApp.init();
}

// Make globally available
window.adminApp = adminApp;

// Export for module usage
export default adminApp;