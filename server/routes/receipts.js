/**
 * Receipt Routes
 * Handles receipt upload, processing, retrieval, and management
 */

const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const router = express.Router();

const db = require('../database');
const { authenticateToken } = require('../middleware/auth');
const { extractReceiptData, validateExtraction } = require('../services/ocr');
const { uploadToR2, deleteFromR2 } = require('../services/r2Storage');

// ============================================
// FILE UPLOAD CONFIGURATION
// ============================================

// Ensure uploads directory exists
const UPLOADS_DIR = path.join(__dirname, '..', '..', 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Configure multer for file uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, UPLOADS_DIR);
    },
    filename: (req, file, cb) => {
        // Generate unique filename with timestamp and UUID
        const uniqueName = `${Date.now()}-${uuidv4()}${path.extname(file.originalname)}`;
        cb(null, uniqueName);
    }
});

// File filter for images only
const fileFilter = (req, file, cb) => {
    const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    
    if (allowedMimeTypes.includes(file.mimetype)) {
        cb(null, true);
    } else {
        cb(new Error('Invalid file type. Only JPEG, PNG, WebP, and GIF are allowed.'), false);
    }
};

// Initialize multer with limits
const upload = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: 10 * 1024 * 1024, // 10MB limit
        files: 1
    }
});

// ============================================
// ROUTES
// ============================================

/**
 * POST /api/receipts/upload
 * Upload receipt image - returns immediately, processes OCR in background
 * Requires authentication
 */
router.post('/upload', authenticateToken, upload.single('receipt'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                error: 'Validation error',
                message: 'Please upload a receipt image'
            });
        }

        const file = req.file;
        const r2Key = `receipts/${file.filename}`;

        console.log('[UPLOAD] Starting R2 upload for:', file.filename);

        const r2Result = await uploadToR2(
            fs.readFileSync(path.join(UPLOADS_DIR, file.filename)),
            r2Key,
            file.mimetype
        );

        console.log('[UPLOAD] R2 upload complete:', r2Result.url);

        fs.unlinkSync(path.join(UPLOADS_DIR, file.filename));

        const receipt = db.createReceipt({
            tenant_id: req.user.tenantId,
            user_id: req.user.id,
            original_filename: file.originalname,
            stored_filename: r2Key,
            image_path: r2Result.url,
            file_size: file.size,
            mime_type: file.mimetype,
            status: 'pending',
            extraction_notes: 'Processing...'
        });

        db.createAuditLog({
            tenant_id: req.user.tenantId,
            user_id: req.user.id,
            action: 'RECEIPT_UPLOADED',
            entity_type: 'receipt',
            entity_id: receipt.id,
            details: { filename: file.originalname, r2_key: r2Key },
            ip_address: req.ip
        });

        res.status(201).json({
            message: 'Receipt uploaded successfully',
            receipt: {
                id: receipt.id,
                original_filename: receipt.original_filename,
                image_path: receipt.image_path,
                status: 'pending'
            }
        });

        (async () => {
            try {
                const imageBuffer = await fetch(r2Result.url).then(r => r.arrayBuffer());
                const extractedData = await extractReceiptData(Buffer.from(imageBuffer), file.mimetype);
                const validation = validateExtraction(extractedData);
                const extractionError = !validation.isValid ? validation.issues.join('; ') : null;

                db.updateReceipt(receipt.id, req.user.tenantId, {
                    merchant_name: extractedData?.merchant_name || null,
                    merchant_category: extractedData?.merchant_category || null,
                    transaction_date: extractedData?.transaction_date || null,
                    currency: extractedData?.currency || 'USD',
                    subtotal: extractedData?.subtotal || null,
                    tax_amount: extractedData?.tax_amount || null,
                    tip_amount: extractedData?.tip_amount || null,
                    total_amount: extractedData?.total_amount || null,
                    confidence_score: extractedData?.confidence_score || null,
                    extraction_notes: extractionError,
                    status: extractedData && extractedData.total_amount ? 'reviewing' : 'pending'
                });

                db.createAuditLog({
                    tenant_id: req.user.tenantId,
                    user_id: req.user.id,
                    action: 'RECEIPT_EXTRACTED',
                    entity_type: 'receipt',
                    entity_id: receipt.id,
                    details: { has_ocr: true, confidence: extractedData?.confidence_score },
                    ip_address: req.ip
                });
            } catch (error) {
                console.error('Background OCR error:', error.message);
                db.updateReceipt(receipt.id, req.user.tenantId, {
                    extraction_notes: 'OCR failed: ' + error.message
                });
            }
        })();

    } catch (error) {
        console.error('Upload error:', error);
        console.error('Upload error stack:', error.stack);
        
        if (req.file) {
            const filePath = path.join(UPLOADS_DIR, req.file.filename);
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
            }
        }
        
        res.status(500).json({
            error: 'Server error',
            message: 'An error occurred while uploading the receipt',
            details: error.message
        });
    }
});

/**
 * GET /api/receipts
 * Get all receipts for the authenticated tenant
 * Requires authentication
 */
router.get('/', authenticateToken, (req, res) => {
    try {
        console.log('📋 GET /api/receipts - User:', req.user.email, 'Tenant:', req.user.tenantId);
        
        const {
            search,
            from_date,
            to_date,
            category,
            status,
            page = 1,
            limit = 20
        } = req.query;

        const offset = (parseInt(page) - 1) * parseInt(limit);

        // Debug: check what's in database
        const allReceipts = db.getReceiptsByTenant(req.user.tenantId, { limit: 100, offset: 0 });
        console.log('📋 All receipts (ignoring is_deleted):', allReceipts.length);
        
        const receipts = db.getReceiptsByTenant(req.user.tenantId, {
            search,
            fromDate: from_date,
            toDate: to_date,
            category,
            status,
            limit: parseInt(limit),
            offset
        });
        
        console.log('📋 Found', receipts.length, 'receipts for tenant', req.user.tenantId);
        
        // Get statistics for the tenant
        const stats = db.getReceiptStats(req.user.tenantId);

        res.json({
            receipts: receipts.map(r => ({
                id: r.id,
                original_filename: r.original_filename,
                image_path: r.image_path,
                merchant_name: r.merchant_name,
                merchant_category: r.merchant_category,
                transaction_date: r.transaction_date,
                total_amount: r.total_amount,
                currency: r.currency,
                status: r.status,
                confidence_score: r.confidence_score,
                created_at: r.created_at
            })),
            stats: {
                total_receipts: stats.total_receipts || 0,
                pending_review: (stats.pending_count || 0) + (stats.reviewing_count || 0),
                verified: stats.verified_count || 0,
                total_spent: stats.total_spent || 0,
                avg_confidence: stats.avg_confidence || 0
            },
            pagination: {
                page: parseInt(page),
                limit: parseInt(limit),
                has_more: receipts.length === parseInt(limit)
            }
        });

    } catch (error) {
        console.error('Get receipts error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'An error occurred while fetching receipts'
        });
    }
});

/**
 * GET /api/receipts/:id
 * Get single receipt details
 * Requires authentication
 */
router.get('/:id', authenticateToken, (req, res) => {
    try {
        const receipt = db.getReceiptById(req.params.id, req.user.tenantId);

        if (!receipt) {
            return res.status(404).json({
                error: 'Not found',
                message: 'Receipt not found'
            });
        }

        res.json({
            receipt: {
                id: receipt.id,
                original_filename: receipt.original_filename,
                image_path: receipt.image_path,
                merchant_name: receipt.merchant_name,
                merchant_category: receipt.merchant_category,
                transaction_date: receipt.transaction_date,
                currency: receipt.currency,
                subtotal: receipt.subtotal,
                tax_amount: receipt.tax_amount,
                tip_amount: receipt.tip_amount,
                total_amount: receipt.total_amount,
                status: receipt.status,
                confidence_score: receipt.confidence_score,
                extraction_notes: receipt.extraction_notes,
                uploaded_by_email: receipt.uploaded_by_email,
                created_at: receipt.created_at,
                updated_at: receipt.updated_at,
                verified_at: receipt.verified_at
            }
        });

    } catch (error) {
        console.error('Get receipt error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'An error occurred while fetching the receipt'
        });
    }
});

/**
 * POST /api/receipts/:id/extract
 * Re-extract data from an existing receipt image (background job)
 * Returns immediately, processes in background
 * Requires authentication
 */
router.post('/:id/extract', authenticateToken, async (req, res) => {
    console.log(`[EXTRACT] Received request for receipt ${req.params.id} from user ${req.user.email}`);
    try {
        const { id } = req.params;
        
        // Check if receipt exists and belongs to tenant
        const existing = db.getReceiptById(id, req.user.tenantId);
        if (!existing) {
            console.log(`[EXTRACT] Receipt ${id} not found for tenant ${req.user.tenantId}`);
            return res.status(404).json({
                error: 'Not found',
                message: 'Receipt not found'
            });
        }
        
        console.log(`[EXTRACT] Found receipt: ${existing.original_filename}, image: ${existing.image_path}`);
        
        const imageUrl = existing.image_path;
        
        if (!imageUrl) {
            return res.status(404).json({
                error: 'Not found',
                message: 'Receipt image URL not found'
            });
        }
        
        console.log(`[EXTRACT] Image exists, starting background job`);
        
        // Update status to processing
        db.updateReceipt(id, req.user.tenantId, {
            status: 'reviewing',
            extraction_notes: 'Processing...'
        });
        
        // Start background extraction (don't await)
        (async () => {
            try {
                console.log(`[EXTRACT] Background job fetching image from: ${imageUrl}`);
                const imageResponse = await fetch(imageUrl);
                const imageBuffer = Buffer.from(await imageResponse.arrayBuffer());
                const mimeType = existing.mime_type || 'image/jpeg';
                
                console.log(`[EXTRACT] Calling extractReceiptData...`);
                // Extract data using OCR
                const extractedData = await extractReceiptData(imageBuffer, mimeType);
                console.log(`[EXTRACT] OCR completed:`, {
                    merchant: extractedData?.merchant_name,
                    date: extractedData?.transaction_date,
                    total: extractedData?.total_amount
                });
                
                // Validate extraction quality
                const validation = validateExtraction(extractedData);
                let extractionError = null;
                if (validation.issues && validation.issues.length > 0) {
                    extractionError = validation.issues.join('; ');
                }
                
                console.log(`[EXTRACT] Updating receipt in DB`);
                // Update the receipt with extracted data
                const updated = db.updateReceipt(id, req.user.tenantId, {
                    merchant_name: extractedData?.merchant_name || null,
                    merchant_category: extractedData?.merchant_category || null,
                    transaction_date: extractedData?.transaction_date || null,
                    currency: extractedData?.currency || 'USD',
                    subtotal: extractedData?.subtotal || null,
                    tax_amount: extractedData?.tax_amount || null,
                    tip_amount: extractedData?.tip_amount || null,
                    total_amount: extractedData?.total_amount || null,
                    confidence_score: extractedData?.confidence_score || null,
                    extraction_notes: extractionError,
                    status: extractedData && extractedData.total_amount ? 'reviewing' : 'pending'
                });
                
                console.log(`[EXTRACT] Receipt updated, new status:`, { id, status: extractedData?.total_amount ? 'reviewing' : 'pending' });
                
                // Log the extraction
                db.createAuditLog({
                    tenant_id: req.user.tenantId,
                    user_id: req.user.id,
                    action: 'RECEIPT_EXTRACTED',
                    entity_type: 'receipt',
                    entity_id: id,
                    details: { 
                        has_ocr: true,
                        confidence: extractedData?.confidence_score,
                        had_data: !!existing.merchant_name
                    },
                    ip_address: req.ip
                });
                
            } catch (error) {
                console.error(`[EXTRACT] Background extraction error:`, error);
                // Set status back to pending and save error message
                db.updateReceipt(id, req.user.tenantId, {
                    status: 'pending',
                    extraction_notes: 'Extraction failed: ' + error.message
                });
            }
        })();
        
        console.log(`[EXTRACT] Returning immediate response`);
        res.json({
            message: 'Receipt processing started',
            status: 'processing',
            receipt_id: id
        });
        
    } catch (error) {
        console.error('Extract receipt error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'Failed to start extraction: ' + error.message
        });
    }
});

/**
 * PUT /api/receipts/:id
 * Update receipt data (for manual corrections)
 * Requires authentication
 */
router.put('/:id', authenticateToken, (req, res) => {
    try {
        const { id } = req.params;
        const {
            merchant_name,
            merchant_category,
            transaction_date,
            currency,
            subtotal,
            tax_amount,
            tip_amount,
            total_amount,
            status
        } = req.body;

        // Check if receipt exists and belongs to tenant
        const existing = db.getReceiptById(id, req.user.tenantId);
        if (!existing) {
            return res.status(404).json({
                error: 'Not found',
                message: 'Receipt not found'
            });
        }

        // Update receipt
        const updated = db.updateReceipt(id, req.user.tenantId, {
            merchant_name,
            merchant_category,
            transaction_date,
            currency,
            subtotal,
            tax_amount,
            tip_amount,
            total_amount,
            status
        });

        // Log the update
        db.createAuditLog({
            tenant_id: req.user.tenantId,
            user_id: req.user.id,
            action: 'RECEIPT_UPDATED',
            entity_type: 'receipt',
            entity_id: id,
            details: { status, has_amount: !!total_amount },
            ip_address: req.ip
        });

        res.json({
            message: 'Receipt updated successfully',
            receipt: {
                id: updated.id,
                merchant_name: updated.merchant_name,
                transaction_date: updated.transaction_date,
                total_amount: updated.total_amount,
                currency: updated.currency,
                status: updated.status,
                updated_at: updated.updated_at
            }
        });

    } catch (error) {
        console.error('Update receipt error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'An error occurred while updating the receipt'
        });
    }
});

/**
 * PUT /api/receipts/:id/verify
 * Mark receipt as verified
 * Requires authentication
 */
router.put('/:id/verify', authenticateToken, (req, res) => {
    try {
        const { id } = req.params;

        const existing = db.getReceiptById(id, req.user.tenantId);
        if (!existing) {
            return res.status(404).json({
                error: 'Not found',
                message: 'Receipt not found'
            });
        }

        const updated = db.updateReceipt(id, req.user.tenantId, {
            status: 'verified'
        });

        db.createAuditLog({
            tenant_id: req.user.tenantId,
            user_id: req.user.id,
            action: 'RECEIPT_VERIFIED',
            entity_type: 'receipt',
            entity_id: id,
            details: { previous_status: existing.status },
            ip_address: req.ip
        });

        res.json({
            message: 'Receipt verified successfully',
            receipt: {
                id: updated.id,
                status: updated.status,
                verified_at: updated.verified_at
            }
        });

    } catch (error) {
        console.error('Verify receipt error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'An error occurred while verifying the receipt'
        });
    }
});

/**
 * DELETE /api/receipts/:id
 * Delete receipt and associated file
 * Requires authentication
 */
router.delete('/:id', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;

        const receipt = db.getReceiptById(id, req.user.tenantId);
        if (!receipt) {
            return res.status(404).json({
                error: 'Not found',
                message: 'Receipt not found'
            });
        }

        if (receipt.stored_filename) {
            try {
                await deleteFromR2(receipt.stored_filename);
            } catch (e) {
                console.warn('Failed to delete from R2:', e.message);
            }
        }

        const deleted = db.deleteReceipt(id, req.user.tenantId);

        if (deleted) {
            db.createAuditLog({
                tenant_id: req.user.tenantId,
                user_id: req.user.id,
                action: 'RECEIPT_DELETED',
                entity_type: 'receipt',
                entity_id: id,
                details: { merchant: receipt.merchant_name, amount: receipt.total_amount },
                ip_address: req.ip
            });

            res.json({
                message: 'Receipt deleted successfully'
            });
        } else {
            res.status(500).json({
                error: 'Delete failed',
                message: 'Could not delete the receipt'
            });
        }

    } catch (error) {
        console.error('Delete receipt error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'An error occurred while deleting the receipt'
        });
    }
});

/**
 * GET /api/receipts/stats/categories
 * Get spending breakdown by category
 * Requires authentication
 */
router.get('/stats/categories', authenticateToken, (req, res) => {
    try {
        const { from_date, to_date } = req.query;

        const categories = db.getSpendingByCategory(
            req.user.tenantId,
            from_date,
            to_date
        );

        res.json({
            categories: categories.map(c => ({
                category: c.category,
                count: c.count,
                total: c.total
            }))
        });

    } catch (error) {
        console.error('Get category stats error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'An error occurred while fetching statistics'
        });
    }
});

/**
 * GET /api/receipts/stats/monthly
 * Get monthly spending trend
 * Requires authentication
 */
router.get('/stats/monthly', authenticateToken, (req, res) => {
    try {
        const { months = 6 } = req.query;

        const trend = db.getMonthlySpending(
            req.user.tenantId,
            parseInt(months)
        );

        res.json({
            trend: trend.map(t => ({
                month: t.month,
                total: t.total,
                count: t.count
            }))
        });

    } catch (error) {
        console.error('Get monthly stats error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'An error occurred while fetching statistics'
        });
    }
});

/**
 * GET /api/receipts/stats/weekly
 * Get weekly spending (last 7 days)
 * Requires authentication
 */
router.get('/stats/weekly', authenticateToken, (req, res) => {
    try {
        const weekly = db.getWeeklySpending(req.user.tenantId);

        res.json({
            weekly: weekly.map(w => ({
                week: w.week,
                total: w.total,
                count: w.count
            }))
        });

    } catch (error) {
        console.error('Get weekly stats error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'An error occurred while fetching weekly statistics'
        });
    }
});

/**
 * GET /api/receipts/stats/yearly
 * Get yearly spending (last 12 months)
 * Requires authentication
 */
router.get('/stats/yearly', authenticateToken, (req, res) => {
    try {
        const yearly = db.getYearlySpending(req.user.tenantId);

        res.json({
            yearly: yearly.map(y => ({
                year: y.year,
                total: y.total,
                count: y.count
            }))
        });

    } catch (error) {
        console.error('Get yearly stats error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'An error occurred while fetching yearly statistics'
        });
    }
});

/**
 * GET /api/receipts/stats/merchants
 * Get spending by merchant (top 10)
 * Requires authentication
 */
router.get('/stats/merchants', authenticateToken, (req, res) => {
    try {
        const { from_date, to_date } = req.query;

        const merchants = db.getSpendingByMerchant(
            req.user.tenantId,
            from_date,
            to_date
        );

        res.json({
            merchants: merchants.map(m => ({
                merchant: m.merchant,
                count: m.count,
                total: m.total
            }))
        });

    } catch (error) {
        console.error('Get merchants stats error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'An error occurred while fetching merchant statistics'
        });
    }
});

module.exports = router;
