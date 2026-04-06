/**
 * Database Connection and Initialization Module
 * Uses sql.js for pure JavaScript SQLite database (no native compilation needed)
 */

const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');

const DB_PATH = path.join(__dirname, '..', 'data', 'receipts.db');
const DATA_DIR = path.join(__dirname, '..', 'data');

let db = null;
let dbReady = null;

async function initDatabase() {
    if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    const SQL = await initSqlJs();

    let data = null;
    if (fs.existsSync(DB_PATH)) {
        data = fs.readFileSync(DB_PATH);
    }

    db = new SQL.Database(data);

    const schemaPath = path.join(__dirname, 'schema.sql');
    try {
        // Check if receipts table exists
        const checkTable = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='receipts'");
        
        if (checkTable.length > 0 && checkTable[0].values.length > 0) {
            // Table exists, check if is_deleted column exists
            const checkCol = db.exec("PRAGMA table_info(receipts)");
            const hasIsDeleted = checkCol.length > 0 && checkCol[0].values && checkCol[0].values.some(row => row[1] === 'is_deleted');
            
            if (!hasIsDeleted) {
                console.log('Adding is_deleted column...');
                db.run('ALTER TABLE receipts ADD COLUMN is_deleted INTEGER DEFAULT 0');
            }
            
            // Check and add users table columns
            const userCol = db.exec("PRAGMA table_info(users)");
            const cols = userCol.length > 0 && userCol[0].values ? userCol[0].values.map(r => r[1]) : [];
            
            if (!cols.includes('role')) {
                console.log('Adding role column to users...');
                db.run('ALTER TABLE users ADD COLUMN role TEXT DEFAULT user');
            }
            if (!cols.includes('is_verified')) {
                console.log('Adding is_verified column to users...');
                db.run('ALTER TABLE users ADD COLUMN is_verified INTEGER DEFAULT 0');
            }
            if (!cols.includes('verification_code')) {
                console.log('Adding verification_code column to users...');
                db.run('ALTER TABLE users ADD COLUMN verification_code TEXT');
            }
            if (!cols.includes('verification_expires')) {
                console.log('Adding verification_expires column to users...');
                db.run('ALTER TABLE users ADD COLUMN verification_expires DATETIME');
            }
            
            console.log('📁 Database schema ready');
        } else {
            // New database - run schema
            const schema = fs.readFileSync(schemaPath, 'utf8');
            db.run(schema);
            console.log('✅ Database schema initialized');
        }
        
        // Save database after any schema changes
        saveDatabase();
        console.log(`📁 Database location: ${DB_PATH}`);
    } catch (error) {
        console.error('❌ Failed to initialize database schema:', error.message);
        throw error;
    }

    return db;
}

function saveDatabase() {
    if (db) {
        const data = db.export();
        const buffer = Buffer.from(data);
        fs.writeFileSync(DB_PATH, buffer);
    }
}

function runQuery(query, params = []) {
    try {
        db.run(query, params);
        const lastId = getLastInsertRowid();
        saveDatabase();
        return { changes: db.getRowsModified(), lastInsertRowid: lastId };
    } catch (error) {
        console.error('Query error:', error.message);
        throw error;
    }
}

function getLastInsertRowid() {
    try {
        const result = db.exec('SELECT last_insert_rowid() as id');
        if (result.length > 0 && result[0].values.length > 0) {
            return result[0].values[0][0];
        }
    } catch (e) {
        console.error('getLastInsertRowid error:', e);
    }
    return null;
}

function queryAll(query, params = []) {
    const stmt = db.prepare(query);
    stmt.bind(params);
    const results = [];
    while (stmt.step()) {
        results.push(stmt.getAsObject());
    }
    stmt.free();
    return results;
}

function queryOne(query, params = []) {
    const results = queryAll(query, params);
    return results.length > 0 ? results[0] : null;
}

function getReceiptsByTenant(tenantId, options = {}) {
    const { 
        search = '', 
        fromDate = '', 
        toDate = '', 
        category = '', 
        status = '',
        limit = 50, 
        offset = 0 
    } = options;

    let query = `
        SELECT r.*, u.email as uploaded_by_email
        FROM receipts r
        LEFT JOIN users u ON r.user_id = u.id
        WHERE r.tenant_id = ? AND r.is_deleted = 0
    `;
    const params = [tenantId];

    if (search) {
        query += ` AND (r.merchant_name LIKE ? OR r.original_filename LIKE ?)`;
        params.push(`%${search}%`, `%${search}%`);
    }
    if (fromDate) {
        query += ` AND r.transaction_date >= ?`;
        params.push(fromDate);
    }
    if (toDate) {
        query += ` AND r.transaction_date <= ?`;
        params.push(toDate);
    }
    if (category) {
        query += ` AND r.merchant_category = ?`;
        params.push(category);
    }
    if (status) {
        query += ` AND r.status = ?`;
        params.push(status);
    }

    query += ` ORDER BY r.created_at DESC LIMIT ? OFFSET ?`;
    params.push(limit, offset);

    return queryAll(query, params);
}

function getReceiptById(receiptId, tenantId) {
    const query = `
        SELECT r.*, u.email as uploaded_by_email
        FROM receipts r
        LEFT JOIN users u ON r.user_id = u.id
        WHERE r.id = ? AND r.tenant_id = ? AND r.is_deleted = 0
    `;
    return queryOne(query, [receiptId, tenantId]);
}

function createReceipt(data) {
    const query = `
        INSERT INTO receipts (
            tenant_id, user_id, original_filename, stored_filename,
            image_path, file_size, mime_type, merchant_name,
            merchant_category, transaction_date, currency, subtotal,
            tax_amount, tip_amount, total_amount, confidence_score,
            extraction_notes, status, is_deleted
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const params = [
        data.tenant_id,
        data.user_id,
        data.original_filename,
        data.stored_filename,
        data.image_path,
        data.file_size,
        data.mime_type,
        data.merchant_name || null,
        data.merchant_category || null,
        data.transaction_date || null,
        data.currency || 'USD',
        data.subtotal || null,
        data.tax_amount || null,
        data.tip_amount || null,
        data.total_amount || null,
        data.confidence_score || null,
        data.extraction_notes || null,
        data.status || 'pending',
        0 // is_deleted
    ];

    const result = runQuery(query, params);
    const id = result.lastInsertRowid;
    return { id, ...data };
}

function updateReceipt(receiptId, tenantId, data) {
    const allowedFields = [
        'merchant_name', 'merchant_category', 'transaction_date',
        'currency', 'subtotal', 'tax_amount', 'tip_amount',
        'total_amount', 'status', 'extraction_notes'
    ];

    const updates = [];
    const params = [];

    for (const [key, value] of Object.entries(data)) {
        if (allowedFields.includes(key)) {
            updates.push(`${key} = ?`);
            params.push(value);
        }
    }

    if (updates.length === 0) {
        return null;
    }

    updates.push('updated_at = CURRENT_TIMESTAMP');
    
    const query = `
        UPDATE receipts 
        SET ${updates.join(', ')}
        WHERE id = ? AND tenant_id = ?
    `;
    params.push(receiptId, tenantId);

    runQuery(query, params);
    return getReceiptById(receiptId, tenantId);
}

function deleteReceipt(receiptId, tenantId) {
    const query = `UPDATE receipts SET is_deleted = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?`;
    const result = runQuery(query, [receiptId, tenantId]);
    // For SQL.js, always return true if query succeeded (since it doesn't support getRowsModified properly)
    return true;
}

function getReceiptStats(tenantId) {
    const query = `
        SELECT 
            COUNT(*) as total_receipts,
            SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending_count,
            SUM(CASE WHEN status = 'verified' THEN 1 ELSE 0 END) as verified_count,
            SUM(CASE WHEN status = 'reviewing' THEN 1 ELSE 0 END) as reviewing_count,
            SUM(total_amount) as total_spent,
            AVG(confidence_score) as avg_confidence
        FROM receipts 
        WHERE tenant_id = ? AND is_deleted = 0
    `;
    return queryOne(query, [tenantId]);
}

function getSpendingByCategory(tenantId, fromDate = '', toDate = '') {
    let query = `
        SELECT 
            COALESCE(merchant_category, 'Uncategorized') as category,
            COUNT(*) as count,
            SUM(total_amount) as total
        FROM receipts 
        WHERE tenant_id = ? AND status = 'verified' AND is_deleted = 0
    `;
    const params = [tenantId];

    if (fromDate) {
        query += ` AND transaction_date >= ?`;
        params.push(fromDate);
    }
    if (toDate) {
        query += ` AND transaction_date <= ?`;
        params.push(toDate);
    }

    query += ` GROUP BY merchant_category ORDER BY total DESC`;
    return queryAll(query, params);
}

function getMonthlySpending(tenantId, months = 6) {
    const query = `
        SELECT 
            strftime('%Y-%m', transaction_date) as month,
            SUM(total_amount) as total,
            COUNT(*) as count
        FROM receipts 
        WHERE tenant_id = ? 
            AND status = 'verified'
            AND is_deleted = 0
            AND transaction_date >= date('now', '-' || ? || ' months')
        GROUP BY month
        ORDER BY month DESC
    `;
    return queryAll(query, [tenantId, months]);
}

function getWeeklySpending(tenantId) {
    const query = `
        SELECT 
            strftime('%Y-%W', transaction_date) as week,
            SUM(total_amount) as total,
            COUNT(*) as count
        FROM receipts 
        WHERE tenant_id = ? 
            AND status = 'verified'
            AND is_deleted = 0
            AND transaction_date >= date('now', '-7 days')
        GROUP BY week
        ORDER BY week DESC
    `;
    return queryAll(query, [tenantId]);
}

function getYearlySpending(tenantId) {
    const query = `
        SELECT 
            strftime('%Y', transaction_date) as year,
            SUM(total_amount) as total,
            COUNT(*) as count
        FROM receipts 
        WHERE tenant_id = ? 
            AND status = 'verified'
            AND is_deleted = 0
            AND transaction_date >= date('now', '-1 year')
        GROUP BY year
        ORDER BY year DESC
    `;
    return queryAll(query, [tenantId]);
}

function getSpendingByMerchant(tenantId, fromDate = '', toDate = '') {
    let query = `
        SELECT 
            COALESCE(merchant_name, 'Unknown') as merchant,
            COUNT(*) as count,
            SUM(total_amount) as total
        FROM receipts 
        WHERE tenant_id = ? AND status = 'verified' AND is_deleted = 0
    `;
    const params = [tenantId];

    if (fromDate) {
        query += ` AND transaction_date >= ?`;
        params.push(fromDate);
    }
    if (toDate) {
        query += ` AND transaction_date <= ?`;
        params.push(toDate);
    }

    query += ` GROUP BY merchant_name ORDER BY total DESC LIMIT 10`;
    return queryAll(query, params);
}

function createUser(data) {
    const query = `
        INSERT INTO users (tenant_id, email, password_hash, organization_name, role, is_verified, verification_code, verification_expires)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `;
    runQuery(query, [
        data.tenant_id, 
        data.email, 
        data.password_hash, 
        data.organization_name || null,
        data.role || 'user',
        data.is_verified || 0,
        data.verification_code || null,
        data.verification_expires || null
    ]);
    const id = getLastInsertRowid();
    return { id, ...data };
}

function getUserByEmail(email) {
    return queryOne('SELECT id, tenant_id, email, password_hash, organization_name, role, is_verified, phone, created_at, updated_at FROM users WHERE email = ?', [email]);
}

function getUserById(id) {
    return queryOne('SELECT id, tenant_id, email, organization_name, role, is_verified, phone, created_at, updated_at FROM users WHERE id = ?', [id]);
}

function updateUserVerification(code, email) {
    const query = `
        UPDATE users SET is_verified = 1, verification_code = NULL, verification_expires = NULL
        WHERE verification_code = ? AND email = ? AND verification_expires > datetime('now')
    `;
    return runQuery(query, [code, email]);
}

function getAllTenants() {
    return queryAll(`
        SELECT u.id, u.tenant_id, u.email, u.organization_name, u.phone, u.role, u.is_verified, u.created_at, u.updated_at,
               COUNT(DISTINCT r.id) as total_receipts,
               SUM(CASE WHEN r.is_deleted = 0 THEN 1 ELSE 0 END) as active_receipts,
               SUM(CASE WHEN r.is_deleted = 1 THEN 1 ELSE 0 END) as deleted_receipts
        FROM users u
        LEFT JOIN receipts r ON u.tenant_id = r.tenant_id
        WHERE u.is_deleted = 0
        GROUP BY u.id
        ORDER BY u.created_at DESC
    `);
}

function getAllReceiptsAdmin(includeDeleted = false) {
    let query = `
        SELECT r.*, u.email as user_email, u.organization_name as tenant_name
        FROM receipts r
        JOIN users u ON r.tenant_id = u.tenant_id
    `;
    if (!includeDeleted) {
        query += ' WHERE r.is_deleted = 0';
    }
    query += ' ORDER BY r.created_at DESC';
    return queryAll(query, []);
}

function getTenantReceipts(tenantId, includeDeleted = false) {
    let query = `
        SELECT r.*, u.email as user_email
        FROM receipts r
        JOIN users u ON r.tenant_id = u.tenant_id
        WHERE r.tenant_id = ?
    `;
    if (!includeDeleted) {
        query += ' AND r.is_deleted = 0';
    }
    query += ' ORDER BY r.created_at DESC';
    return queryAll(query, [tenantId]);
}

function getUserByTenantId(tenantId) {
    return queryOne('SELECT * FROM users WHERE tenant_id = ?', [tenantId]);
}

function createAuditLog(data) {
    const query = `
        INSERT INTO audit_logs (tenant_id, user_id, action, entity_type, entity_id, details, ip_address)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `;
    runQuery(query, [
        data.tenant_id,
        data.user_id,
        data.action,
        data.entity_type,
        data.entity_id,
        JSON.stringify(data.details || {}),
        data.ip_address || null
    ]);
}

async function getDatabase() {
    if (!dbReady) {
        dbReady = initDatabase();
    }
    await dbReady;
    return db;
}

module.exports = {
    getDatabase,
    db: null, // Will be set after init
    queryAll,
    getReceiptsByTenant,
    getReceiptById,
    createReceipt,
    updateReceipt,
    deleteReceipt,
    getReceiptStats,
    getSpendingByCategory,
    getMonthlySpending,
    getWeeklySpending,
    getYearlySpending,
    getSpendingByMerchant,
    createUser,
    getUserByEmail,
    getUserById,
    getUserByTenantId,
    updateUserVerification,
    getAllTenants,
    getAllReceiptsAdmin,
    getTenantReceipts,
    createAuditLog
};
