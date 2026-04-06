/**
 * Dashboard Page JavaScript
 * Handles receipt listing, upload, editing, and extraction
 */

const API_BASE = '/api';

// Get token from localStorage
function getToken() {
    return localStorage.getItem('auth_token');
}

// UI References
const receiptsList = document.getElementById('receipts-list');
const uploadArea = document.getElementById('upload-area');
const fileInput = document.getElementById('receipt-input');
const searchInput = document.getElementById('search-input');
const filterStatus = document.getElementById('filter-status');

let currentPage = 1;
let allReceipts = [];
let isLoading = false;

// ============================================
// API Functions
// ============================================

async function apiRequest(endpoint, options = {}) {
    const url = `${API_BASE}${endpoint}`;
    const config = {
        ...options,
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${getToken()}`,
            ...options.headers
        }
    };
    
    if (options.body instanceof FormData) {
        delete config.headers['Content-Type'];
    }
    
    try {
        const response = await fetch(url, config);
        const contentType = response.headers.get('content-type');
        let data;
        
        try {
            data = await response.json();
        } catch (e) {
            const text = await response.text();
            if (text.trim().startsWith('<')) {
                data = { message: 'Server returned HTML instead of JSON', isHtml: true, raw: text.substring(0, 200) };
            } else {
                data = { message: text };
            }
        }
        
        if (!response.ok) {
            throw { status: response.status, message: data.message || 'API error', isHtml: data.isHtml, raw: data.raw };
        }
        
        return data;
    } catch (error) {
        console.error('API Request failed:', error);
        throw error;
    }
}

const API = {
    async upload(file, onProgress) {
        const formData = new FormData();
        formData.append('receipt', file);
        
        if (onProgress) {
            return new Promise((resolve, reject) => {
                const xhr = new XMLHttpRequest();
                xhr.open('POST', `${API_BASE}/receipts/upload`);
                xhr.setRequestHeader('Authorization', `Bearer ${getToken()}`);
                xhr.upload.onprogress = (e) => {
                    if (e.lengthComputable) {
                        onProgress(Math.round((e.loaded / e.total) * 100));
                    }
                };
                xhr.onload = () => {
                    if (xhr.status >= 200 && xhr.status < 300) {
                        try {
                            resolve(JSON.parse(xhr.responseText));
                        } catch (e) {
                            reject(new Error('Invalid JSON response'));
                        }
                    } else {
                        reject(new Error(`Upload failed: ${xhr.status} ${xhr.statusText}`));
                    }
                };
                xhr.onerror = () => reject(new Error('Network error during upload'));
                xhr.send(formData);
            });
        } else {
            return apiRequest('/receipts/upload', { method: 'POST', body: formData });
        }
    },

    async list(search = '', status = '', page = 1) {
        const params = new URLSearchParams();
        if (search) params.append('search', search);
        if (status) params.append('status', status);
        params.append('page', page);
        params.append('limit', 20);
        return apiRequest(`/receipts?${params.toString()}`);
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
        return apiRequest(`/receipts/${id}/extract`, { method: 'POST' });
    }
};

// ============================================
// UI Functions
// ============================================

function showToast(message, type = 'info') {
    UI.Toast[type](message);
}

function showLoading(message = 'Loading...') {
    UI.Loading.show(message);
}

function hideLoading() {
    UI.Loading.hide();
}

// ============================================
// Receipt Management
// ============================================

async function loadReceipts(append = false) {
    if (isLoading) return;
    isLoading = true;
    
    try {
        showLoading('Loading receipts...');
        const response = await API.receipts.list(
            searchInput?.value || '',
            filterStatus?.value || '',
            append ? currentPage + 1 : 1
        );
        
        hideLoading();
        
        if (!append) {
            allReceipts = response.receipts || [];
            receiptsList.innerHTML = '';
        } else {
            allReceipts = [...allReceipts, ...(response.receipts || [])];
        }
        
        if (response.receipts?.length > 0) {
            response.receipts.forEach(receipt => {
                const card = createReceiptCard(receipt);
                receiptsList.appendChild(card);
            });
            currentPage++;
        } else if (!append) {
            receiptsList.innerHTML = '<div class="empty-state">No receipts found. Upload one to get started!</div>';
        }
        
    } catch (error) {
        hideLoading();
        console.error('Failed to load receipts:', error);
        showToast(error.message || 'Failed to load receipts', 'error');
    } finally {
        isLoading = false;
    }
}

function createReceiptCard(receipt) {
    const card = document.createElement('div');
    card.className = 'receipt-card fade-in';
    card.onclick = (e) => {
        if (!e.target.closest('.enlarge-btn')) {
            editReceipt(receipt.id);
        }
    };
    
    const statusClass = {
        'pending': 'badge-pending',
        'reviewing': 'badge-reviewing',
        'verified': 'badge-verified',
        'rejected': 'badge-error'
    }[receipt.status] || 'badge-pending';
    
    card.innerHTML = `
        <div class="receipt-image-wrapper">
            <img src="${receipt.image_path}" 
                 alt="${receipt.merchant_name || 'Receipt'}" 
                 class="receipt-thumbnail object-cover enlarge-btn"
                 onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><rect fill=%22%23f1f5f9%22 width=%22100%22 height=%22100%22/><text x=%2250%22 y=%2255%22 text-anchor=%22middle%22 fill=%22%2394a3b8%22 font-size=%2212%22>No Image</text></svg>'">
            <button class="enlarge-icon" title="Enlarge image" data-image="${receipt.image_path}" data-title="${receipt.merchant_name || 'Receipt'}">
                <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v3m0 0v3m0-3h3m-3 0H7"/></svg>
            </button>
        </div>
        <div class="receipt-content">
            <div class="flex justify-between items-start mb-2">
                <div>
                    <div class="receipt-merchant truncate">${receipt.merchant_name || 'Unknown Merchant'}</div>
                    <div class="receipt-date">${UI.Format.date(receipt.transaction_date)}</div>
                </div>
                <span class="badge ${statusClass}">${receipt.status}</span>
            </div>
            <div class="flex justify-between items-end">
                <div class="receipt-amount">${UI.Format.currency(receipt.total_amount, receipt.currency)}</div>
                ${receipt.confidence_score ? `<div class="text-xs text-slate-400">Confidence: ${UI.Format.confidence(receipt.confidence_score)}</div>` : ''}
            </div>
        </div>
    `;
    
    // Add enlarge button event listener
    const enlargeBtn = card.querySelector('.enlarge-btn');
    const iconBtn = card.querySelector('.enlarge-icon');
    if (enlargeBtn) {
        enlargeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            UI.Modal.showImage(receipt.image_path, receipt.merchant_name);
        });
    }
    if (iconBtn) {
        iconBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            UI.Modal.showImage(receipt.image_path, receipt.merchant_name);
        });
    }
    
    return card;
}

async function editReceipt(id) {
    try {
        showLoading('Loading receipt details...');
        const response = await API.receipts.get(id);
        const receipt = response.receipt;
        
        hideLoading();
        
        UI.Modal.showEditReceipt(receipt, async (receiptId, data) => {
            try {
                showLoading('Saving changes...');
                await API.receipts.update(receiptId, data);
                hideLoading();
                showToast('Receipt updated successfully', 'success');
                loadReceipts(true);
            } catch (error) {
                hideLoading();
                console.error('Update failed:', error);
                showToast(error.message || 'Failed to update receipt', 'error');
            }
        }, async (receiptId) => {
            try {
                showLoading('Re-analyzing receipt...');
                await API.receipts.extract(receiptId);
                hideLoading();
                showToast('Receipt re-analyzed! Reload to see updated data.', 'success');
                setTimeout(() => loadReceipts(true), 1000);
            } catch (error) {
                hideLoading();
                console.error('Re-extract failed:', error);
                showToast(error.message || 'Failed to re-analyze receipt', 'error');
            }
        });
        
    } catch (error) {
        hideLoading();
        console.error('Failed to load receipt:', error);
        showToast(error.message || 'Failed to load receipt details', 'error');
    }
}

// ============================================
// Upload Handler
// ============================================

function handleFileSelect(files) {
    if (!files || files.length === 0) return;
    
    const file = files[0];
    if (!file.type.startsWith('image/')) {
        showToast('Please select an image file', 'error');
        return;
    }
    
    uploadFile(file);
}

function uploadFile(file) {
    UI.Loading.show('Uploading receipt...');
    
    API.upload(file, (percent) => {
        UI.Loading.show(`Uploading... ${percent}%`);
    }).then(result => {
        UI.Loading.hide();
        showToast('Receipt uploaded! Processing...', 'success');
        setTimeout(() => loadReceipts(true), 1500);
    }).catch(error => {
        UI.Loading.hide();
        console.error('Upload failed:', error);
        showToast(error.message || 'Upload failed', 'error');
    });
}

// ============================================
// Event Listeners
// ============================================

if (uploadArea) {
    uploadArea.addEventListener('click', () => fileInput.click());
    uploadArea.addEventListener('dragover', (e) => {
        e.preventDefault();
        uploadArea.classList.add('drag-over');
    });
    uploadArea.addEventListener('dragleave', () => {
        uploadArea.classList.remove('drag-over');
    });
    uploadArea.addEventListener('drop', (e) => {
        e.preventDefault();
        uploadArea.classList.remove('drag-over');
        handleFileSelect(e.dataTransfer.files);
    });
}

if (fileInput) {
    fileInput.addEventListener('change', (e) => handleFileSelect(e.target.files));
}

if (searchInput) {
    searchInput.addEventListener('input', () => {
        currentPage = 1;
        loadReceipts(false);
    });
}

if (filterStatus) {
    filterStatus.addEventListener('change', () => {
        currentPage = 1;
        loadReceipts(false);
    });
}

// Infinite scroll
if (receiptsList) {
    receiptsList.addEventListener('scroll', () => {
        const { scrollTop, scrollHeight, clientHeight } = receiptsList;
        if (scrollTop + clientHeight >= scrollHeight - 100 && !isLoading) {
            loadReceipts(true);
        }
    });
}

// ============================================
// Init
// ============================================
document.addEventListener('DOMContentLoaded', () => {
    loadReceipts();
});
