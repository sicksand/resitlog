/**
 * Authentication Middleware
 * JWT-based authentication with tenant isolation
 */

const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'receipt-scan-secret-key-change-in-production';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

/**
 * Verify JWT token and attach user info to request
 */
function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

    if (!token) {
        return res.status(401).json({
            error: 'Authentication required',
            message: 'Please provide a valid authentication token'
        });
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        
        // Ensure tenant_id is present (critical for multi-tenancy)
        if (!decoded.tenantId) {
            return res.status(401).json({
                error: 'Invalid token',
                message: 'Token missing tenant information'
            });
        }

        // Attach user info to request for downstream handlers
        req.user = {
            id: decoded.userId,
            tenantId: decoded.tenantId,
            email: decoded.email,
            role: decoded.role || 'user'
        };

        next();
    } catch (error) {
        if (error.name === 'TokenExpiredError') {
            return res.status(401).json({
                error: 'Token expired',
                message: 'Please log in again'
            });
        }
        
        return res.status(403).json({
            error: 'Invalid token',
            message: 'Authentication token is invalid'
        });
    }
}

/**
 * Optional authentication - doesn't fail if no token
 */
function optionalAuth(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        req.user = null;
        return next();
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = {
            id: decoded.userId,
            tenantId: decoded.tenantId,
            email: decoded.email
        };
    } catch (error) {
        req.user = null;
    }

    next();
}

/**
 * Generate JWT token for user
 */
function generateToken(user) {
    return jwt.sign(
        {
            userId: user.id,
            tenantId: user.tenant_id,
            email: user.email,
            role: user.role || 'user'
        },
        JWT_SECRET,
        { expiresIn: JWT_EXPIRES_IN }
    );
}

/**
 * Generate refresh token (longer expiration)
 */
function generateRefreshToken(user) {
    return jwt.sign(
        {
            userId: user.id,
            type: 'refresh'
        },
        JWT_SECRET,
        { expiresIn: '30d' }
    );
}

module.exports = {
    authenticateToken,
    optionalAuth,
    generateToken,
    generateRefreshToken,
    JWT_SECRET
};
