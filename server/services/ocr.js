/**
 * OCR Service - GLM OCR ONLY
 * Direct CLI invocation, no wrappers, no fallbacks
 */

const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');

// GLMOCR API key from environment (GLMOCR uses ZHIPU_API_KEY internally)
const GLMOCR_API_KEY = process.env.GLMOCR_API_KEY || process.env.ZHIPU_API_KEY;

/**
 * Main extraction function - calls GLMOCR CLI directly
 */
async function extractReceiptData(imageBuffer, mimeType) {
    // Save image to temp file
    const tempDir = '/tmp';
    const tempName = `receipt-${Date.now()}.png`;
    const tempPath = path.join(tempDir, tempName);

    fs.writeFileSync(tempPath, imageBuffer);

    // Call GLMOCR using official CLI directly
    const apiKey = process.env.GLMOCR_API_KEY || process.env.ZHIPU_API_KEY;
    const cmd = `ZHIPU_API_KEY="${apiKey}" python3.12 /opt/glmocr/scripts/glm_ocr_cli.py --file "${tempPath}" --pretty`;

    const { stdout, stderr } = await execPromise(cmd, { timeout: 60000 });

    // Cleanup immediately after we get stdout (file no longer needed)
    if (fs.existsSync(tempPath)) {
        fs.unlinkSync(tempPath);
    }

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
    // Look for the business name - usually at the top in a heading or large text
    // Malaysian receipts often have merchant names in ALL CAPS
    
    const merchantPatterns = [
        /#\s*(.+)/,                    // Markdown heading
        /\*\*(.+?)\*\*/,              // Bold text
        /^(NASI|KANDAR|KOPI|KEDAI|PAKAR|TEH|KOPITIAM|RESTORAN|CAFE|CAFE|CAFETARIA)/i,  // Common Malaysian business prefixes
    ];
    
    const addressIgnore = /^(dimiliki|oleh|reg\.?|no\.?|tel:|hp:|fax:|lot|jalan|taman|skuadai|johot|selangor|penang|malaysia|address)/i;
    const genericIgnore = /^(invoice|receipt|copy|duplicate|original|date|time|cashier|terminal|pos|order|document|no\.?:?|total|amount|tax|subtotal|payment|cash|change|balance|card|ref|table|server|manager|welcome|thank\s+you|summary|statement| receipt\s+no|transaction\s+no|sst\s*\d*|gst\s*\d*)/i;
    
    // Extract all text blocks and find the one most likely to be the merchant name
    const allLines = [];
    for (const block of textBlocks) {
        const content = block.content || '';
        // Split by newlines and clean
        const lines = content.split('\n')
            .map(l => l.trim())
            .filter(l => l.length > 2);
        allLines.push(...lines);
    }
    
    // Find the merchant name
    for (const line of allLines) {
        // Skip markdown headers markers but keep the text
        let cleanLine = line.replace(/^#+\s*/, '').replace(/^\*\*/, '').replace(/\*\*$/, '').trim();
        
        // Skip if too short or too long
        if (cleanLine.length < 3 || cleanLine.length > 50) continue;
        
        // Skip if it's a number only
        if (/^\d+$/.test(cleanLine)) continue;
        
        // Skip if it starts with a number (likely address)
        if (/^\d/.test(cleanLine)) continue;
        
        // Skip common non-merchant patterns
        if (genericIgnore.test(cleanLine)) continue;
        if (addressIgnore.test(cleanLine)) continue;
        
        // Skip if it looks like a date or phone
        if (/\d{2}[\/\-]\w{3}[\/\-]\d{2,4}/.test(cleanLine)) continue;
        if (/^\d{3}[\s\-\.]?\d{3,}/.test(cleanLine)) continue;
        
        // Keep lines with at least one letter
        if (!/[a-zA-Z]/.test(cleanLine)) continue;
        
        // Clean special characters
        cleanLine = cleanLine.replace(/[^\w\s&'\-.,!]/g, '').trim();
        
        // Skip if too short after cleaning
        if (cleanLine.length < 3) continue;
        
        // Check for common Malaysian business name patterns
        const upperLine = cleanLine.toUpperCase();
        const hasUpperCase = upperLine === cleanLine;
        const hasCommonPrefix = /^(NASI|KANDAR|KOPI|KEDAI|PAKAR|RESTORAN|CAFE|CAFETARIA|PASAR|MINI)/i.test(cleanLine);
        
        // Prefer all-caps names (typical for Malaysian receipts) and those with business prefixes
        if (hasUpperCase || hasCommonPrefix) {
            result.merchant_name = cleanLine;
            break;
        }
    }
    
    // Fallback: just use the first non-ignored line
    if (!result.merchant_name && allLines.length > 0) {
        for (const line of allLines) {
            let cleanLine = line.replace(/^#+\s*/, '').trim();
            cleanLine = cleanLine.replace(/[^\w\s&'\-.,!]/g, '').trim();
            
            if (cleanLine.length >= 3 && cleanLine.length <= 50 && /[a-zA-Z]/.test(cleanLine)) {
                if (!genericIgnore.test(cleanLine) && !addressIgnore.test(cleanLine)) {
                    result.merchant_name = cleanLine;
                    break;
                }
            }
        }
    }

    // ============================================
    // 2. DATE
    // ============================================
    // Order matters! More specific patterns first
    const datePatterns = [
        /(\d{1,2})\/(\w{3})\/(\d{4})/i,  // DD/Mon/YYYY with slashes (Malaysian format)
        /(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\/\-.\s]+(\d{2,4})/i,  // DD Mon YYYY (Malaysian format)
        /DATE\s*:?\s*(\d{1,2})[\/\-.](\w{3})[\/\-.\s]+(\d{2,4})/i,  // DATE: DD/Mon/YYYY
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
    // 3. CURRENCY (Malaysian receipts priority)
    // ============================================
    if (/RM\s*\d|^\s*RM|RM\d|^\s*RM/.test(fullText) || fullText.includes('RM ')) {
        result.currency = 'MYR';
    } else if (fullText.includes('S$') || fullText.includes('SGD')) {
        result.currency = 'SGD';
    } else if (fullText.includes('$') && !fullText.includes('RM')) {
        result.currency = 'USD';
    }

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
            if (!subtotalFound && (rowText.includes('sub total') || rowText.includes('subtotal') || rowText.includes('net amount') || rowText.includes('net total'))) {
                const num = extractNumber(rowText);
                if (num !== null) {
                    result.subtotal = num;
                    subtotalFound = true;
                    potentialTotals.push(num);
                }
                continue;
            }

            // --- Service Charge (common in Malaysian restaurants - 10%) ---
            if (rowText.includes('service charge') || rowText.includes('svc charge') || rowText.includes('s.c') || rowText.includes('10%')) {
                const num = extractNumber(rowText);
                if (num !== null && num > 0) {
                    result.tip_amount = (result.tip_amount || 0) + num;
                }
                continue;
            }

            // --- Tax (SST 6% or 8% - Malaysian sales tax) ---
            if (!taxFound && (rowText.includes('sst') || rowText.includes('tax') || rowText.includes('gst') || rowText.includes('6%') || rowText.includes('8%'))) {
                const num = extractNumber(rowText);
                if (num !== null) {
                    result.tax_amount = num;
                    taxFound = true;
                }
                continue;
            }

            // --- Total (strong signals - Malaysian receipts) ---
            if (!totalFound && (rowText.includes('rounded total') || rowText.includes('grand total') || rowText.includes('amount due') || rowText.includes('total paid') || rowText.includes('amount to pay') || rowText.includes('total due') || rowText.includes('net payable') || rowText.includes('round total'))) {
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
                    potentialTotals.push(num);
                }
                continue;
            }

            // --- Skip footer rows (Cash, Change, Discount, etc.) ---
            const footerKeywords = /cash\s*change|service\s*charge|rounding|discount|payment|balance|cash\s*paid|card\s*paid|eway|bill\s*to|receipt\s*no|visa|mastercard|amex|cashback|earn\s+point/;
            if (cells.length <= 3 && footerKeywords.test(cells[0].toLowerCase())) {
                continue;
            }

            // --- Product name row (colspan=4) - save for next item ---
            if (rowHtml.includes('colspan="4"') || rowHtml.includes("colspan='4'")) {
                if (cells[0] && cells[0].length > 2 && !/sub\s*total|sst|service|rounding|total|cash|visa|mastercard/i.test(cells[0])) {
                    result._lastProductName = cells[0].replace(/<\/?[^>]+>/g, '').trim();
                }
                continue;
            }

            // --- Item line ---
            // Expect at least 3 cells: qty, description, amount (Malaysian format)
            // OR cells[0]=qty, cells[1]=price (if name is in previous row with colspan=4)
            if (cells.length >= 2) {
                const amountCell = cells[cells.length - 1];
                const amount = extractNumber(amountCell);
                if (amount === null) continue;

                // Determine format: 
                // Format 1: cells = [qty, name, price] (qty is just a number)
                // Format 2: cells = [name, qty, price] (qty has UNIT suffix)
                let desc, qty, price;
                
                const firstCell = cells[0];
                const lastAmtIdx = cells.length - 1;
                
                // Check if first cell is a pure number (format 1)
                if (/^\d+\.?\d*$/.test(firstCell.trim())) {
                    // Format 1: cells = [qty, name, price]
                    qty = parseFloat(firstCell) || 1;
                    desc = cells.length >= 3 ? cells[1] : '';
                    price = cells.length >= 3 ? extractNumber(cells[2]) : amount;
                } else {
                    // Format 2: cells = [name, qty, price] or just [name, price]
                    desc = firstCell;
                    qty = 1;
                    price = amount;
                    
                    // Try to extract quantity from second cell if it looks like a quantity
                    if (cells[1]) {
                        const qtyMatch = cells[1].match(/(\d+(?:\.\d+)?)\s*(?:UNIT|PCS|KG|G|ML|CAN|BTL)?/i);
                        if (qtyMatch) {
                            qty = parseFloat(qtyMatch[1]);
                        }
                    }
                }
                
                // Skip if this looks like a header row
                if (/desc|item|qty|price|amount|u\.?\s*price/i.test(desc)) {
                    continue;
                }

                // Skip if this is a subtotal/tax/total row
                if (/sub\s*total|sst|service|rounding|total|rounded/i.test(desc)) {
                    continue;
                }

                // Use the saved product name if available (from colspan=4 row)
                let itemName = result._lastProductName || desc;
                
                // Clean up item name
                itemName = itemName.replace(/<\/?[^>]+>/g, '').replace(/\*\*/g, '').replace(/\|.*$/, '').trim();
                
                // If name is too short or looks like quantity, use the cell
                if (itemName.length < 3 || /^\d+\.?\d*\s*(unit|pcs|kg|g|ml)?\s*\*?$/i.test(itemName)) {
                    itemName = desc.replace(/<\/?[^>]+>/g, '').replace(/\*\*/g, '').trim();
                }

                result.items.push({
                    name: itemName,
                    quantity: qty,
                    price: price || amount,
                    total: amount
                });
                
                // Reset the saved product name after using it
                result._lastProductName = null;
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
    // 6. DERIVE SUBTOTAL/TOTAL FROM ITEMS
    // ============================================
    if (result.items.length > 0) {
        const itemsSum = result.items.reduce((acc, i) => acc + (i.total || 0), 0);
        if (!result.subtotal) {
            result.subtotal = itemsSum;
        }
        if (!result.total_amount) {
            // For simple receipts without total row, use items sum as total
            result.total_amount = itemsSum;
        }
    }

    // ============================================
    // 7. CATEGORY (simple)
    // ============================================
    result.merchant_category = inferCategory(result.merchant_name);

    // ============================================
    // 8. CONFIDENCE & NOTES
    // ============================================
    let fields = 0;
    let maxFields = 5;
    
    if (result.merchant_name) fields++;
    if (result.transaction_date) fields++;
    if (result.total_amount) fields++;
    if (result.currency === 'MYR') fields++; // Correct currency
    if (result.items.length > 0) fields++;
    
    result.confidence_score = fields / maxFields;

    const notes = [];
    if (!result.merchant_name) notes.push('Merchant name could not be extracted');
    if (!result.transaction_date) notes.push('Transaction date could not be extracted');
    if (!result.total_amount) notes.push('Total amount could not be extracted');
    if (result.items.length === 0) notes.push('Line items could not be extracted');
    if (result.confidence_score < 0.5) notes.push('Low confidence in extraction quality');
    if (result.merchant_category === 'Other' && result.merchant_name) notes.push('Category could not be determined');
    if (notes.length > 0) result.extraction_notes = notes.join('; ');

    return result;
}

/**
 * Parse date string in DD/MM/YYYY, MM/DD/YYYY, or YYYY-MM-DD, or Malaysian DD/Mon/YYYY
 * Returns YYYY-MM-DD
 */
const monthMap = {
    'jan': 0, 'feb': 1, 'mar': 2, 'apr': 3, 'may': 4, 'jun': 5,
    'jul': 6, 'aug': 7, 'sep': 8, 'oct': 9, 'nov': 10, 'dec': 11
};

function parseDate(dateStr) {
    dateStr = dateStr.trim();
    
    // ISO format already fine
    if (/^\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}$/.test(dateStr)) {
        return dateStr.replace(/[\/]/g, '-');
    }

    // Malaysian format: DD/Mon/YYYY or DD-Mon-YYYY (e.g., 02/Apr/2026)
    // Also handles "02/Apr/2026 21:00:38" format with time appended
    const malayMatch = dateStr.match(/^(\d{1,2})[\/\-.](\w{3})[\/\-.\s]+(\d{2,4})/i);
    if (malayMatch) {
        const day = parseInt(malayMatch[1], 10);
        const monthStr = malayMatch[2].toLowerCase();
        let year = parseInt(malayMatch[3], 10);
        if (year < 100) year += 2000;
        
        const month = monthMap[monthStr];
        if (month === undefined) return null;
        if (day < 1 || day > 31) return null;
        
        const monthStrPad = (month + 1).toString().padStart(2, '0');
        const dayStr = day.toString().padStart(2, '0');
        return `${year}-${monthStrPad}-${dayStr}`;
    }

    // DD/MM/YYYY or MM/DD/YYYY
    const parts = dateStr.split(/[\/\-.]/);
    if (parts.length !== 3) return null;

    let a = parseInt(parts[0], 10);
    let b = parseInt(parts[1], 10);
    let year = parseInt(parts[2], 10);
    if (year < 100) year += 2000;

    // If b > 12, then a is day, b is month; else a is day, b is month (for Malaysian receipts DD/MM/YYYY)
    let day, month;
    if (b > 12) {
        day = a;
        month = b - 1;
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
 * Infer merchant category from name (enhanced for Malaysian merchants)
 */
function inferCategory(merchantName) {
    if (!merchantName) return 'Other';
    const name = merchantName.toLowerCase();

    const categories = {
        'Food & Dining': ['restaurant', 'cafe', 'coffee', 'pizza', 'burger', 'sushi', 'grill', 'kitchen', 'diner', 'bistro', 'bar', 'pub', 'food', 'bakery', 'starbucks', 'mcdonalds', 'kfc', 'subway', 'chipotle', 'nasi', 'kedai', 'kopitiam', 'makan', 'teh', 'kopi', 'mamak', 'nasi campur', 'roti', 'sultan', 'secret recipe', 'pizza hut', 'domino', 'old town', 'mad about', 'old white city', 'qcoffee', 'beans', 'dcreme', 'dumpling', 'wok', 'hot pot', 'sushi king', 'sakae', 'central', 'express', 'food court', 'foodcourt', 'banquet', 'banjaran', 'marrybrown', 'kfc', 'mcd', 'wendy', 'jollibee', 'chowking', 'tgi friday', 'tgi', 'canyon', 'steakhouse', 'burger lab', 'burger maker', 'fatburger'],
        'Transportation': ['gas', 'fuel', 'shell', 'chevron', 'exxon', 'bp', 'uber', 'lyft', 'taxi', 'parking', 'petrol', 'caltex', 'petron', 'esso', 'mobil', 'petronas', 'setel', 'touch n go', 'tng', 'lrt', 'mrt', 'ktm', 'kuala lumpur transport', 'car', 'automobile'],
        'Shopping': ['walmart', 'target', 'costco', 'kroger', 'safeway', 'best buy', 'apple', 'amazon', 'shopee', 'lazada', 'giant', 'cold storage', 'jaya', 'aeon', 'tesco', 'mynews', 'sdn', 'bhd', 'emporium', 'parkson', 'sunway', 'mid valley', 'pavilion', 'suria', 'starhill', 'lotus', 'econsave', '99 speedmart', 'shop', 'store', 'mart', 'hypermarket', 'supermarket', 'retail'],
        'Entertainment': ['netflix', 'spotify', 'hulu', 'disney', 'movie', 'cinema', 'game', 'steam', 'tonton', 'iflix', 'viu', 'youtube', 'playstation', 'xbox', 'gsc', 'tgv', 'cinema', 'bowling', 'arcade', 'escape room', 'theme park', 'zoo', 'aquaria', 'upside down', 'sunway lagoon'],
        'Utilities': ['electric', 'power', 'water', 'internet', 'phone', 'mobile', 'unifi', 'maxis', 'celcom', 'digi', 'telenor', 'uum', 'tenaga', 'splash', 'air selangor', 'tnb', 'water', 'tm point', 'maxis centre'],
        'Healthcare': ['pharmacy', 'cvs', 'walgreens', 'hospital', 'clinic', 'medical', 'guardian', 'watsons', 'careplus', 'sunway medical', 'kpj', 'gleneagles', 'hospital', 'clinic', 'doctor', 'dental', 'optometrist', 'alpro', 'aeon wellness'],
        'Travel': ['hotel', 'motel', 'inn', 'airbnb', 'booking', 'marriott', 'hilton', 'hertz', 'enterprise', 'avis', 'agoda', 'traveloka', 'airasia', 'malindo', 'firefly', 'batik', 'malaysia airline', 'singapore airline', 'cx', 'cathay', 'hotel', 'resort', 'homestay', 'villa'],
        'Office Supplies': ['staples', 'office depot', 'fedex', 'ups', 'usps', 'dhl', 'printing', 'print', 'copier', 'printer', 'stationery', 'art friend', 'better buy', 'power tool'],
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
