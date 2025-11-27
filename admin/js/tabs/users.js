/**
 * Users Tab Management
 * Handles admin user management and permissions
 */

import apiClient from '../components/api.js';
import modalManager from '../components/modals.js';

class UsersTab {
    constructor() {
        this.usersData = [];
        this.filteredData = [];
        this.searchTerm = '';
        this.isLoading = false;
    }

    init() {
        // Only initialize if user is system admin
        if (!this.hasPermission()) {
            this.showPermissionError();
            return;
        }

        this.setupEventListeners();
        this.loadUsersData();
    }

    hasPermission() {
        return window.adminApp?.currentUser?.role === 'system_admin';
    }

    showPermissionError() {
        const errorDiv = document.getElementById('usersError');
        if (errorDiv) {
            errorDiv.textContent = 'Access denied. Only System Administrators can manage users.';
            errorDiv.style.display = 'block';
        }
        
        // Hide action buttons
        const addBtn = document.getElementById('addUserBtn');
        if (addBtn) addBtn.style.display = 'none';
    }

    setupEventListeners() {
        // Search input
        const searchInput = document.getElementById('searchUsers');
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                this.searchTerm = e.target.value.toLowerCase();
                this.filterAndDisplayData();
            });
        }

        // Refresh button
        const refreshBtn = document.querySelector('#users .btn-primary');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', () => this.loadUsersData());
        }

        // Add user button
        const addBtn = document.getElementById('addUserBtn');
        if (addBtn) {
            addBtn.addEventListener('click', () => this.addUser());
        }

        // Modal events
        modalManager.on('formSubmit', (e) => {
            if (e.detail.modalId === 'userModal') {
                this.handleUserFormSubmit(e.detail.form);
            }
        });

        // Role change validation
        document.addEventListener('modal:opened', (e) => {
            if (e.detail.modalId === 'userModal') {
                this.setupUserFormValidation();
            }
        });
    }

    setupUserFormValidation() {
        const usernameInput = document.getElementById('userUsername');
        const passwordInput = document.getElementById('userPassword');
        const roleSelect = document.getElementById('userRole');

        if (usernameInput) {
            usernameInput.addEventListener('input', (e) => {
                this.validateUsername(e.target.value);
            });
        }

        if (passwordInput) {
            passwordInput.addEventListener('input', (e) => {
                this.validatePassword(e.target.value);
            });
        }

        if (roleSelect) {
            roleSelect.addEventListener('change', (e) => {
                this.handleRoleChange(e.target.value);
            });
        }
    }

    validateUsername(username) {
        const errorElement = document.getElementById('usernameError');
        if (!errorElement) return;

        if (username.length < 3) {
            this.showFieldError('usernameError', 'Username must be at least 3 characters');
            return false;
        }

        if (!/^[a-zA-Z0-9_]+$/.test(username)) {
            this.showFieldError('usernameError', 'Username can only contain letters, numbers, and underscores');
            return false;
        }

        this.clearFieldError('usernameError');
        return true;
    }

    validatePassword(password) {
        const errorElement = document.getElementById('passwordError');
        if (!errorElement) return true; // Password not required for edits

        if (password && password.length < 6) {
            this.showFieldError('passwordError', 'Password must be at least 6 characters');
            return false;
        }

        this.clearFieldError('passwordError');
        return true;
    }

    handleRoleChange(role) {
        // You can add role-specific logic here
        console.log('Role changed to:', role);
    }

    showFieldError(fieldId, message) {
        let errorElement = document.getElementById(fieldId);
        if (!errorElement) {
            errorElement = document.createElement('div');
            errorElement.id = fieldId;
            errorElement.className = 'field-error';
            errorElement.style.color = '#e74c3c';
            errorElement.style.fontSize = '0.8em';
            errorElement.style.marginTop = '5px';
            
            const targetElement = document.getElementById(fieldId.replace('Error', ''));
            if (targetElement && targetElement.parentNode) {
                targetElement.parentNode.appendChild(errorElement);
            }
        }
        errorElement.textContent = message;
    }

    clearFieldError(fieldId) {
        const errorElement = document.getElementById(fieldId);
        if (errorElement) {
            errorElement.remove();
        }
    }

    async loadUsersData() {
        if (this.isLoading) return;
        
        this.isLoading = true;
        this.showLoading(true);

        try {
            const data = await apiClient.getUsers();
            this.usersData = data;
            this.filteredData = [...data];
            
            this.displayUsersData();
            this.updateUIState();
            
            console.log(`✅ Users data loaded: ${data.length} users`);
            
        } catch (error) {
            console.error('Error loading users data:', error);
            this.showError('Failed to load users data: ' + error.message);
        } finally {
            this.isLoading = false;
            this.showLoading(false);
        }
    }

    displayUsersData() {
        const tbody = document.getElementById('usersTableBody');
        if (!tbody) return;

        tbody.innerHTML = '';

        if (this.filteredData.length === 0) {
            this.showNoData();
            return;
        }

        this.filteredData.forEach(user => {
            const row = this.createTableRow(user);
            tbody.appendChild(row);
        });
    }

    createTableRow(user) {
        const row = document.createElement('tr');
        
        const createdDate = new Date(user.created_at).toLocaleDateString();
        const status = user.is_active ? '🟢 Active' : '🔴 Inactive';
        const roleBadge = this.getRoleBadge(user.role);
        
        row.innerHTML = `
            <td>
                <strong>${this.escapeHtml(user.username)}</strong>
                ${user.id === window.adminApp?.currentUser?.id ? ' <em>(You)</em>' : ''}
            </td>
            <td>${this.escapeHtml(user.full_name || 'N/A')}</td>
            <td>${roleBadge}</td>
            <td>${this.escapeHtml(user.department || 'N/A')}</td>
            <td>${status}</td>
            <td>${createdDate}</td>
            <td>
                <button class="btn-edit" onclick="usersTab.editUser(
                    ${user.id},
                    '${this.escapeHtml(user.username)}',
                    '${this.escapeHtml(user.full_name || '')}',
                    '${user.role}',
                    '${this.escapeHtml(user.department || '')}',
                    ${user.is_active}
                )">
                    ✏️ Edit
                </button>
            </td>
        `;

        return row;
    }

    getRoleBadge(role) {
        const roleClasses = {
            'system_admin': 'role-system_admin',
            'it_admin': 'role-it_admin',
            'it_staff': 'role-it_staff'
        };
        
        const roleDisplay = role.replace('_', ' ').toUpperCase();
        return `<span class="role-badge ${roleClasses[role] || ''}">${roleDisplay}</span>`;
    }

    filterAndDisplayData() {
        if (!this.searchTerm) {
            this.filteredData = [...this.usersData];
        } else {
            this.filteredData = this.usersData.filter(user => 
                user.username.toLowerCase().includes(this.searchTerm) ||
                (user.full_name && user.full_name.toLowerCase().includes(this.searchTerm)) ||
                (user.department && user.department.toLowerCase().includes(this.searchTerm)) ||
                user.role.toLowerCase().includes(this.searchTerm)
            );
        }

        this.displayUsersData();
        this.updateUIState();
    }

    updateUIState() {
        const countSpan = document.getElementById('usersCount');
        const table = document.getElementById('usersTable');
        const noDataDiv = document.getElementById('noUsersData');

        if (countSpan) {
            countSpan.textContent = `${this.filteredData.length} users`;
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
    }

    // Public methods for UI interactions
    addUser() {
        modalManager.showUserModal('add');
    }

    editUser(userId, username, fullName, role, department, isActive) {
        modalManager.showUserModal('edit', {
            id: userId,
            username: username,
            full_name: fullName,
            role: role,
            department: department,
            is_active: isActive
        });
    }

    async handleUserFormSubmit(form) {
        const userId = document.getElementById('userId').value;
        const username = document.getElementById('userUsername').value.trim();
        const password = document.getElementById('userPassword').value;
        const fullName = document.getElementById('userFullName').value.trim();
        const role = document.getElementById('userRole').value;
        const department = document.getElementById('userDepartment').value.trim();
        const isActive = document.getElementById('userStatus').value === '1';

        // Validation
        const validation = this.validateUserForm(userId, username, password, fullName, role);
        if (!validation.valid) {
            alert(validation.message);
            return;
        }

        try {
            modalManager.showLoading('userModal', true);

            const userData = {
                username: username,
                full_name: fullName,
                role: role,
                department: department,
                is_active: isActive
            };

            // Only include password if provided (for new users or password changes)
            if (password) {
                userData.password = password;
            }

            let result;
            if (userId) {
                result = await apiClient.updateUser(userId, userData);
            } else {
                result = await apiClient.createUser(userData);
            }
            
            if (result.success) {
                const action = userId ? 'updated' : 'created';
                modalManager.showMessage('userModal', `✅ User ${action} successfully!`, 'success');
                setTimeout(() => {
                    modalManager.closeModal('userModal');
                    this.loadUsersData(); // Refresh data
                }, 1500);
            } else {
                throw new Error(result.error || 'Operation failed');
            }
        } catch (error) {
            console.error('Error saving user:', error);
            modalManager.showMessage('userModal', '❌ Error saving user: ' + error.message, 'error');
        } finally {
            modalManager.showLoading('userModal', false);
        }
    }

    validateUserForm(userId, username, password, fullName, role) {
        if (!username) {
            return { valid: false, message: 'Username is required' };
        }

        if (username.length < 3) {
            return { valid: false, message: 'Username must be at least 3 characters' };
        }

        if (!/^[a-zA-Z0-9_]+$/.test(username)) {
            return { valid: false, message: 'Username can only contain letters, numbers, and underscores' };
        }

        if (!fullName) {
            return { valid: false, message: 'Full name is required' };
        }

        if (!role) {
            return { valid: false, message: 'Please select a role' };
        }

        // Password validation for new users
        if (!userId && !password) {
            return { valid: false, message: 'Password is required for new users' };
        }

        if (password && password.length < 6) {
            return { valid: false, message: 'Password must be at least 6 characters' };
        }

        return { valid: true };
    }

    async deleteUser() {
        const userId = document.getElementById('userId').value;
        const username = document.getElementById('userUsername').value;

        // Prevent self-deletion
        if (userId === window.adminApp?.currentUser?.id?.toString()) {
            alert('❌ You cannot delete your own account!');
            return;
        }

        if (!confirm(`⚠️ Are you sure you want to delete user "${username}"?\n\nThis action cannot be undone!`)) {
            return;
        }

        try {
            const result = await apiClient.deleteUser(userId);
            
            if (result.success) {
                this.showNotification('✅ User deleted successfully!', 'success');
                modalManager.closeModal('userModal');
                this.loadUsersData(); // Refresh data
            } else {
                throw new Error(result.error || 'Delete failed');
            }
        } catch (error) {
            console.error('Error deleting user:', error);
            this.showNotification('❌ Error deleting user: ' + error.message, 'error');
        }
    }

    // Utility methods
    showLoading(show = true) {
        const loadingDiv = document.getElementById('usersLoading');
        const refreshBtn = document.querySelector('#users .btn-primary');
        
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
        const errorDiv = document.getElementById('usersError');
        if (errorDiv) {
            errorDiv.textContent = message;
            errorDiv.style.display = 'block';
        }
        
        this.showNotification(message, 'error');
    }

    showNoData() {
        const tbody = document.getElementById('usersTableBody');
        if (tbody) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="7" style="text-align: center; padding: 40px; color: var(--text-light);">
                        No users found matching your criteria.
                    </td>
                </tr>
            `;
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
        this.loadUsersData();
    }

    getUsers() {
        return [...this.usersData];
    }

    getUserById(userId) {
        return this.usersData.find(user => user.id == userId);
    }

    // Cleanup
    destroy() {
        console.log('🧹 Users tab cleaned up');
    }
}

// Initialize when DOM is ready
let usersTab = null;

function initUsers() {
    if (!usersTab) {
        usersTab = new UsersTab();
        usersTab.init();
        
        // Make globally available for other components
        window.usersTab = usersTab;
    }
    return usersTab;
}

// Auto-initialize when script loads
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUsers);
} else {
    initUsers();
}

export default initUsers;