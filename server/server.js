/**
 * ResitLog - Main Server File
 * Multi-tenant Receipt Scanning Web Application
 * 
 * Tech Stack:
 * - Backend: Node.js + Express.js
 * - Database: SQLite (better-sqlite3)
 * - OCR: OCR.space API + Tesseract.js
 * - Frontend: Plain HTML5 + Tailwind CSS + Vanilla JavaScript
 */

const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const rateLimit = require('express-rate-limit');

// Get base directory first
const BASE_DIR = path.resolve(__dirname, '..');

// Load .env from project root
require('dotenv').config({ path: path.join(BASE_DIR, '.env') });

const { getDatabase } = require('./database');
const authRoutes = require('./routes/auth');
const receiptRoutes = require('./routes/receipts');
const adminRoutes = require('./routes/admin');
const testEmailRoutes = require('./routes/test-email');
const { initRedis } = require('./services/cache');

// Initialize Redis for caching
initRedis();

// Initialize Express app
const app = express();
const PORT = process.env.PORT || 3333;

console.log(`📁 Base directory: ${BASE_DIR}`);
console.log(`📁 Public directory: ${path.join(BASE_DIR, 'public')}`);
console.log(`📁 Uploads directory: ${path.join(BASE_DIR, 'uploads')}`);
console.log(`📁 Data directory: ${path.join(BASE_DIR, 'data')}`);

// ============================================
// DIRECTORY SETUP
// ============================================

// Create necessary directories if they don't exist
const directories = [
    path.join(BASE_DIR, 'uploads'),
    path.join(BASE_DIR, 'data')
];

directories.forEach(dir => {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
        console.log(`✅ Created directory: ${dir}`);
    } else {
        console.log(`📂 Directory exists: ${dir}`);
    }
});

// ============================================
// MIDDLEWARE CONFIGURATION
// ============================================

// CORS configuration - allow requests from specific origin only
const corsOrigin = process.env.FRONTEND_URL || 'https://resitlog.sanasini.link';
app.use(cors({
    origin: corsOrigin.split(',').map(o => o.trim()),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

// Rate limiting
const generalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // limit each IP to 100 requests per windowMs
    message: { error: 'Too many requests', message: 'Please try again later' }
});

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 10, // limit each IP to 10 login attempts per windowMs
    message: { error: 'Too many login attempts', message: 'Please try again in 15 minutes' }
});

app.use('/api/', generalLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);

// JSON body parser
app.use(express.json({ limit: '10mb' }));

// URL-encoded parser
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Request logging middleware
app.use((req, res, next) => {
    const timestamp = new Date().toISOString();
    console.log(`[${timestamp}] ${req.method} ${req.url}`);
    next();
});

// ============================================
// STATIC FILE SERVING
// ============================================

// Serve uploaded files with proper MIME types
const uploadsDir = path.join(BASE_DIR, 'uploads');
app.use('/uploads', express.static(uploadsDir, {
    maxAge: '1d',
    setHeaders: (res, filePath) => {
        // Set proper MIME types
        const ext = path.extname(filePath).toLowerCase();
        const mimeTypes = {
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.png': 'image/png',
            '.webp': 'image/webp',
            '.gif': 'image/gif'
        };
        if (mimeTypes[ext]) {
            res.setHeader('Content-Type', mimeTypes[ext]);
        }
    }
}));

// Serve static frontend files
const publicDir = path.join(BASE_DIR, 'public');
if (fs.existsSync(publicDir)) {
    console.log(`✅ Public directory found: ${publicDir}`);
    app.use(express.static(publicDir, {
        maxAge: '1h', // Cache static assets for 1 hour
        setHeaders: (res, filePath) => {
            // Set proper MIME types
            const ext = path.extname(filePath).toLowerCase();
            const mimeTypes = {
                '.html': 'text/html',
                '.css': 'text/css',
                '.js': 'application/javascript',
                '.json': 'application/json',
                '.svg': 'image/svg+xml',
                '.ico': 'image/x-icon'
            };
            if (mimeTypes[ext]) {
                res.setHeader('Content-Type', mimeTypes[ext]);
            }
        }
    }));
} else {
    console.error(`❌ Public directory NOT found: ${publicDir}`);
}

// ============================================
// APPLICATION CONFIGURATION
// ============================================

// Get app name from environment or use default
const APP_NAME = process.env.APP_NAME || 'ResitLog';

// Health check endpoint
app.get('/api/health', (req, res) => {
    res.json({
        status: 'healthy',
        timestamp: new Date().toISOString()
    });
});

// App configuration endpoint (for frontend)
app.get('/api/config', (req, res) => {
    res.json({
        appName: APP_NAME,
        version: '1.0.0',
        environment: process.env.NODE_ENV || 'development',
        features: {
            camera: true,
            ocr: true
        }
    });
});

// API info endpoint
app.get('/api', (req, res) => {
    res.json({
        name: `${APP_NAME} API`,
        version: '1.0.0',
        endpoints: {
            auth: {
                register: 'POST /api/auth/register',
                login: 'POST /api/auth/login',
                me: 'GET /api/auth/me',
                refresh: 'POST /api/auth/refresh',
                logout: 'POST /api/auth/logout'
            },
            receipts: {
                upload: 'POST /api/receipts/upload',
                list: 'GET /api/receipts',
                get: 'GET /api/receipts/:id',
                update: 'PUT /api/receipts/:id',
                verify: 'PUT /api/receipts/:id/verify',
                delete: 'DELETE /api/receipts/:id',
                stats: {
                    categories: 'GET /api/receipts/stats/categories',
                    monthly: 'GET /api/receipts/stats/monthly'
                }
            }
        }
    });
});

// Mount authentication routes
app.use('/api/auth', authRoutes);

// Mount receipt routes
app.use('/api/receipts', receiptRoutes);

// Mount admin routes
app.use('/api/admin', adminRoutes);

// Mount test email route
app.use('/api', testEmailRoutes);

// ============================================
// FRONTEND ROUTES (SPA-style)
// ============================================

// Serve login.html specifically for /login route
app.get('/login', (req, res) => {
    const loginPath = path.join(publicDir, 'login.html');
    if (fs.existsSync(loginPath)) {
        res.sendFile(loginPath);
    } else {
        res.status(404).json({
            error: 'Not Found',
            message: 'Login page not found'
        });
    }
});

// Serve login.html for /login.html route (direct access)
app.get('/login.html', (req, res) => {
    const loginPath = path.join(publicDir, 'login.html');
    if (fs.existsSync(loginPath)) {
        res.sendFile(loginPath);
    } else {
        res.status(404).json({
            error: 'Not Found',
            message: 'Login page not found'
        });
    }
});

// Logout - clear token and redirect to login
app.get('/logout', (req, res) => {
    res.redirect('/login?cleared=1');
});

// Serve dashboard.html for /dashboard route
app.get('/dashboard', (req, res) => {
    const dashboardPath = path.join(publicDir, 'dashboard.html');
    if (fs.existsSync(dashboardPath)) {
        res.sendFile(dashboardPath);
    } else {
        res.status(404).json({
            error: 'Not Found',
            message: 'Dashboard page not found'
        });
    }
});

// Serve admin.html for /admin route
app.get('/admin', (req, res) => {
    const adminPath = path.join(publicDir, 'admin.html');
    if (fs.existsSync(adminPath)) {
        res.sendFile(adminPath);
    } else {
        res.status(404).json({
            error: 'Not Found',
            message: 'Admin page not found'
        });
    }
});

// Serve upload.html for /upload route
app.get('/upload', (req, res) => {
    const uploadPath = path.join(publicDir, 'upload.html');
    if (fs.existsSync(uploadPath)) {
        res.sendFile(uploadPath);
    } else {
        res.status(404).json({
            error: 'Not Found',
            message: 'Upload page not found'
        });
    }
});

// Logout route - clears session and redirects to login
app.get('/logout', (req, res) => {
    res.clearCookie('auth_token');
    res.redirect('/login');
});

// Serve SPA routes - always return index.html for client-side routing
app.get('*', (req, res, next) => {
    // Skip API routes
    if (req.path.startsWith('/api/')) {
        return next();
    }
    
    // Skip static file requests (let express.static handle them)
    const ext = path.extname(req.path);
    if (ext && ext !== '.html' && ext !== '' && !req.path.startsWith('/')) {
        return next();
    }
    
    // For SPA routes, serve index.html
    if (fs.existsSync(path.join(publicDir, 'index.html'))) {
        res.sendFile(path.join(publicDir, 'index.html'));
    } else {
        res.status(404).json({
            error: 'Not Found',
            message: 'Frontend files not found. Please ensure public directory exists.'
        });
    }
});

// ============================================
// ERROR HANDLING
// ============================================

// Multer file upload error handler
const multer = require('multer');
app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
                error: 'File too large',
                message: 'Maximum file size is 10MB'
            });
        }
        return res.status(400).json({
            error: 'Upload error',
            message: err.message
        });
    }
    
    if (err.message === 'Invalid file type. Only JPEG, PNG, WebP, and GIF are allowed.') {
        return res.status(400).json({
            error: 'Invalid file type',
            message: err.message
        });
    }
    
    next(err);
});

// Global error handler
app.use((err, req, res, next) => {
    console.error('Unhandled error:', err);
    
    res.status(err.status || 500).json({
        error: err.name || 'Server Error',
        message: process.env.NODE_ENV === 'production' 
            ? 'An unexpected error occurred' 
            : err.message
    });
});

// 404 handler for API routes
app.use('/api', (req, res) => {
    res.status(404).json({
        error: 'Not Found',
        message: `API route ${req.method} ${req.url} not found`
    });
});

// ============================================
// SERVER STARTUP
// ============================================

// Check if database exists
const dataDir = path.join(BASE_DIR, 'data');
const dbPath = path.join(dataDir, 'receipts.db');
console.log(`📦 Database path: ${dbPath}`);
console.log(`📦 Database exists: ${fs.existsSync(dbPath)}`);

// Check OCR configuration
const ocrProvider = process.env.OCR_PROVIDER || 'glmocr';
console.log(`🔍 OCR Provider: ${ocrProvider}`);

// Initialize database then start server
async function startServer() {
    try {
        // Initialize email service
        const { initEmailService } = require('./services/email');
        initEmailService();
        
        console.log('🔄 Initializing database...');
        await getDatabase();
        console.log('✅ Database initialized successfully');

        app.listen(PORT, '0.0.0.0', () => {
            console.log('╔═══════════════════════════════════════════════════════════╗');
            console.log(`║                      ${APP_NAME.padEnd(50)}║`);
            console.log('║              Multi-tenant Receipt Scanner                  ║');
            console.log('╠═══════════════════════════════════════════════════════════╣');
            console.log(`║  Server running on:    http://0.0.0.0:${PORT}                 ║`);
            console.log(`║  API Health check:     http://localhost:${PORT}/api/health   ║`);
            console.log('╠═══════════════════════════════════════════════════════════╣');
            console.log(`║  Frontend Pages:                                              ║`);
            console.log(`║  - Home:           http://your-server-ip:${PORT}/             ║`);
            console.log(`║  - Login:          http://your-server-ip:${PORT}/login        ║`);
            console.log(`║  - Dashboard:      http://your-server-ip:${PORT}/dashboard    ║`);
            console.log(`║  - Upload:         http://your-server-ip:${PORT}/upload       ║`);
            console.log('╠═══════════════════════════════════════════════════════════╣');
            console.log(`║  Database:           SQLite (sql.js)                       ║`);
            console.log(`║  OCR:                ${ocrProvider.padEnd(30)}║`);
            if (ocrProvider === 'hybrid') {
                console.log('║  Mode:               Auto-fallback to Tesseract.js         ║');
            }
            console.log('╚═══════════════════════════════════════════════════════════╝');
            
            if (ocrProvider === 'glmocr' && !process.env.GLMOCR_API_KEY) {
                console.log('\n⚠️  GLMOCR API key not configured');
            } else {
                console.log('\n✅ Server started successfully\n');
            }
        });
    } catch (error) {
        console.error('❌ Failed to start server:', error);
        process.exit(1);
    }
}

startServer();

// Handle unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
    console.error('Uncaught Exception:', error);
    process.exit(1);
});

module.exports = app;
