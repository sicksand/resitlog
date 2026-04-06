/**
 * UI Utilities for ResitLog
 * Handles Modals, Loading, Toasts, and Formatting
 */

// Global UI namespace - will be assigned at the bottom

/* ============================================
   Modal
   ============================================ */

const Modal = {
    overlay: null,
    content: null,
    options: null,
    
    init() {
        if (this.overlay) return;
        this.overlay = document.createElement('div');
        this.overlay.id = 'modal-overlay';
        this.overlay.style.cssText = `
            position: fixed; top: 0; left: 0; right: 0; bottom: 0;
            background: rgba(0,0,0,0.5);
            display: flex; align-items: center; justify-content: center;
            z-index: 1000;
            opacity: 0; visibility: hidden;
            transition: opacity 0.2s;
        `;
        this.overlay.addEventListener('click', (e) => {
            if (e.target === this.overlay && this.options?.closeOnBackdrop !== false) {
                this.close();
            }
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.overlay && this.overlay.style.visibility === 'visible') {
                this.close();
            }
        });
        document.body.appendChild(this.overlay);
    },
    
    show(htmlContent, options = {}) {
        this.init();
        this.options = options;
        this.overlay.innerHTML = '';
        this.content = document.createElement('div');
        this.content.innerHTML = htmlContent;
        this.overlay.appendChild(this.content);
        this.overlay.style.visibility = 'visible';
        this.overlay.offsetHeight; // trigger reflow
        this.overlay.style.opacity = '1';
        document.body.style.overflow = 'hidden';
    },
    
    close() {
        if (!this.overlay) return;
        this.overlay.style.opacity = '0';
        setTimeout(() => {
            if (this.overlay) {
                this.overlay.style.visibility = 'hidden';
                document.body.style.overflow = '';
            }
        }, 200);
    },
    
    showEditReceipt(receipt, onSave, onExtract = null) {
        const content = `
            <div class="bg-white rounded-2xl shadow-xl max-w-lg w-full mx-4 overflow-hidden">
                <div class="flex items-center justify-between p-6 border-b border-slate-200">
                    <h3 class="text-lg font-semibold text-slate-900">Edit Receipt</h3>
                    <div class="flex items-center gap-3">
                        ${onExtract ? `<button class="btn btn-secondary text-sm px-3 py-2" id="reanalyze-btn" title="Re-analyze with GLMOCR">🔄 Re-analyze</button>` : ''}
                        <button class="text-slate-400 hover:text-slate-600 text-2xl" onclick="Modal.close()">×</button>
                    </div>
                </div>
                <div class="p-6">
                    <form id="edit-receipt-form">
                        <div class="form-group">
                            <label class="form-label">Merchant Name</label>
                            <input type="text" class="form-input" name="merchant_name" value="${receipt.merchant_name || ''}" required>
                        </div>
                        <div class="form-group">
                            <label class="form-label">Transaction Date</label>
                            <input type="date" class="form-input" name="transaction_date" value="${receipt.transaction_date || ''}" required>
                        </div>
                        <div class="form-group">
                            <label class="form-label">Total Amount</label>
                            <div class="flex items-center gap-2">
                                <select class="form-input w-24" name="currency">
                                    <option value="MYR" ${receipt.currency === 'MYR' ? 'selected' : ''}>MYR</option>
                                    <option value="USD" ${receipt.currency === 'USD' ? 'selected' : ''}>USD</option>
                                    <option value="SGD" ${receipt.currency === 'SGD' ? 'selected' : ''}>SGD</option>
                                    <option value="EUR" ${receipt.currency === 'EUR' ? 'selected' : ''}>EUR</option>
                                    <option value="GBP" ${receipt.currency === 'GBP' ? 'selected' : ''}>GBP</option>
                                </select>
                                <input type="number" step="0.01" class="form-input flex-1" name="total_amount" value="${receipt.total_amount || ''}" required>
                            </div>
                        </div>
                        <div class="form-group">
                            <label class="form-label">Status</label>
                            <select class="form-input" name="status">
                                <option value="pending" ${receipt.status === 'pending' ? 'selected' : ''}>Pending</option>
                                <option value="reviewing" ${receipt.status === 'reviewing' ? 'selected' : ''}>Reviewing</option>
                                <option value="verified" ${receipt.status === 'verified' ? 'selected' : ''}>Verified</option>
                                <option value="rejected" ${receipt.status === 'rejected' ? 'selected' : ''}>Rejected</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label class="form-label">Extraction Notes</label>
                            <textarea class="form-input" name="extraction_notes" rows="2" placeholder="Any issues with extraction...">${receipt.extraction_notes || ''}</textarea>
                        </div>
                    </form>
                </div>
                <div class="p-6 flex items-center gap-3 border-t border-slate-200 bg-slate-50">
                    <div id="extract-status" class="mr-auto p-2 rounded text-sm font-medium"></div>
                    <button class="btn btn-secondary" onclick="Modal.close()">Cancel</button>
                    <button class="btn btn-primary" id="save-receipt-btn">Save Changes</button>
                </div>
            </div>
        `;
        
        this.show(content, { closeOnBackdrop: true });
        
        // Save button
        const saveBtn = document.getElementById('save-receipt-btn');
        if (saveBtn) {
            saveBtn.addEventListener('click', (e) => {
                e.preventDefault();
                const form = document.getElementById('edit-receipt-form');
                if (!form) return;
                const data = {
                    merchant_name: form.merchant_name.value,
                    transaction_date: form.transaction_date.value,
                    currency: form.currency.value,
                    total_amount: parseFloat(form.total_amount.value) || 0,
                    status: form.status.value,
                    extraction_notes: form.extraction_notes.value
                };
                onSave(receipt.id, data);
            });
        }
        
        // Re-analyze button
        if (onExtract) {
            const reanalyzeBtn = document.getElementById('reanalyze-btn');
            if (reanalyzeBtn) {
                reanalyzeBtn.addEventListener('click', async () => {
                    try {
                        UI.Loading.show('Re-analyzing receipt with GLMOCR...');
                        await onExtract(receipt.id);
                        UI.Loading.hide();
                        const statusDiv = document.getElementById('extract-status');
                        if (statusDiv) {
                            statusDiv.textContent = '✅ Re-analysis complete! Data updated.';
                            statusDiv.className = 'mr-auto p-3 rounded text-sm font-medium bg-green-100 text-green-800 border border-green-200';
                        } else {
                            UI.Toast.success('Receipt re-analyzed! Reload to see updated data.');
                        }
                    } catch (error) {
                        UI.Loading.hide();
                        const statusDiv = document.getElementById('extract-status');
                        if (statusDiv) {
                            const errMsg = error.message || 'Failed to re-analyze receipt';
                            statusDiv.textContent = `❌ Error: ${errMsg}`;
                            statusDiv.className = 'mr-auto p-3 rounded text-sm font-medium bg-red-100 text-red-800 border border-red-200';
                            if (error.raw || error.isHtml) {
                                const details = document.createElement('details');
                                details.innerHTML = `<summary class="cursor-pointer text-xs mt-2">Show technical details</summary><pre class="text-xs mt-1 whitespace-pre-wrap break-all">${JSON.stringify(error, null, 2)}</pre>`;
                                statusDiv.appendChild(details);
                            }
                        } else {
                            UI.Toast.error(errMsg);
                        }
                    }
                });
            }
        }
    },
    
    showImage(imageUrl, title = 'Receipt') {
        const content = `
            <div class="bg-white rounded-2xl shadow-xl max-w-4xl mx-4 overflow-hidden">
                <div class="flex items-center justify-between p-4 border-b border-slate-200">
                    <h3 class="text-lg font-semibold text-slate-900">${title}</h3>
                    <button class="text-slate-400 hover:text-slate-600 text-2xl" onclick="Modal.close()">×</button>
                </div>
                <div class="p-4 flex justify-center bg-slate-900">
                    <img src="${imageUrl}" alt="${title}" style="max-width: 100%; max-height: 85vh; object-fit: contain;">
                </div>
            </div>
        `;
        this.show(content, { closeOnBackdrop: true });
    }
};

/* ============================================
   Loading
   ============================================ */
const Loading = {
    overlay: null,
    
    init() {
        if (this.overlay) return;
        this.overlay = document.createElement('div');
        this.overlay.id = 'loading-overlay';
        this.overlay.style.cssText = `
            position: fixed; top: 0; left: 0; right: 0; bottom: 0;
            background: rgba(255,255,255,0.7);
            display: flex; align-items: center; justify-content: center;
            z-index: 2000;
            opacity: 0; visibility: hidden;
            transition: opacity 0.2s;
        `;
        this.overlay.innerHTML = `
            <div style="background: white; padding: 20px 30px; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.15); text-align: center;">
                <svg class="animate-spin" style="width: 32px; height: 32px; margin: 0 auto 10px; border: 3px solid #e2e8f0; border-top-color: #3b82f6; border-radius: 50%;" viewBox="0 0 24 24"></svg>
                <div class="text-slate-600 font-medium" id="loading-text">Loading...</div>
            </div>
        `;
        document.body.appendChild(this.overlay);
    },
    
    show(message = 'Loading...') {
        this.init();
        const textEl = this.overlay.querySelector('#loading-text');
        if (textEl) textEl.textContent = message;
        this.overlay.style.visibility = 'visible';
        this.overlay.offsetHeight;
        this.overlay.style.opacity = '1';
        document.body.style.overflow = 'hidden';
    },
    
    hide() {
        if (!this.overlay) return;
        this.overlay.style.opacity = '0';
        setTimeout(() => {
            if (this.overlay) this.overlay.style.visibility = 'hidden';
            document.body.style.overflow = '';
        }, 200);
    }
};

/* ============================================
   Toast Notifications
   ============================================ */
const Toast = {
    container: null,
    
    init() {
        if (this.container) return;
        this.container = document.createElement('div');
        this.container.id = 'toast-container';
        this.container.style.cssText = `
            position: fixed; top: 20px; right: 20px; z-index: 3000;
            display: flex; flex-direction: column; gap: 10px; max-width: 320px;
        `;
        document.body.appendChild(this.container);
    },
    
    show(message, type = 'info', duration = 4000) {
        this.init();
        const toast = document.createElement('div');
        const styles = {
            success: { bg: '#dcfce7', border: '#16a34a', text: '#14532d' },
            error:   { bg: '#fee2e2', border: '#dc2626', text: '#7f1d1d' },
            info:    { bg: '#dbeafe', border: '#2563eb', text: '#1e40af' }
        };
        const s = styles[type] || styles.info;
        toast.style.cssText = `
            background: ${s.bg}; color: ${s.text};
            padding: 12px 16px; border-radius: 6px;
            border-left: 4px solid ${s.border};
            box-shadow: 0 2px 8px rgba(0,0,0,0.1);
            font-size: 14px; line-height: 1.4;
            animation: slideIn 0.3s ease-out;
        `;
        toast.textContent = message;
        this.container.appendChild(toast);
        if (duration > 0) {
            setTimeout(() => {
                toast.style.opacity = '0';
                toast.style.transform = 'translateX(100%)';
                toast.style.transition = 'all 0.3s';
                setTimeout(() => toast.remove(), 300);
            }, duration);
        }
        return toast;
    },
    
    success(message, duration = 3000) {
        this.show(message, 'success', duration);
    },
    
    error(message, duration = 5000) {
        this.show(message, 'error', duration);
    },

    info(message, duration = 3000) {
        this.show(message, 'info', duration);
    },

    // Alias for backward compatibility
    warning(message, duration = 5000) {
        this.show(message, 'error', duration);  // treat warning as error style
    }
};

// Slide-in animation
const animStyle = document.createElement('style');
animStyle.textContent = `
    @keyframes slideIn {
        from { opacity: 0; transform: translateX(100%); }
        to { opacity: 1; transform: translateX(0); }
    }
`;
document.head.appendChild(animStyle);

/* ============================================
   Format Utilities
   ============================================ */
const Format = {
    date(value) {
        if (!value) return '-';
        // Treat as local date (no timezone shift)
        const d = new Date(value + 'T00:00:00');
        return d.toLocaleDateString('en-GB'); // DD/MM/YYYY
    },
    
    currency(value, currency = 'USD') {
        if (value == null) return '-';
        return new Intl.NumberFormat('en-MY', {
            style: 'currency',
            currency: currency,
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        }).format(value);
    },
    
    confidence(score) {
        if (score == null) return '-';
        const pct = Math.round(score * 100);
        return `${pct}%`;
    }
};

/* ============================================
   Export Global
   ============================================ */
window.UI = {
    Modal,
    Loading,
    Toast,
    Format
};
