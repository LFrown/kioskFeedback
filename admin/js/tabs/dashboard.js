/**
 * Dashboard Tab Management
 * Handles system overview and statistics display
 */

import apiClient from '../components/api.js';

class DashboardTab {
    constructor() {
        this.stats = {
            totalVisitors: 0,
            todayVisitors: 0,
            totalFeedback: 0,
            avgRating: 0,
            photoConsentRate: 0
        };
        this.autoRefreshInterval = null;
        this.isActive = false;
    }

    // In DashboardTab class, modify init method:
    init() {
        this.setupEventListeners();
        
        // Wait for login before loading data
        if (window.adminApp?.currentUser) {
            this.loadDashboard();
            this.startAutoRefresh();
        } else {
            // Listen for login event
            document.addEventListener('admin:login', () => {
                this.loadDashboard();
                this.startAutoRefresh();
            });
        }
    }

    setupEventListeners() {
        // Refresh button
        const refreshBtn = document.querySelector('#dashboard .btn-primary');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', () => this.loadDashboard());
        }

        // Tab visibility change
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                this.stopAutoRefresh();
            } else if (this.isActive) {
                this.startAutoRefresh();
            }
        });

        // Custom events for tab switching
        document.addEventListener('tab:activated', (e) => {
            if (e.detail.tabName === 'dashboard') {
                this.isActive = true;
                this.startAutoRefresh();
            } else {
                this.isActive = false;
                this.stopAutoRefresh();
            }
        });
    }

    async loadDashboard() {
        const loadingDiv = document.getElementById('dashboardLoading');
        const lastUpdatedSpan = document.getElementById('lastUpdated');
        
        if (loadingDiv) loadingDiv.style.display = 'block';
        
        try {
            const stats = await apiClient.getStats();
            this.stats = stats;
            this.updateDashboardDisplay(stats);
            
            if (lastUpdatedSpan) {
                lastUpdatedSpan.textContent = 'Last updated: ' + new Date().toLocaleTimeString();
            }
            
            console.log('✅ Dashboard data refreshed');
            
        } catch (error) {
            console.error('Error loading dashboard:', error);
            this.showError('Failed to load dashboard data: ' + error.message);
        } finally {
            if (loadingDiv) loadingDiv.style.display = 'none';
        }
    }

    updateDashboardDisplay(stats) {
        // Update stat cards
        this.updateStatCard('totalVisitors', stats.totalVisitors);
        this.updateStatCard('todayVisitors', stats.todayVisitors);
        this.updateStatCard('totalFeedback', stats.totalFeedback);
        this.updateStatCard('avgRating', stats.avgRating);
        this.updateStatCard('photoConsentRate', stats.photoConsentRate + '%');

        // Add visual indicators for changes
        this.addChangeIndicators(stats);
    }

    updateStatCard(statId, value) {
        const element = document.getElementById(statId);
        if (element) {
            const oldValue = this.parseValue(element.textContent);
            const newValue = this.parseValue(value);
            
            // Add animation for value changes
            if (oldValue !== newValue && oldValue !== 0) {
                element.classList.add('value-changing');
                setTimeout(() => {
                    element.textContent = this.formatValue(statId, value);
                    element.classList.remove('value-changing');
                }, 300);
            } else {
                element.textContent = this.formatValue(statId, value);
            }
        }
    }

    parseValue(value) {
        if (typeof value === 'string') {
            // Remove commas and percentage signs for comparison
            return parseFloat(value.replace(/[%,]/g, '')) || 0;
        }
        return value;
    }

    formatValue(statId, value) {
        switch (statId) {
            case 'totalVisitors':
            case 'todayVisitors':
            case 'totalFeedback':
                return typeof value === 'number' ? value.toLocaleString() : value;
            case 'avgRating':
                return typeof value === 'number' ? value.toFixed(1) : value;
            case 'photoConsentRate':
                return typeof value === 'number' ? value + '%' : value;
            default:
                return value;
        }
    }

    addChangeIndicators(stats) {
        // This would compare with previous stats to show trends
        // For now, we'll just add some visual enhancements
        
        const statCards = document.querySelectorAll('.stat-card');
        statCards.forEach(card => {
            const statNumber = card.querySelector('.stat-number');
            if (statNumber) {
                const value = this.parseValue(statNumber.textContent);
                
                // Remove existing trend classes
                card.classList.remove('trend-up', 'trend-down', 'trend-neutral');
                
                // Add appropriate trend class based on value
                if (value > 0) {
                    card.classList.add('trend-up');
                } else if (value === 0) {
                    card.classList.add('trend-neutral');
                }
            }
        });
    }

    startAutoRefresh() {
        // Clear existing interval
        this.stopAutoRefresh();
        
        // Refresh every 30 seconds when dashboard is active
        this.autoRefreshInterval = setInterval(() => {
            if (this.isActive && document.visibilityState === 'visible') {
                this.loadDashboard();
            }
        }, 30000); // 30 seconds
        
        console.log('🔄 Dashboard auto-refresh started');
    }

    stopAutoRefresh() {
        if (this.autoRefreshInterval) {
            clearInterval(this.autoRefreshInterval);
            this.autoRefreshInterval = null;
            console.log('🔄 Dashboard auto-refresh stopped');
        }
    }

    showError(message) {
        const loadingDiv = document.getElementById('dashboardLoading');
        if (loadingDiv) {
            loadingDiv.innerHTML = `<div class="error">${message}</div>`;
            loadingDiv.style.display = 'block';
        }
        
        // Also show temporary notification
        this.showNotification(message, 'error');
    }

    showNotification(message, type = 'info') {
        // Create notification element
        const notification = document.createElement('div');
        notification.className = `notification notification-${type}`;
        notification.innerHTML = `
            <span>${message}</span>
            <button class="notification-close">&times;</button>
        `;
        
        // Add styles if not already added
        if (!document.querySelector('#dashboard-notification-styles')) {
            const styles = document.createElement('style');
            styles.id = 'dashboard-notification-styles';
            styles.textContent = `
                .notification {
                    position: fixed;
                    top: 20px;
                    right: 20px;
                    padding: 15px 20px;
                    border-radius: 8px;
                    color: white;
                    z-index: 10000;
                    display: flex;
                    align-items: center;
                    gap: 10px;
                    max-width: 400px;
                    box-shadow: 0 4px 12px rgba(0,0,0,0.15);
                    animation: slideInRight 0.3s ease;
                }
                .notification-info { background: #3498db; }
                .notification-success { background: #2ecc71; }
                .notification-warning { background: #f39c12; }
                .notification-error { background: #e74c3c; }
                .notification-close {
                    background: none;
                    border: none;
                    color: white;
                    font-size: 18px;
                    cursor: pointer;
                    padding: 0;
                    margin-left: 10px;
                }
                @keyframes slideInRight {
                    from { transform: translateX(100%); opacity: 0; }
                    to { transform: translateX(0); opacity: 1; }
                }
            `;
            document.head.appendChild(styles);
        }
        
        // Add close functionality
        const closeBtn = notification.querySelector('.notification-close');
        closeBtn.addEventListener('click', () => {
            notification.style.animation = 'slideOutRight 0.3s ease';
            setTimeout(() => {
                if (notification.parentNode) {
                    notification.parentNode.removeChild(notification);
                }
            }, 300);
        });
        
        // Auto-remove after 5 seconds
        setTimeout(() => {
            if (notification.parentNode) {
                notification.style.animation = 'slideOutRight 0.3s ease';
                setTimeout(() => {
                    if (notification.parentNode) {
                        notification.parentNode.removeChild(notification);
                    }
                }, 300);
            }
        }, 5000);
        
        document.body.appendChild(notification);
        
        // Add slideOut animation
        if (!document.querySelector('#notification-animations')) {
            const animations = document.createElement('style');
            animations.id = 'notification-animations';
            animations.textContent = `
                @keyframes slideOutRight {
                    from { transform: translateX(0); opacity: 1; }
                    to { transform: translateX(100%); opacity: 0; }
                }
            `;
            document.head.appendChild(animations);
        }
    }

    // Public methods for external access
    refresh() {
        this.loadDashboard();
    }

    getStats() {
        return { ...this.stats };
    }

    // Cleanup when tab is destroyed
    destroy() {
        this.stopAutoRefresh();
        
        // Remove event listeners
        const refreshBtn = document.querySelector('#dashboard .btn-primary');
        if (refreshBtn) {
            refreshBtn.replaceWith(refreshBtn.cloneNode(true));
        }
        
        console.log('🧹 Dashboard tab cleaned up');
    }
}

// Initialize when DOM is ready
let dashboardTab = null;

function initDashboard() {
    if (!dashboardTab) {
        dashboardTab = new DashboardTab();
        dashboardTab.init();
        
        // Make globally available for other components
        window.dashboardTab = dashboardTab;
    }
    return dashboardTab;
}

// Auto-initialize when script loads
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDashboard);
} else {
    initDashboard();
}

export default initDashboard;