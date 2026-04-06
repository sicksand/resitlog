/**
 * Admin Routes
 * Handles admin-only operations: manage tenants, users, and all receipts
 */

const express = require('express');
const router = express.Router();

const db = require('../database');
const { getDatabase } = require('../database');
const { authenticateToken } = require('../middleware/auth');

/**
 * Middleware to check if user is admin
 */
function requireAdmin(req, res, next) {
    if (req.user.role !== 'admin') {
        return res.status(403).json({
            error: 'Forbidden',
            message: 'Admin access required'
        });
    }
    next();
}

/**
 * GET /api/admin/tenants
 * Get all tenants (admin only)
 */
router.get('/tenants', authenticateToken, requireAdmin, async (req, res) => {
    try {
        await getDatabase();
        const tenants = db.getAllTenants();
        res.json({ tenants });
    } catch (error) {
        console.error('Get tenants error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'Failed to get tenants'
        });
    }
});

/**
 * GET /api/admin/tenants/:tenantId
 * Get single tenant details (admin only)
 */
router.get('/tenants/:tenantId', authenticateToken, requireAdmin, async (req, res) => {
    try {
        await getDatabase();
        const { tenantId } = req.params;
        const includeDeleted = req.query.include_deleted === 'true';
        
        const tenant = db.getUserByTenantId(tenantId);
        if (!tenant) {
            return res.status(404).json({
                error: 'Not found',
                message: 'Tenant not found'
            });
        }
        
        const receipts = db.getTenantReceipts(tenantId, includeDeleted);
        
        res.json({
            tenant: {
                id: tenant.id,
                tenant_id: tenant.tenant_id,
                email: tenant.email,
                organization_name: tenant.organization_name,
                phone: tenant.phone || null,
                role: tenant.role,
                is_verified: tenant.is_verified,
                created_at: tenant.created_at,
                updated_at: tenant.updated_at
            },
            receipts
        });
    } catch (error) {
        console.error('Get tenant error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'Failed to get tenant'
        });
    }
});

/**
 * PUT /api/admin/tenants/:tenantId
 * Update a tenant (admin only)
 */
router.put('/tenants/:tenantId', authenticateToken, requireAdmin, async (req, res) => {
    try {
        await getDatabase();
        const { tenantId } = req.params;
        const { organization_name, phone, is_verified } = req.body;
        
        const stmt = db.db.prepare(`
            UPDATE users SET 
                organization_name = ?,
                phone = ?,
                is_verified = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE tenant_id = ?
        `);
        stmt.run(organization_name, phone || null, is_verified ? 1 : 0, tenantId);
        
        const updated = db.getUserByTenantId(tenantId);
        
        res.json({
            message: 'Tenant updated successfully',
            tenant: updated
        });
    } catch (error) {
        console.error('Update tenant error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'Failed to update tenant'
        });
    }
});

/**
 * DELETE /api/admin/tenants/:tenantId
 * Delete a tenant (soft delete) and all their receipts (admin only)
 */
router.delete('/tenants/:tenantId', authenticateToken, requireAdmin, async (req, res) => {
    try {
        await getDatabase();
        const { tenantId } = req.params;
        
        // Get all receipts for this tenant
        const receipts = db.getTenantReceipts(tenantId, true);
        
        // Soft delete all receipts (set is_deleted = 1)
        for (const receipt of receipts) {
            db.db.run('UPDATE receipts SET is_deleted = 1 WHERE id = ?', [receipt.id]);
        }
        
        // Soft delete tenant (set is_deleted = 1)
        const stmt = db.db.prepare('UPDATE users SET is_deleted = 1 WHERE tenant_id = ?');
        stmt.run(tenantId);
        
        res.json({
            message: 'Tenant deleted successfully'
        });
    } catch (error) {
        console.error('Delete tenant error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'Failed to delete tenant'
        });
    }
});

/**
 * GET /api/admin/receipts
 * Get all receipts from all tenants (admin only)
 */
router.get('/receipts', authenticateToken, requireAdmin, async (req, res) => {
    try {
        await getDatabase();
        const includeDeleted = req.query.include_deleted === 'true';
        const receipts = db.getAllReceiptsAdmin(includeDeleted);
        res.json({ receipts });
    } catch (error) {
        console.error('Get all receipts error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'Failed to get receipts'
        });
    }
});

/**
 * GET /api/admin/receipts/:id
 * Get single receipt (admin only)
 */
router.get('/receipts/:id', authenticateToken, requireAdmin, async (req, res) => {
    try {
        await getDatabase();
        const { id } = req.params;
        const receipt = db.getReceiptById(id, null); // Admin can view any
        
        if (!receipt) {
            return res.status(404).json({
                error: 'Not found',
                message: 'Receipt not found'
            });
        }
        
        res.json({ receipt });
    } catch (error) {
        console.error('Get receipt error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'Failed to get receipt'
        });
    }
});

/**
 * DELETE /api/admin/receipts/:id
 * Soft delete a receipt (admin only)
 */
router.delete('/receipts/:id', authenticateToken, requireAdmin, async (req, res) => {
    try {
        await getDatabase();
        const { id } = req.params;
        
        // Hard delete for admin
        db.deleteReceipt(id, null);
        
        res.json({
            message: 'Receipt deleted successfully'
        });
    } catch (error) {
        console.error('Delete receipt error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'Failed to delete receipt'
        });
    }
});

/**
 * GET /api/admin/stats
 * Get system-wide statistics (admin only)
 */
router.get('/stats', authenticateToken, requireAdmin, async (req, res) => {
    try {
        await getDatabase();
        const tenants = db.getAllTenants();
        
        const totalTenants = tenants.length;
        const activeTenants = tenants.filter(t => t.is_verified).length;
        const totalReceipts = tenants.reduce((sum, t) => sum + (t.total_receipts || 0), 0);
        
        // Get all receipts for additional stats
        const allReceipts = db.getAllReceiptsAdmin(true);
        const deletedReceipts = allReceipts.filter(r => r.is_deleted).length;
        
        res.json({
            stats: {
                total_tenants: totalTenants,
                active_tenants: activeTenants,
                pending_tenants: totalTenants - activeTenants,
                total_receipts: totalReceipts,
                active_receipts: totalReceipts - deletedReceipts,
                deleted_receipts: deletedReceipts
            }
        });
    } catch (error) {
        console.error('Get stats error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'Failed to get stats'
        });
    }
});

module.exports = router;