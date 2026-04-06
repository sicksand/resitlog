const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const path = require('path');

const DB_PATH = '/data/wwwroot/resitlog.sanasini.link/data/receipts.db';
const db = new Database(DB_PATH);

async function resetAdminPassword() {
    const email = 'admin@resitlog.sanasini.link';
    const newPassword = 'Admin@123456';
    
    // Hash the new password
    const passwordHash = await bcrypt.hash(newPassword, 12);
    
    // Update the user
    const stmt = db.prepare('UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE email = ?');
    const result = stmt.run(passwordHash, email);
    
    if (result.changes > 0) {
        console.log('✅ Admin password reset successfully');
        console.log(`   Email: ${email}`);
        console.log(`   New password: ${newPassword}`);
    } else {
        console.log('❌ User not found');
    }
    
    db.close();
}

resetAdminPassword().catch(console.error);
