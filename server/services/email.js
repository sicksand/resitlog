/**
 * Email Service
 * Handles sending verification emails using Brevo (Sendinblue)
 */

const nodemailer = require('nodemailer');

let transporter = null;

function initEmailService() {
    const host = process.env.EMAIL_HOST;
    const port = process.env.EMAIL_PORT || 587;
    const user = process.env.EMAIL_USER;
    const pass = process.env.EMAIL_PASSWORD;
    const from = process.env.EMAIL_FROM;

    if (!host || !user || !pass) {
        console.log('📧 Email not configured - verification codes will only show in UI');
        return;
    }

    transporter = nodemailer.createTransport({
        host: host,
        port: port,
        secure: port === 465,
        auth: {
            user: user,
            pass: pass
        }
    });

    console.log('📧 Email service initialized with Brevo/SMTP');
}

async function sendVerificationEmail(email, code, organizationName) {
    const from = process.env.EMAIL_FROM || 'ResitLog <noreply@resitlog.sanasini.link>';
    
    if (!transporter) {
        // Email not configured - log for demo
        console.log(`📧 [DEMO] Would send verification email to ${email} with code ${code}`);
        return true;
    }

    try {
        const info = await transporter.sendMail({
            from: from,
            to: email,
            subject: 'Verify your ResitLog account',
            html: `
                <!DOCTYPE html>
                <html>
                <head>
                    <style>
                        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; }
                        .container { max-width: 600px; margin: 0 auto; padding: 20px; }
                        .header { background: #4f46e5; color: white; padding: 20px; text-align: center; border-radius: 8px 8px 0 0; }
                        .content { background: #f9fafb; padding: 30px; border: 1px solid #e5e7eb; }
                        .code { background: white; border: 2px dashed #4f46e5; padding: 15px 30px; font-size: 28px; font-weight: bold; text-align: center; letter-spacing: 8px; color: #4f46e5; margin: 20px 0; }
                        .footer { background: #1f2937; color: #9ca3af; padding: 15px; text-align: center; border-radius: 0 0 8px 8px; font-size: 12px; }
                    </style>
                </head>
                <body>
                    <div class="container">
                        <div class="header">
                            <h1 style="margin:0;">ResitLog</h1>
                        </div>
                        <div class="content">
                            <h2>Verify your email</h2>
                            <p>Hello${organizationName ? `, ${organizationName}` : ''}!</p>
                            <p>Thank you for signing up for ResitLog. Please use the verification code below to confirm your email address:</p>
                            <div class="code">${code}</div>
                            <p>This code will expire in 24 hours.</p>
                            <p>If you didn't create an account, please ignore this email.</p>
                        </div>
                        <div class="footer">
                            <p>&copy; ${new Date().getFullYear()} ResitLog. All rights reserved.</p>
                        </div>
                    </div>
                </body>
                </html>
            `
        });

        console.log(`📧 Verification email sent to ${email}: ${info.messageId}`);
        return true;
    } catch (error) {
        console.error('📧 Failed to send verification email:', error.message);
        return false;
    }
}

async function sendWelcomeEmail(email, organizationName) {
    const from = process.env.EMAIL_FROM || 'ResitLog <noreply@resitlog.sanasini.link>';
    
    if (!transporter) {
        return;
    }

    try {
        await transporter.sendMail({
            from: from,
            to: email,
            subject: 'Welcome to ResitLog!',
            html: `
                <!DOCTYPE html>
                <html>
                <head>
                    <style>
                        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; }
                        .container { max-width: 600px; margin: 0 auto; padding: 20px; }
                        .header { background: #4f46e5; color: white; padding: 20px; text-align: center; border-radius: 8px 8px 0 0; }
                        .content { background: #f9fafb; padding: 30px; border: 1px solid #e5e7eb; }
                        .btn { display: inline-block; background: #4f46e5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin-top: 20px; }
                        .footer { background: #1f2937; color: #9ca3af; padding: 15px; text-align: center; border-radius: 0 0 8px 8px; font-size: 12px; }
                    </style>
                </head>
                <body>
                    <div class="container">
                        <div class="header">
                            <h1 style="margin:0;">Welcome to ResitLog!</h1>
                        </div>
                        <div class="content">
                            <h2>Hello${organizationName ? `, ${organizationName}` : ''}!</h2>
                            <p>Your account has been verified successfully.</p>
                            <p>You can now start scanning and managing your receipts.</p>
                            <a href="https://resitlog.sanasini.link/dashboard" class="btn">Go to Dashboard</a>
                        </div>
                        <div class="footer">
                            <p>&copy; ${new Date().getFullYear()} ResitLog. All rights reserved.</p>
                        </div>
                    </div>
                </body>
                </html>
            `
        });
    } catch (error) {
        console.error('Failed to send welcome email:', error.message);
    }
}

module.exports = {
    initEmailService,
    sendVerificationEmail,
    sendWelcomeEmail
};