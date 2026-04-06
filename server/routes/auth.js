/**
 * Authentication Routes
 * Handles user registration, login, and token management
 */

const express = require('express');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const router = express.Router();

const db = require('../database');
const { generateToken, generateRefreshToken, authenticateToken } = require('../middleware/auth');
const { sendVerificationEmail } = require('../services/email');

/**
 * POST /api/auth/register
 * Create new tenant and user account
 */
router.post('/register', async (req, res) => {
    try {
        const { email, password, organization_name, phone } = req.body;

        // Validate input
        if (!email || !password) {
            return res.status(400).json({
                error: 'Validation error',
                message: 'Email and password are required'
            });
        }

        // Email validation
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return res.status(400).json({
                error: 'Validation error',
                message: 'Please provide a valid email address'
            });
        }

        // Password strength validation
        if (password.length < 8) {
            return res.status(400).json({
                error: 'Validation error',
                message: 'Password must be at least 8 characters long'
            });
        }

        // Check if email already exists
        const existingUser = db.getUserByEmail(email);
        if (existingUser) {
            return res.status(409).json({
                error: 'Conflict',
                message: 'An account with this email already exists'
            });
        }

        // Generate unique tenant ID
        const tenantId = uuidv4();
        
        // Generate 6-digit verification code
        const verificationCode = Math.floor(100000 + Math.random() * 900000).toString();
        const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

        // Hash password
        const passwordHash = await bcrypt.hash(password, 12);

        // Create user (not verified yet)
        const user = db.createUser({
            tenant_id: tenantId,
            email: email.toLowerCase().trim(),
            password_hash: passwordHash,
            organization_name: organization_name || email.split('@')[0],
            phone: phone || null,
            role: 'user',
            is_verified: 0,
            verification_code: verificationCode,
            verification_expires: verificationExpires.toISOString()
        });

        // Send verification email
        await sendVerificationEmail(user.email, verificationCode, user.organization_name);
        
        // For demo: include code in response (remove in production)
        user.verification_code = verificationCode;

        // Return success - user needs to verify email
        res.status(201).json({
            message: 'Registration successful. Please check your email for verification code.',
            requires_verification: true,
            verification_code: verificationCode, // For demo only - remove in production
            user: {
                id: user.id,
                email: user.email
            }
        });

    } catch (error) {
        console.error('Registration error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'An error occurred during registration'
        });
    }
});

/**
 * POST /api/auth/login
 * Authenticate user and return tokens
 */
router.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        // Validate input
        if (!email || !password) {
            return res.status(400).json({
                error: 'Validation error',
                message: 'Email and password are required'
            });
        }

        // Find user by email
        const user = db.getUserByEmail(email.toLowerCase().trim());
        if (!user) {
            return res.status(401).json({
                error: 'Authentication failed',
                message: 'Invalid email or password'
            });
        }
        
        // Check if user is verified (except for admin)
        if (!user.is_verified && user.role !== 'admin') {
            return res.status(403).json({
                error: 'Email not verified',
                message: 'Please verify your email before logging in'
            });
        }

        // Verify password
        const isValidPassword = await bcrypt.compare(password, user.password_hash);
        if (!isValidPassword) {
            return res.status(401).json({
                error: 'Authentication failed',
                message: 'Invalid email or password'
            });
        }

        // Generate tokens
        const token = generateToken(user);
        const refreshToken = generateRefreshToken(user);

        // Log login
        db.createAuditLog({
            tenant_id: user.tenant_id,
            user_id: user.id,
            action: 'USER_LOGIN',
            entity_type: 'user',
            entity_id: user.id,
            details: {},
            ip_address: req.ip
        });

        // Return success
        res.json({
            message: 'Login successful',
            user: {
                id: user.id,
                email: user.email,
                tenant_id: user.tenant_id,
                organization_name: user.organization_name,
                role: user.role,
                is_verified: user.is_verified
            },
            token,
            refreshToken
        });

    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'An error occurred during login'
        });
    }
});

/**
 * GET /api/auth/me
 * Get current user info
 */
router.get('/me', authenticateToken, (req, res) => {
    try {
        const user = db.getUserById(req.user.id);
        
        if (!user) {
            return res.status(404).json({
                error: 'Not found',
                message: 'User not found'
            });
        }

        res.json({
            user: {
                id: user.id,
                email: user.email,
                tenant_id: user.tenant_id,
                organization_name: user.organization_name,
                role: user.role,
                is_verified: user.is_verified,
                created_at: user.created_at
            }
        });
    } catch (error) {
        console.error('Get user error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'An error occurred while fetching user info'
        });
    }
});

/**
 * POST /api/auth/refresh
 * Refresh access token using refresh token
 */
router.post('/refresh', (req, res) => {
    try {
        const { refreshToken } = req.body;

        if (!refreshToken) {
            return res.status(400).json({
                error: 'Validation error',
                message: 'Refresh token is required'
            });
        }

        const jwt = require('jsonwebtoken');
        const { JWT_SECRET } = require('../middleware/auth');

        const decoded = jwt.verify(refreshToken, JWT_SECRET);

        if (decoded.type !== 'refresh') {
            return res.status(403).json({
                error: 'Invalid token',
                message: 'Invalid refresh token'
            });
        }

        const user = db.getUserById(decoded.userId);
        if (!user) {
            return res.status(404).json({
                error: 'Not found',
                message: 'User not found'
            });
        }

        const newToken = generateToken(user);

        res.json({
            token: newToken
        });
    } catch (error) {
        if (error.name === 'TokenExpiredError') {
            return res.status(401).json({
                error: 'Token expired',
                message: 'Please log in again'
            });
        }

        res.status(403).json({
            error: 'Invalid token',
            message: 'Invalid or expired refresh token'
        });
    }
});

/**
 * POST /api/auth/logout
 * Logout user (client-side token removal)
 */
router.post('/logout', authenticateToken, (req, res) => {
    try {
        db.createAuditLog({
            tenant_id: req.user.tenantId,
            user_id: req.user.id,
            action: 'USER_LOGOUT',
            entity_type: 'user',
            entity_id: req.user.id,
            details: {},
            ip_address: req.ip
        });

        res.json({
            message: 'Logged out successfully'
        });
    } catch (error) {
        res.status(500).json({
            error: 'Server error',
            message: 'An error occurred during logout'
        });
    }
});

/**
 * POST /api/auth/change-password
 * Change user password (requires current password)
 */
router.post('/change-password', authenticateToken, async (req, res) => {
    try {
        const { current_password, new_password } = req.body;

        // Validate input
        if (!current_password || !new_password) {
            return res.status(400).json({
                error: 'Validation error',
                message: 'Current password and new password are required'
            });
        }

        // New password strength validation
        if (new_password.length < 8) {
            return res.status(400).json({
                error: 'Validation error',
                message: 'New password must be at least 8 characters long'
            });
        }

        // Get user from database
        const user = db.getUserById(req.user.id);
        if (!user) {
            return res.status(404).json({
                error: 'Not found',
                message: 'User not found'
            });
        }

        // Verify current password
        const isValidPassword = await bcrypt.compare(current_password, user.password_hash);
        if (!isValidPassword) {
            return res.status(401).json({
                error: 'Authentication failed',
                message: 'Current password is incorrect'
            });
        }

        // Hash new password
        const newPasswordHash = await bcrypt.hash(new_password, 12);

        // Update password
        const stmt = db.db.prepare('UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?');
        stmt.run(newPasswordHash, user.id);

        // Log password change
        db.createAuditLog({
            tenant_id: user.tenant_id,
            user_id: user.id,
            action: 'PASSWORD_CHANGED',
            entity_type: 'user',
            entity_id: user.id,
            details: {},
            ip_address: req.ip
        });

        res.json({
            message: 'Password changed successfully'
        });
    } catch (error) {
        console.error('Change password error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'An error occurred while changing password'
        });
    }
});

/**
 * POST /api/auth/verify
 * Verify email with code
 */
router.post('/verify', async (req, res) => {
    try {
        const { email, code } = req.body;
        
        if (!email || !code) {
            return res.status(400).json({
                error: 'Validation error',
                message: 'Email and verification code are required'
            });
        }
        
        const user = db.getUserByEmail(email.toLowerCase().trim());
        if (!user) {
            return res.status(404).json({
                error: 'Not found',
                message: 'User not found'
            });
        }
        
        if (user.is_verified) {
            return res.status(400).json({
                error: 'Already verified',
                message: 'Email is already verified'
            });
        }
        
        // Verify the code
        const updated = db.updateUserVerification(code, email.toLowerCase().trim());
        
        if (updated) {
            // Get updated user
            const verifiedUser = db.getUserByEmail(email.toLowerCase().trim());
            const token = generateToken(verifiedUser);
            const refreshToken = generateRefreshToken(verifiedUser);
            
            res.json({
                message: 'Email verified successfully',
                user: {
                    id: verifiedUser.id,
                    email: verifiedUser.email,
                    tenant_id: verifiedUser.tenant_id,
                    organization_name: verifiedUser.organization_name,
                    role: verifiedUser.role,
                    is_verified: verifiedUser.is_verified
                },
                token,
                refreshToken
            });
        } else {
            res.status(400).json({
                error: 'Invalid code',
                message: 'Invalid or expired verification code'
            });
        }
    } catch (error) {
        console.error('Verification error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'An error occurred during verification'
        });
    }
});

/**
 * POST /api/auth/resend-code
 * Resend verification code
 */
router.post('/resend-code', async (req, res) => {
    try {
        const { email } = req.body;
        
        if (!email) {
            return res.status(400).json({
                error: 'Validation error',
                message: 'Email is required'
            });
        }
        
        const user = db.getUserByEmail(email.toLowerCase().trim());
        if (!user) {
            return res.status(404).json({
                error: 'Not found',
                message: 'User not found'
            });
        }
        
        if (user.is_verified) {
            return res.status(400).json({
                error: 'Already verified',
                message: 'Email is already verified'
            });
        }
        
        // Generate new verification code
        const verificationCode = Math.floor(100000 + Math.random() * 900000).toString();
        const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);
        
        const stmt = db.db.prepare('UPDATE users SET verification_code = ?, verification_expires = ? WHERE id = ?');
        stmt.run(verificationCode, verificationExpires.toISOString(), user.id);
        
        console.log(`📧 New verification code for ${email}: ${verificationCode}`);
        
        res.json({
            message: 'Verification code sent'
        });
    } catch (error) {
        console.error('Resend code error:', error);
        res.status(500).json({
            error: 'Server error',
            message: 'An error occurred'
        });
    }
});

module.exports = router;
