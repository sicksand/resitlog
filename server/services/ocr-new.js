/**
 * OCR Service - GLM OCR ONLY
 * Direct CLI invocation, no wrappers, no fallbacks
 */

const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');

// GLMOCR API key from environment
const GLMOCR_API_KEY = process.env.GLMOCR_API_KEY;

/**
 * Main extraction function - calls GLMOCR CLI directly
 */
async function extractReceiptData(imageBuffer, mimeType) {
    // Save image to temp file
    const tempDir = '/tmp';
    const tempName = `receipt-${Date.now()}.png`;
    const tempPath = path.join(tempDir, tempName);

    fs.writeFileSync(tempPath, imageBuffer);

    try {
        // Call GLMOCR using official CLI
        const cmd = `ZHIPU_API_KEY="${GLMOCR_API_KEY}" /opt/glmocr/scripts/glm_ocr_cli.py --file "${tempPath}" --pretty`;

        const { stdout, stderr } = await execPromise(cmd, { timeout: 60000 });

        let ocrResult;
        try {
            ocrResult = JSON.parse(stdout);
        } catch (e) {
            throw new Error(`GLMOCR output parse error: ${e.message}\nOutput: ${stdout.substring(0, 500)}`);
        }

        if (!ocrResult.ok) {
            throw new Error(ocrResult.error || 'GLMOCR failed');
        }

        // Parse structured receipt from layout_details
        const parsed = parseReceiptFromGlmocr(ocrResult);
        return { ...parsed, rawText: ocrResult.text };

    } finally {
        // Cleanup
        if (fs.existsSync(tempPath)) {
            fs.unlinkSync(tempPath);
        }
    }
}

/**
 * Execute shell command with promise
 */
function execPromise(command, options = {}) {
    return new Promise((resolve, reject) => {
        exec(command, options, (error, stdout, stderr) => {
            if (error) {
                const err = new Error(`Command failed: ${command}\n${stderr || error.message}`);
                err.code = error.code;
                reject(err);
            } else {
                resolve({ stdout, stderr });
            }
        });
    });
}

/**
 * Parse receipt data from GLMOCR result
 * Uses layout_details (array of pages, each page is array of blocks)
 */
function parseReceiptFromGlmocr(ocrResult) {
    const layoutDetails = ocrResult.layout_details;
    if (!layoutDetails || layoutDetails.length === 0) {
        // Fallback: parse plain text
        return parseReceiptText(ocrResult.text || '');
    }

    // Flatten all blocks
    const allBlocks = layoutDetails.flat().filter(b => b && (b.label === 'text' || b.label === 'table'));
    if (allBlocks.length === 0) {
        return parseReceiptText(ocrResult.text || '');
    }

    const textBlocks = allBlocks.filter(b => b.label === 'text');
    const tableBlocks = allBlocks.filter(b => b.label === 'table');

    // Get full text for currency detection
    const fullText = allBlocks.map(b => b.content).join('\n');

    // Sort blocks by vertical position (top to bottom)
    allBlocks.sort((a, b) => {
        const aY = a.bbox_2d ? a.bbox_2d[1] : 0;
        const bY = b.bbox_2d ? b.bbox_2d[1] : 0;
        return aY - bY;
    });

    const result = {
        merchant_name: null,
        merchant_category: null,
        transaction_date: null,
        currency: 'MYR', // default for Malaysian receipts
        subtotal: null,
        tax_amount: null,
        tip_amount: null,
        total_amount: null,
        items: [],
        confidence_score: 0,
        extraction_notes: null
    };

    // ============================================
    // 1. MERCHANT
    // ============================================
    // Find the largest/most prominent text block above the first table
    const firstTableY = tableBlocks.length > 0 ? tableBlocks[0].bbox_2d[1] : Infinity;
    const aboveTableBlocks = textBlocks.filter(b => (b.bbox_2d ? b.bbox_2d[1] : 0) < firstTableY);

    // Sort aboveTableBlocks by size (content length) descending
    aboveTableBlocks.sort((a, b) => b.content.length - a.content.length);

    for (const block of aboveTableBlocks) {
        const content = block.content.trim();
        // Heuristic: merchant name is a relatively short line (2-50 chars), all-caps or title-case, not containing date/time/amount keywords
        if (content.length < 3 || content.length > 60) continue;
        if (/^\d+$/.test(content)) continue;
        const lower = content.toLowerCase();
        const ignore = /^(invoice|receipt|copy|duplicate|original|date|time|cashier|terminal|pos|order|document|no\.?:?|total|amount|tax|subtotal|payment|cash|change|balance|card|ref|table|server|manager|welcome|thank\s+you)/i;
        if (ignore.test(lower)) continue;
        if (!/[a-zA-Z]/.test(content)) continue;

        // Clean special chars but keep &
        const clean = content.replace(/[^\w\s&'\-.,!]/g, '').trim();
        if (clean.length >= 3) {
            result.merchant_name = clean;
            break;
        }
    }

    // ============================================
    // 2. DATE
    // ============================================
    const datePatterns = [
        /(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/,  // DD/MM/YYYY or MM/DD/YYYY
        /(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/     // YYYY-MM-DD
    ];

    // Search all text blocks for date
    for (const block of textBlocks) {
        const content = block.content;
        for (const pattern of datePatterns) {
            const match = content.match(pattern);
            if (match) {
                const date = parseDate(match[0]);
                if (date) {
                    result.transaction_date = date;
                    break;
                }
            }
        }
        if (result.transaction_date) break;
    }

    // ============================================
    // 3. CURRENCY
    // ============================================
    if (fullText.includes('RM')) result.currency = 'MYR';
    else if (fullText.includes('$')) result.currency = 'USD';

    // ============================================
    // 4. PARSE TABLES
    // ============================================
    let subtotalFound = false;
    let taxFound = false;
    let totalFound = false;
    let potentialTotals = [];

    for (const tableBlock of tableBlocks) {
        const html = tableBlock.content;
        if (!html) continue;

        // Extract rows
        const rowMatches = html.match(/<tr[^>]*>(.*?)<\/tr>/gi) || [];
        for (const rowHtml of rowMatches) {
            const cellMatches = rowHtml.match(/<t[dh][^>]*>(.*?)<\/t[dh]>/gi) || [];
            const cells = cellMatches.map(c => c.replace(/<[^>]*>/g, '').trim());

            if (cells.length === 0) continue;

            const rowText = cells.join(' ').toLowerCase();

            // Skip header
            if (rowHtml.includes('<th') || /desc|item|qty|price|amount|u\.?\s*price/i.test(cells[0])) {
                continue;
            }

            // --- Subtotal ---
            if (!subtotalFound && (rowText.includes('sub total') || rowText.includes('subtotal'))) {
                const num = extractNumber(rowText);
                if (num !== null) {
                    result.subtotal = num;
                    subtotalFound = true;
                    potentialTotals.push(num);
                }
                continue;
            }

            // --- Tax (SST) ---
            if (!taxFound && (rowText.includes('sst') || rowText.includes('tax') || rowText.includes('gst'))) {
                const num = extractNumber(rowText);
                if (num !== null) {
                    result.tax_amount = num;
                    taxFound = true;
                }
                continue;
            }

            // --- Total (strong signals) ---
            if (!totalFound && (rowText.includes('rounded total') || rowText.includes('grand total') || rowText.includes('amount due') || rowText.includes('total paid') || rowText.includes('amount to pay'))) {
                const num = extractNumber(rowText);
                if (num !== null) {
                    result.total_amount = num;
                    totalFound = true;
                    potentialTotals.push(num);
                }
                continue;
            }

            // --- Total (generic) ---
            if (!totalFound && rowText.includes('total') && !rowText.includes('sub')) {
                const num = extractNumber(rowText);
                if (num !== null) {
                    // Don't set yet, just candidate
                    potentialTotals.push(num);
                }
                continue;
            }

            // --- Skip footer rows (Cash, Change, Service Charge, etc.) ---
            const footerKeywords = /cash\s*change|service\s*charge|rounding|discount|payment|balance|cash\s*paid|card\s*paid|eway|bill\s*to|receipt\s*no/;
            if (cells.length <= 3 && footerKeywords.test(cells[0].toLowerCase())) {
                continue;
            }

            // --- Item line ---
            // Expect at least 3 cells: description, quantity/unit price, amount
            if (cells.length >= 3) {
                const desc = cells[0];
                const amountCell = cells[cells.length - 1];
                const amount = extractNumber(amountCell);
                if (amount === null) continue;

                // Extract quantity from description or second cell
                let quantity = 1;
                const qtyMatch = desc.match(/(\d+(?:\.\d+)?)\s*(?:UNIT|PCS|KG|G|ML|CAN|BTL)?/i);
                if (qtyMatch) {
                    quantity = parseFloat(qtyMatch[1]);
                } else if (cells[1]) {
                    // Try second cell
                    const qtyFromSecond = extractNumber(cells[1]);
                    if (qtyFromSecond !== null && qtyFromSecond < 100) {
                        quantity = qtyFromSecond;
                    }
                }

                result.items.push({
                    name: desc.replace(/\*\*/g, '').trim(),
                    quantity,
                    price: amount / quantity,
                    total: amount
                });
            }
        }
    }

    // ============================================
    // 5. DETERMINE TOTAL
    // ============================================
    if (!result.total_amount && potentialTotals.length > 0) {
        // Pick largest number as total (usually the final amount)
        potentialTotals.sort((a, b) => b - a);
        result.total_amount = potentialTotals[0];
    }

    // ============================================
    // 6. DERIVE SUBTOTAL IF MISSING
    // ============================================
    if (!result.subtotal && result.items.length > 0) {
        const itemsSum = result.items.reduce((acc, i) => acc + (i.total || 0), 0);
        result.subtotal = itemsSum;
    }

    // ============================================
    // 7. CATEGORY (simple)
    // ============================================
    result.merchant_category = inferCategory(result.merchant_name);

    // ============================================
    // 8. CONFIDENCE & NOTES
    // ============================================
    let fields = 0;
    if (result.merchant_name) fields++;
    if (result.transaction_date) fields++;
    if (result.total_amount) fields++;
    if (result.items.length > 0) fields++;
    result.confidence_score = fields / 4;

    const notes = [];
    if (!result.merchant_name) notes.push('Merchant name could not be extracted');
    if (!result.transaction_date) notes.push('Transaction date could not be extracted');
    if (!result.total_amount) notes.push('Total amount could not be extracted');
    if (result.items.length === 0) notes.push('Line items could not be extracted');
    if (result.confidence_score < 0.5) notes.push('Low confidence in extraction quality');
    if (notes.length > 0) result.extraction_notes = notes.join('; ');

    return result;
}

/**
 * Parse date string in DD/MM/YYYY, MM/DD/YYYY, or YYYY-MM-DD
 * Returns YYYY-MM-DD
 */
function parseDate(dateStr) {
    dateStr = dateStr.trim();
    // ISO already fine
    if (/^\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}$/.test(dateStr)) {
        return dateStr.replace(/[\/]/g, '-');
    }

    // DD/MM/YYYY or MM/DD/YYYY
    const parts = dateStr.split(/[\/\-.]/);
    if (parts.length !== 3) return null;

    let a = parseInt(parts[0], 10);
    let b = parseInt(parts[1], 10);
    let year = parseInt(parts[2], 10);
    if (year < 100) year += 2000;

    // If b > 12, then a is month, b is day; else a is day, b is month
    let day, month;
    if (b > 12) {
        month = a - 1;
        day = b;
    } else {
        day = a;
        month = b - 1;
    }

    // Validate
    if (month < 0 || month > 11) return null;
    if (day < 1 || day > 31) return null;

    const monthStr = (month + 1).toString().padStart(2, '0');
    const dayStr = day.toString().padStart(2, '0');
    return `${year}-${monthStr}-${dayStr}`;
}

/**
 * Extract first currency amount from string
 */
function extractNumber(str) {
    const match = str.match(/([\d,]+\.?\d{2})/);
    if (match) {
        return parseFloat(match[1].replace(/,/g, ''));
    }
    return null;
}

/**
 * Infer merchant category from name
 */
function inferCategory(merchantName) {
    if (!merchantName) return 'Other';
    const name = merchantName.toLowerCase();

    const categories = {
        'Food & Dining': ['restaurant', 'cafe', 'coffee', 'pizza', 'burger', 'sushi', 'grill', 'kitchen', 'diner', 'bistro', 'bar', 'pub', 'food', 'bakery', 'starbucks', 'mcdonalds', 'kfc', 'subway', 'chipotle', 'nasi', 'kedai', 'kopitiam', 'makan'],
        'Transportation': ['gas', 'fuel', 'shell', 'chevron', 'exxon', 'bp', 'uber', 'lyft', 'taxi', 'parking', 'petrol', 'caltex', 'petron', 'esso', 'mobil'],
        'Shopping': ['walmart', 'target', 'costco', 'kroger', 'safeway', 'best buy', 'apple', 'amazon', 'shopee', 'lazada', 'giant', 'cold storage', 'jaya', 'aeon'],
        'Entertainment': ['netflix', 'spotify', 'hulu', 'disney', 'movie', 'cinema', 'game', 'steam'],
        'Utilities': ['electric', 'power', 'water', 'internet', 'phone', 'mobile', 'unifi', 'maxis', 'celcom', 'digi'],
        'Healthcare': ['pharmacy', 'cvs', 'walgreens', 'hospital', 'clinic', 'medical', 'guardian', 'watsons'],
        'Travel': ['hotel', 'motel', 'inn', 'airbnb', 'booking', 'marriott', 'hilton', 'hertz', 'enterprise', 'avis', 'agoda', 'traveloka'],
        'Office Supplies': ['staples', 'office depot', 'fedex', 'ups', 'usps', 'dhl'],
    };

    for (const [category, keywords] of Object.entries(categories)) {
        if (keywords.some(k => name.includes(k))) {
            return category;
        }
    }
    return 'Other';
}

/**
 * Fallback plain text parser (if no layout_details)
 */
function parseReceiptText(text) {
    const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    // Very simple fallback – extract first meaningful line as merchant, any date, last amount as total
    let merchant = null;
    for (const line of lines.slice(0, 5)) {
        if (line.length > 3 && line.length < 50 && /[a-zA-Z]/.test(line) && !/^(date|time|invoice|receipt|total|amount)/i.test(line)) {
            merchant = line.replace(/[^\w\s&'\-.,]/g, '').trim();
            break;
        }
    }

    let date = null;
    for (const line of lines) {
        const match = line.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
        if (match) {
            date = parseDate(match[0]);
            if (date) break;
        }
    }

    const amounts = [];
    for (const line of lines) {
        const m = line.match(/([\d,]+\.?\d{2})/);
        if (m) amounts.push(parseFloat(m[1].replace(/,/g, '')));
    }
    const total = amounts.length > 0 ? amounts[amounts.length - 1] : null; // pick last

    return {
        merchant_name: merchant,
        merchant_category: inferCategory(merchant),
        transaction_date: date || new Date().toISOString().split('T')[0],
        currency: text.includes('RM') ? 'MYR' : 'USD',
        subtotal: null,
        tax_amount: null,
        tip_amount: null,
        total_amount: total,
        items: [],
        confidence_score: merchant && date && total ? 0.8 : 0.4,
        extraction_notes: 'Used plain text fallback',
        rawText: text
    };
}

function createEmptyResult(msg) {
    return {
        merchant_name: null,
        merchant_category: null,
        transaction_date: new Date().toISOString().split('T')[0],
        currency: 'USD',
        subtotal: null,
        tax_amount: null,
        tip_amount: null,
        total_amount: null,
        items: [],
        confidence_score: 0,
        extraction_notes: msg,
        rawText: null
    };
}

module.exports = {
    extractReceiptData,
    validateExtraction: (data) => {
        const issues = [];
        if (!data.merchant_name) issues.push('Merchant name could not be extracted');
        if (!data.transaction_date) issues.push('Transaction date could not be extracted');
        if (!data.total_amount) issues.push('Total amount could not be extracted');
        return {
            isValid: issues.length === 0,
            issues,
            needsReview: data.confidence_score < 0.7 || issues.length > 0
        };
    }
};
