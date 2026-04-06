/**
 * Test Email Endpoint
 * Send test email from app
 */

const express = require('express');
const router = express.Router();

const { sendVerificationEmail } = require('../services/email');

/**
 * POST /api/test-email
 * Send a test email (for debugging)
 */
router.post('/test-email', async (req, res) => {
    try {
        const { email } = req.body;
        
        if (!email) {
            return res.status(400).json({
                error: 'Validation error',
                message: 'Email is required'
            });
        }
        
        // Send test email with a random code
        const testCode = Math.floor(100000 + Math.random() * 900000).toString();
        const result = await sendVerificationEmail(email, testCode, 'Test User');
        
        res.json({
            message: 'Test email sent',
            email: email,
            sent: result
        });
    } catch (error) {
        console.error('Test email error:', error);
        res.status(500).json({
            error: 'Server error',
            message: error.message
        });
    }
});

module.exports = router;