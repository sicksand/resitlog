-- Multi-tenant Receipt Scanning SaaS Database Schema
-- Uses "Shared Database, Discriminator Column" approach for multi-tenancy

-- Enable Foreign Key support
PRAGMA foreign_keys = ON;

-- ============================================
-- USERS TABLE
-- Also serves as tenant owner identification
-- ============================================
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL UNIQUE,  -- UUID for tenant isolation
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    organization_name TEXT,
    role TEXT DEFAULT 'user',  -- 'admin' or 'user'
    is_verified INTEGER DEFAULT 0,  -- Email verification status
    verification_code TEXT,  -- Email verification code
    verification_expires DATETIME,  -- Verification code expiry
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Index for faster user lookups
CREATE INDEX IF NOT EXISTS idx_users_tenant ON users(tenant_id);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_verification ON users(verification_code);

-- ============================================
-- RECEIPTS TABLE
-- Core data table with mandatory tenant_id
-- ============================================
CREATE TABLE IF NOT EXISTS receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL,  -- CRITICAL: Ensures data isolation
    user_id INTEGER NOT NULL, -- Who uploaded/processed the receipt
    
    -- File information
    original_filename TEXT NOT NULL,
    stored_filename TEXT NOT NULL,
    image_path TEXT NOT NULL,
    file_size INTEGER,
    mime_type TEXT,
    
    -- AI-Extracted Data
    merchant_name TEXT,
    merchant_category TEXT,
    transaction_date TEXT,        -- ISO 8601 format: YYYY-MM-DD
    currency TEXT DEFAULT 'USD',
    subtotal REAL,
    tax_amount REAL,
    tip_amount REAL,
    total_amount REAL,
    
    -- Processing metadata
    confidence_score REAL,        -- 0.0 to 1.0
    extraction_notes TEXT,
    status TEXT DEFAULT 'pending', -- pending, reviewing, verified, rejected
    
    -- Soft delete
    is_deleted INTEGER DEFAULT 0,
    
    -- Timestamps
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    verified_at DATETIME,
    
    -- Foreign Key (with tenant isolation awareness)
    FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE
);

-- ============================================
-- INDEXES
-- Optimized for common query patterns
-- ============================================

-- Primary tenant isolation index (most critical)
CREATE INDEX IF NOT EXISTS idx_receipts_tenant ON receipts(tenant_id);

-- Soft delete index
CREATE INDEX IF NOT EXISTS idx_receipts_is_deleted ON receipts(is_deleted);

-- Tenant + is_deleted composite index
CREATE INDEX IF NOT EXISTS idx_receipts_tenant_deleted ON receipts(tenant_id, is_deleted);

-- Date-based queries (dashboard views)
CREATE INDEX IF NOT EXISTS idx_receipts_date ON receipts(transaction_date);

-- Status-based filtering
CREATE INDEX IF NOT EXISTS idx_receipts_status ON receipts(status);

-- Merchant name search
CREATE INDEX IF NOT EXISTS idx_receipts_merchant ON receipts(merchant_name COLLATE NOCASE);

-- Composite index for common dashboard queries
CREATE INDEX IF NOT EXISTS idx_receipts_tenant_date ON receipts(tenant_id, transaction_date DESC);

-- ============================================
-- CATEGORIES TABLE (Lookup table)
-- ============================================
CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL DEFAULT 'system',  -- 'system' for default categories
    name TEXT NOT NULL,
    icon TEXT,
    color TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- ============================================
-- AUDIT LOG TABLE
-- Track important actions for security
-- ============================================
CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL,
    user_id INTEGER,
    action TEXT NOT NULL,
    entity_type TEXT,
    entity_id INTEGER,
    details TEXT,
    ip_address TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_audit_tenant ON audit_logs(tenant_id);
CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_logs(user_id);

-- ============================================
-- SEED DEFAULT CATEGORIES
-- ============================================
INSERT INTO categories (tenant_id, name, icon, color) VALUES
('system', 'Food & Dining', '🍽️', '#ef4444'),
('system', 'Transportation', '🚗', '#3b82f6'),
('system', 'Shopping', '🛒', '#8b5cf6'),
('system', 'Entertainment', '🎬', '#ec4899'),
('system', 'Utilities', '💡', '#f59e0b'),
('system', 'Healthcare', '🏥', '#10b981'),
('system', 'Travel', '✈️', '#06b6d4'),
('system', 'Office Supplies', '📎', '#6b7280'),
('system', 'Other', '📦', '#64748b');
