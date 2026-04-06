/**
 * Upload JavaScript
 * Handles receipt image upload, camera capture, and AI processing
 */

// Debug logging - show on screen in debug panel
function debugLog(...args) {
    const timestamp = new Date().toLocaleTimeString();
    const message = args.map(arg => 
        typeof arg === 'object' ? JSON.stringify(arg) : String(arg)
    ).join(' ');
    
    console.log(`[UPLOAD] ${message}`);
    
    try {
        const debugPanel = document.getElementById('debug-panel');
        const debugLogs = document.getElementById('debug-logs');
        const showBtn = document.getElementById('show-debug-btn');
        
        if (debugLogs) {
            const entry = document.createElement('div');
            entry.style.marginBottom = '2px';
            entry.innerHTML = `<span style="color: #888;">[${timestamp}]</span> <span style="color: #00ff00;">${message}</span>`;
            debugLogs.appendChild(entry);
            debugLogs.scrollTop = debugLogs.scrollHeight;
            
            if (debugPanel && debugPanel.style.display === 'none') {
                debugPanel.style.display = 'block';
            }
            if (showBtn) showBtn.style.display = 'none';
        }
    } catch (e) {}
}

// State
let selectedFile = null;
let lastUploadedReceipt = null;

// DOM Elements
const elements = {
    dropZone: null,
    fileInput: null,
    previewContainer: null,
    previewImage: null,
    previewFilename: null,
    previewFilesize: null,
    uploadBtn: null,
    // processingStatus: null,  // REMOVED
    // processingMessage: null,
    // progressBar: null,
    // progressPercent: null,
    resultsCard: null,
    confidenceBadge: null,
    recentUploads: null,
    cameraTrigger: null,
    cameraModal: null,
    cameraVideo: null,
    cameraCanvas: null,
    cameraFlash: null,
    capturePreview: null,
    previewCaptured: null,
    captureControls: null,
    previewControls: null,
    switchCameraBtn: null
};

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    debugLog('DOMContentLoaded fired');
    
    // Show status bar
    const statusBar = document.getElementById('connection-status');
    const statusMsg = document.getElementById('status-message');
    if (statusBar && statusMsg) {
        statusBar.style.display = 'block';
        statusMsg.textContent = 'Page loaded, checking authentication...';
    }
    
    if (!API.auth.isLoggedIn()) {
        debugLog('Not logged in, redirecting to /login');
        if (statusMsg) statusMsg.textContent = 'Not logged in, redirecting...';
        setTimeout(() => window.location.href = '/login', 1000);
        return;
    }
    
    debugLog('User is logged in');
    if (statusMsg) statusMsg.textContent = '✅ Authenticated. Ready to upload!';
    
    setTimeout(() => {
        if (statusBar) statusBar.style.display = 'none';
    }, 3000);

    elements.dropZone = document.getElementById('drop-zone');
    elements.fileInput = document.getElementById('file-input');
    elements.previewContainer = document.getElementById('preview-container');
    elements.previewImage = document.getElementById('preview-image');
    elements.previewFilename = document.getElementById('preview-filename');
    elements.previewFilesize = document.getElementById('preview-filesize');
    elements.uploadBtn = document.getElementById('upload-btn');
    // Removed processing modal elements
    elements.resultsCard = document.getElementById('results-card');
    elements.confidenceBadge = document.getElementById('confidence-badge');
    elements.recentUploads = document.getElementById('recent-uploads');
    elements.cameraTrigger = document.getElementById('camera-trigger');
    elements.cameraModal = document.getElementById('camera-modal');
    elements.cameraVideo = document.getElementById('camera-video');
    elements.cameraCanvas = document.getElementById('camera-canvas');
    elements.cameraFlash = document.getElementById('camera-flash');
    elements.capturePreview = document.getElementById('capture-preview');
    elements.previewCaptured = document.getElementById('preview-captured');
    elements.captureControls = document.getElementById('capture-controls');
    elements.previewControls = document.getElementById('preview-controls');
    elements.switchCameraBtn = document.getElementById('switch-camera-btn');

    Camera.init(elements.cameraVideo, elements.cameraCanvas);

    setupDropZone();
    setupFileInput();
    setupCamera();
    
    loadRecentUploads();
    debugLog('Upload page initialized');
});

// ============================================
// Camera Functions
// ============================================

function setupCamera() {
    if (!Camera.isAvailable()) {
        elements.cameraTrigger.classList.add('hidden');
    }

    Camera.hasMultipleCameras().then(hasMultiple => {
        if (hasMultiple) {
            elements.switchCameraBtn.classList.remove('hidden');
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !elements.cameraModal.classList.contains('hidden')) {
            closeCamera();
        }
    });
}

async function openCamera() {
    try {
        UI.Loading.show('Starting camera...');
        await Camera.start();
        elements.cameraModal.classList.remove('hidden');
        elements.captureControls.classList.remove('hidden');
        elements.previewControls.classList.add('hidden');
        elements.capturePreview.classList.add('hidden');
        UI.Loading.hide();
    } catch (error) {
        UI.Loading.hide();
        UI.Toast.error(error.message);
    }
}

function closeCamera() {
    Camera.stop();
    elements.cameraModal.classList.add('hidden');
}

async function switchCamera() {
    try {
        await Camera.switchCamera();
    } catch (error) {
        UI.Toast.error('Failed to switch camera');
    }
}

async function capturePhoto() {
    elements.cameraFlash.classList.remove('hidden');
    setTimeout(() => {
        elements.cameraFlash.classList.add('hidden');
    }, 100);

    try {
        const file = await Camera.capture();
        const previewDataUrl = Camera.capturePreview();
        elements.previewCaptured.src = previewDataUrl;
        
        elements.captureControls.classList.add('hidden');
        elements.previewControls.classList.remove('hidden');
        elements.capturePreview.classList.remove('hidden');
        
        selectedFile = file;
        showFilePreview(file);
        
    } catch (error) {
        UI.Toast.error('Failed to capture photo');
    }
}

function retakePhoto() {
    elements.captureControls.classList.remove('hidden');
    elements.previewControls.classList.add('hidden');
    elements.capturePreview.classList.add('hidden');
    selectedFile = null;
    elements.previewContainer.classList.add('hidden');
    elements.uploadBtn.disabled = true;
}

function usePhoto() {
    closeCamera();
    if (selectedFile) {
        UI.Toast.success('Photo captured! Click "Analyze Receipt" to process.');
    }
}

// ============================================
// File Upload Functions
// ============================================

function setupDropZone() {
    elements.dropZone.addEventListener('click', () => {
        elements.fileInput.click();
    });

    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        elements.dropZone.addEventListener(eventName, preventDefaults, false);
    });

    ['dragenter', 'dragover'].forEach(eventName => {
        elements.dropZone.addEventListener(eventName, () => {
            elements.dropZone.classList.add('drag-over');
        }, false);
    });

    ['dragleave', 'drop'].forEach(eventName => {
        elements.dropZone.addEventListener(eventName, () => {
            elements.dropZone.classList.remove('drag-over');
        }, false);
    });

    elements.dropZone.addEventListener('drop', handleDrop, false);
}

function preventDefaults(e) {
    e.preventDefault();
    e.stopPropagation();
}

function handleDrop(e) {
    const files = e.dataTransfer.files;
    if (files.length > 0) {
        handleFileSelect(files[0]);
    }
}

function setupFileInput() {
    elements.fileInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
            handleFileSelect(e.target.files[0]);
        }
    });
}

function handleFileSelect(file) {
    debugLog('File selected:', file.name, 'size:', file.size, 'type:', file.type);
    
    const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!validTypes.includes(file.type)) {
        debugLog('Invalid file type:', file.type);
        UI.Toast.error('Please select a valid image file (JPEG, PNG, WebP, or GIF)');
        return;
    }

    if (file.size > 10 * 1024 * 1024) {
        debugLog('File too large:', file.size);
        UI.Toast.error('File size must be less than 10MB');
        return;
    }

    selectedFile = file;
    showFilePreview(file);
}

function showFilePreview(file) {
    debugLog('Showing preview for:', file.name);
    const reader = new FileReader();
    reader.onload = (e) => {
        elements.previewImage.src = e.target.result;
        elements.previewFilename.textContent = file.name;
        elements.previewFilesize.textContent = UI.Format.fileSize(file.size);
        elements.previewContainer.classList.remove('hidden');
        elements.uploadBtn.disabled = false;
        debugLog('Preview shown, upload button enabled');
    };
    reader.readAsDataURL(file);
}

function clearSelection() {
    selectedFile = null;
    elements.fileInput.value = '';
    elements.previewContainer.classList.add('hidden');
    elements.uploadBtn.disabled = true;
    debugLog('Selection cleared');
}

async function uploadReceipt() {
    debugLog('Upload function called');
    debugLog('selectedFile:', selectedFile ? { name: selectedFile.name, size: selectedFile.size } : null);
    
    if (!selectedFile) {
        debugLog('No file selected, aborting');
        UI.Toast.error('Please select a file first');
        return;
    }

    debugLog('Showing loading overlay');
    UI.Loading.show('Uploading receipt...');
    
    elements.resultsCard.classList.add('hidden');
    elements.uploadBtn.disabled = true;
    
    // Create progress indicator
    const progressContainer = document.createElement('div');
    progressContainer.id = 'upload-progress';
    progressContainer.className = 'mt-4 p-4 bg-slate-50 rounded-lg border border-slate-200';
    progressContainer.innerHTML = `
        <div class="flex items-center gap-3 mb-2">
            <div class="animate-spin w-5 h-5 border-2 border-primary border-t-transparent rounded-full"></div>
            <span class="text-sm font-medium text-slate-700" id="progress-text">Processing receipt with AI...</span>
        </div>
        <div class="w-full bg-slate-200 rounded-full h-2">
            <div id="progress-bar" class="bg-primary h-2 rounded-full transition-all duration-300" style="width: 0%"></div>
        </div>
        <p class="text-xs text-slate-500 mt-2" id="progress-status">Initializing OCR engine...</p>
    `;
    elements.uploadBtn.parentNode.insertBefore(progressContainer, elements.uploadBtn.nextSibling);
    
    let progressStep = 0;
    const progressSteps = [
        { text: 'Uploading image...', status: 'Uploading image to server...' },
        { text: 'Analyzing receipt...', status: 'Running AI OCR analysis...' },
        { text: 'Extracting data...', status: 'Extracting merchant, date, amounts...' },
        { text: 'Calculating totals...', status: 'Processing line items and totals...' },
        { text: 'Finalizing...', status: 'Generating confidence scores...' }
    ];
    
    function updateProgress(step) {
        const idx = Math.min(step, progressSteps.length - 1);
        document.getElementById('progress-text').textContent = progressSteps[idx].text;
        document.getElementById('progress-status').textContent = progressSteps[idx].status;
        document.getElementById('progress-bar').style.width = `${((idx + 1) / progressSteps.length) * 100}%`;
    }
    
    try {
        debugLog('Calling API.receipts.upload...');
        updateProgress(0);
        
        const response = await API.receipts.upload(selectedFile);
        debugLog('Upload response received:', response);
        
        const receiptId = response.receipt.id;
        debugLog('Receipt ID:', receiptId);
        updateProgress(1);
        
        // Poll for OCR completion (max 60 seconds)
        const maxWaitTime = 60000;
        const pollInterval = 2000;
        const startTime = Date.now();
        let receiptData = null;
        let attempts = 0;
        
        while (Date.now() - startTime < maxWaitTime) {
            attempts++;
            
            try {
                debugLog(`Polling receipt ${receiptId}, attempt ${attempts}`);
                const detail = await API.receipts.get(receiptId);
                receiptData = detail.receipt;
                debugLog('Poll response status:', receiptData.status, 'merchant:', receiptData.merchant_name);
                
                // Update progress based on time elapsed
                const elapsed = Date.now() - startTime;
                if (elapsed > 5000) updateProgress(2);
                if (elapsed > 15000) updateProgress(3);
                
                if (receiptData.status !== 'pending') {
                    debugLog('OCR complete! Status:', receiptData.status);
                    updateProgress(4);
                    break;
                }
            } catch (pollError) {
                debugLog('Polling error:', pollError.message || pollError);
            }
            
            await new Promise(resolve => setTimeout(resolve, pollInterval));
        }
        
        // Remove progress indicator
        progressContainer.remove();
        UI.Loading.hide();
        
        if (!receiptData) {
            debugLog('No receipt data received');
            UI.Toast.error('Failed to retrieve receipt data');
            elements.uploadBtn.disabled = false;
            return;
        }
        
        if (receiptData.status === 'pending' && Date.now() - startTime >= maxWaitTime) {
            debugLog('Timeout - OCR still pending');
            UI.Toast.info('OCR is still processing. You can view it in the dashboard later.');
            elements.uploadBtn.disabled = false;
            lastUploadedReceipt = receiptData;
            addToRecentUploads(receiptData);
            return;
        }
        
        // Processing complete
        setTimeout(() => {
            debugLog('Populating form with data');
            populateExtractedForm(receiptData, { issues: receiptData.extraction_notes ? [receiptData.extraction_notes] : [] });
            
            elements.resultsCard.classList.remove('hidden');
            elements.uploadBtn.disabled = false;
            
            setTimeout(() => {
                elements.resultsCard.scrollIntoView({ behavior: 'smooth' });
            }, 100);
            
            lastUploadedReceipt = receiptData;
            addToRecentUploads(receiptData);
            
            UI.Toast.success('Receipt processed successfully!');
            debugLog('Upload flow completed successfully');
        }, 500);
        
    } catch (error) {
        debugLog('Upload failed:', error.message || error);
        debugLog('Full error:', error);
        progressContainer.remove();
        UI.Loading.hide();
        elements.uploadBtn.disabled = false;
        
        UI.Toast.error(error.message || 'Failed to upload receipt. Please try again.');
    }
}

// Progress functions removed (no modal)

function populateExtractedForm(receipt, extraction) {
    debugLog('Populating form with receipt:', receipt);
    
    document.getElementById('result-merchant').value = receipt.merchant_name || '';
    document.getElementById('result-category').value = receipt.merchant_category || '';
    document.getElementById('result-date').value = receipt.transaction_date || '';
    document.getElementById('result-currency').value = receipt.currency || 'MYR';
    document.getElementById('result-subtotal').value = receipt.subtotal || '';
    document.getElementById('result-tax').value = receipt.tax_amount || '';
    document.getElementById('result-tip').value = receipt.tip_amount || '';
    document.getElementById('result-total').value = receipt.total_amount || '';
    
    // Confidence badge
    if (receipt.confidence_score) {
        const confidence = Math.round(receipt.confidence_score * 100);
        let badgeClass = 'badge-verified';
        if (confidence < 70) badgeClass = 'badge-pending';
        else if (confidence < 90) badgeClass = 'badge-reviewing';
        
        elements.confidenceBadge.className = `badge ${badgeClass}`;
        elements.confidenceBadge.textContent = `Confidence: ${confidence}%`;
    } else {
        elements.confidenceBadge.className = 'badge badge-pending';
        elements.confidenceBadge.textContent = 'Confidence: --';
    }
    
    // Line items display
    const itemsSection = document.getElementById('items-section');
    const itemsList = document.getElementById('items-list');
    if (receipt.items && receipt.items.length > 0) {
        itemsSection.classList.remove('hidden');
        itemsList.innerHTML = `
            <table class="min-w-full divide-y divide-slate-200">
                <thead class="bg-slate-50">
                    <tr>
                        <th class="px-3 py-2 text-left text-xs font-medium text-slate-500 uppercase">Item</th>
                        <th class="px-3 py-2 text-right text-xs font-medium text-slate-500 uppercase">Qty</th>
                        <th class="px-3 py-2 text-right text-xs font-medium text-slate-500 uppercase">Price</th>
                        <th class="px-3 py-2 text-right text-xs font-medium text-slate-500 uppercase">Total</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-200">
                    ${receipt.items.map(item => `
                        <tr>
                            <td class="px-3 py-2 text-sm text-slate-900">${item.name || 'Unknown'}</td>
                            <td class="px-3 py-2 text-sm text-slate-600 text-right">${item.quantity || 1}</td>
                            <td class="px-3 py-2 text-sm text-slate-600 text-right">${formatCurrency(item.price, receipt.currency)}</td>
                            <td class="px-3 py-2 text-sm text-slate-900 text-right font-medium">${formatCurrency(item.total, receipt.currency)}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;
    } else {
        itemsSection.classList.add('hidden');
    }
    
    // Extraction notes
    const notesEl = document.getElementById('extraction-notes');
    const issues = extraction?.issues || [];
    if (receipt.extraction_notes) {
        issues.unshift(receipt.extraction_notes);
    }
    if (issues.length > 0) {
        document.getElementById('notes-text').textContent = issues.join('; ');
        notesEl.classList.remove('hidden');
    } else {
        notesEl.classList.add('hidden');
    }
}

function formatCurrency(amount, currency = 'MYR') {
    if (!amount) return '-';
    return new Intl.NumberFormat('en-MY', {
        style: 'currency',
        currency: currency,
        minimumFractionDigits: 2
    }).format(amount);
}

async function saveReceipt() {
    const form = document.getElementById('extracted-form');
    const formData = new FormData(form);
    const data = Object.fromEntries(formData.entries());
    
    ['subtotal', 'tax_amount', 'tip_amount', 'total_amount'].forEach(field => {
        if (data[field]) {
            data[field] = parseFloat(data[field]);
        }
    });
    
    data.status = 'verified';
    
    try {
        UI.Loading.show('Saving receipt...');
        
        if (lastUploadedReceipt) {
            await API.receipts.update(lastUploadedReceipt.id, data);
        }
        
        UI.Loading.hide();
        UI.Toast.success('Receipt saved successfully!');
        resetUpload();
        loadRecentUploads();
        
    } catch (error) {
        UI.Loading.hide();
        UI.Toast.error(error.message || 'Failed to save receipt');
    }
}

async function reanalyzeReceipt() {
    if (!lastUploadedReceipt) {
        UI.Toast.error('No receipt to re-analyze');
        return;
    }
    
    try {
        UI.Loading.show('Re-analyzing receipt...');
        elements.resultsCard.classList.add('hidden');
        
        const result = await API.receipts.extract(lastUploadedReceipt.id);
        
        // Poll for completion
        const maxWait = 60000;
        const interval = 2000;
        const start = Date.now();
        
        while (Date.now() - start < maxWait) {
            const detail = await API.receipts.get(lastUploadedReceipt.id);
            const receipt = detail.receipt;
            
            if (receipt.status !== 'pending' && receipt.status !== 'queued' && receipt.status !== 'processing') {
                lastUploadedReceipt = receipt;
                populateExtractedForm(receipt, { issues: receipt.extraction_notes ? [receipt.extraction_notes] : [] });
                elements.resultsCard.classList.remove('hidden');
                UI.Loading.hide();
                UI.Toast.success('Re-analysis complete!');
                return;
            }
            
            await new Promise(r => setTimeout(r, interval));
        }
        
        UI.Loading.hide();
        UI.Toast.info('Re-analysis is taking longer than expected.');
        elements.resultsCard.classList.remove('hidden');
        
    } catch (error) {
        UI.Loading.hide();
        UI.Toast.error('Re-analyze failed: ' + error.message);
        elements.resultsCard.classList.remove('hidden');
    }
}

function resetUpload() {
    clearSelection();
    elements.resultsCard.classList.add('hidden');
    lastUploadedReceipt = null;
    debugLog('Upload reset');
}

function addToRecentUploads(receipt) {
    debugLog('Adding to recent uploads:', receipt.id, receipt.merchant_name);
    
    const card = document.createElement('div');
    card.className = 'card p-4 flex items-center gap-4 fade-in';
    card.innerHTML = `
        <img src="${receipt.image_path}" alt="${receipt.merchant_name || 'Receipt'}" 
             class="w-16 h-16 object-cover rounded-lg"
             onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><rect fill=%22%23f1f5f9%22 width=%22100%22 height=%22100%22/><text x=%2250%22 y=%2255%22 text-anchor=%22middle%22 fill=%22%2394a3b8%22 font-size=%2212%22>No</text></svg>'">
        <div class="flex-1 min-w-0">
            <div class="font-medium text-slate-900 truncate">${receipt.merchant_name || 'Unknown Merchant'}</div>
            <div class="text-sm text-slate-500">${UI.Format.date(receipt.transaction_date)}</div>
        </div>
        <div class="text-right">
            <div class="font-semibold text-slate-900">${UI.Format.currency(receipt.total_amount, receipt.currency)}</div>
            <span class="badge ${
                receipt.status === 'verified' ? 'badge-verified' :
                receipt.status === 'rejected' ? 'badge-error' :
                receipt.status === 'reviewing' ? 'badge-reviewing' :
                'badge-pending'
            }">${receipt.status}</span>
        </div>
    `;
    
    if (elements.recentUploads.firstChild) {
        elements.recentUploads.insertBefore(card, elements.recentUploads.firstChild);
    } else {
        elements.recentUploads.appendChild(card);
    }
}

async function loadRecentUploads() {
    debugLog('Loading recent uploads');
    try {
        const response = await API.receipts.list({ limit: 5 });
        
        elements.recentUploads.innerHTML = '';
        
        if (response.receipts.length === 0) {
            elements.recentUploads.innerHTML = `
                <div class="text-center py-8 text-slate-500">
                    No recent uploads
                </div>
            `;
            return;
        }
        
        response.receipts.forEach(receipt => {
            addToRecentUploads(receipt);
        });
        debugLog('Loaded', response.receipts.length, 'recent uploads');
        
    } catch (error) {
        debugLog('Failed to load recent uploads:', error.message);
    }
}

// ============================================
// Debug utilities
// ============================================

async function testConnection() {
    debugLog('Testing connection...');
    try {
        // Test 1: Check auth
        const profile = await API.auth.getProfile();
        debugLog('Auth OK - User:', profile.user.email);
        
        // Test 2: Check API health
        const healthRes = await fetch('/api/health');
        const health = await healthRes.json();
        debugLog('Health:', health);
        
        UI.Toast.success(`API connection OK!\nUser: ${profile.user.email}\nServer: ${health.appName} (${health.environment})`);
    } catch (error) {
        debugLog('Connection test failed:', error);
        UI.Toast.error(`Connection failed: ${error.message || error}`);
    }
}

