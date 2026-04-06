/**
 * API Service
 * Centralized API client with JWT authentication
 */

const API_BASE = '/api';

// Get token from storage
function getToken() {
    return localStorage.getItem('auth_token');
}

// Set token in storage
function setToken(token) {
    localStorage.setItem('auth_token', token);
}

// Remove token from storage
function removeToken() {
    localStorage.removeItem('auth_token');
    localStorage.removeItem('refresh_token');
}

// Get auth headers
function getHeaders() {
    const headers = {
        'Content-Type': 'application/json'
    };
    
    const token = getToken();
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }
    
    return headers;
}

// Generic API request handler
async function apiRequest(endpoint, options = {}) {
    const url = `${API_BASE}${endpoint}`;
    
    const config = {
        ...options,
        headers: {
            ...getHeaders(),
            ...options.headers
        }
    };
    
    // Remove Content-Type for FormData
    if (options.body instanceof FormData) {
        delete config.headers['Content-Type'];
    }
    
    try {
        const response = await fetch(url, config);
        
        // Log for debugging
        console.log(`[API] ${options.method || 'GET'} ${url} -> ${response.status} ${response.statusText}`);
        
        let data;
        const contentType = response.headers.get('content-type');
        
        try {
            // Attempt to parse as JSON regardless of content-type
            const text = await response.text();
            try {
                data = JSON.parse(text);
            } catch (jsonError) {
                // JSON parse failed
                console.error('[API] JSON parse error, raw response:', text.substring(0, 500));
                if (text.trim().startsWith('<')) {
                    data = { 
                        message: 'Server returned HTML instead of JSON. This usually means a server error or wrong URL.',
                        isHtml: true,
                        raw: text.substring(0, 300)
                    };
                } else {
                    data = { message: text || 'Unknown error response' };
                }
            }
        } catch (e) {
            console.error('[API] Failed to read response:', e);
            data = { message: 'Failed to read response' };
        }
        
        if (!response.ok) {
            throw {
                status: response.status,
                message: data.message || 'An error occurred',
                errors: data.errors,
                isHtml: data.isHtml,
                raw: data.raw
            };
        }
        
        return data;
    } catch (error) {
        if (error.status === 401) {
            // Token expired or invalid
            removeToken();
            window.location.href = '/login';
        }
        throw error;
    }
}

// ============================================
// Authentication API
// ============================================

const AuthAPI = {
    async register(email, password, organizationName, phone) {
        const data = await apiRequest('/auth/register', {
            method: 'POST',
            body: JSON.stringify({ email, password, organization_name: organizationName, phone })
        });
        setToken(data.token);
        if (data.refreshToken) {
            localStorage.setItem('refresh_token', data.refreshToken);
        }
        return data;
    },
    
    async login(email, password) {
        const data = await apiRequest('/auth/login', {
            method: 'POST',
            body: JSON.stringify({ email, password })
        });
        setToken(data.token);
        if (data.refreshToken) {
            localStorage.setItem('refresh_token', data.refreshToken);
        }
        return data;
    },
    
    async getProfile() {
        return apiRequest('/auth/me');
    },
    
    async logout() {
        try {
            await apiRequest('/auth/logout', { method: 'POST' });
        } finally {
            removeToken();
        }
    },
    
    async refreshToken() {
        const refreshToken = localStorage.getItem('refresh_token');
        const data = await apiRequest('/auth/refresh', {
            method: 'POST',
            body: JSON.stringify({ refreshToken })
        });
        setToken(data.token);
        return data;
    },
    
    isLoggedIn() {
        return !!getToken();
    }
};

// ============================================
// Receipts API
// ============================================

const ReceiptsAPI = {
    async upload(file, onProgress) {
        const formData = new FormData();
        formData.append('receipt', file);
        
        return apiRequest('/receipts/upload', {
            method: 'POST',
            body: formData
        });
    },
    
    async list(options = {}) {
        const params = new URLSearchParams();
        
        if (options.search) params.append('search', options.search);
        if (options.fromDate) params.append('from_date', options.fromDate);
        if (options.toDate) params.append('to_date', options.toDate);
        if (options.category) params.append('category', options.category);
        if (options.status) params.append('status', options.status);
        if (options.page) params.append('page', options.page);
        if (options.limit) params.append('limit', options.limit);
        
        const queryString = params.toString();
        const endpoint = `/receipts${queryString ? '?' + queryString : ''}`;
        
        return apiRequest(endpoint);
    },
    
    async get(id) {
        return apiRequest(`/receipts/${id}`);
    },
    
    async update(id, data) {
        return apiRequest(`/receipts/${id}`, {
            method: 'PUT',
            body: JSON.stringify(data)
        });
    },
    
    async extract(id) {
        return apiRequest(`/receipts/${id}/extract`, {
            method: 'POST'
        });
    },
    
    async verify(id) {
        return apiRequest(`/receipts/${id}/verify`, {
            method: 'PUT'
        });
    },
    
    async delete(id) {
        return apiRequest(`/receipts/${id}`, {
            method: 'DELETE'
        });
    },
    
    async getStats() {
        return apiRequest('/receipts/stats');
    },
    
    async getCategories() {
        return apiRequest('/receipts/stats/categories');
    },
    
    async getMonthlyTrend(months = 6) {
        return apiRequest(`/receipts/stats/monthly?months=${months}`);
    },
    
    async getWeekly() {
        return apiRequest('/receipts/stats/weekly');
    },
    
    async getMonthly() {
        return apiRequest('/receipts/stats/monthly');
    },
    
    async getYearly() {
        return apiRequest('/receipts/stats/yearly');
    },
    
    async getMerchants() {
        return apiRequest('/receipts/stats/merchants');
    }
};

// ============================================
// Export
// ============================================

window.API = {
    auth: AuthAPI,
    receipts: ReceiptsAPI
};
