# ReceiptScan SaaS - Multi-tenant Receipt Scanning Application

A multi-tenant receipt scanning SaaS application built with Node.js, Express, SQLite, and cost-effective OCR technology for receipt data extraction.

## Features

- **Multi-tenant Architecture**: Complete data isolation with tenant_id for each organization
- **Cost-Effective OCR**: Free OCR using OCR.space API + Tesseract.js fallback
- **Dual OCR Providers**: OCR.space (API) and Tesseract.js (self-hosted)
- **Dashboard**: View all receipts with search, filter, and analytics
- **Mobile Responsive**: Works seamlessly on desktop and mobile devices
- **Receipt Management**: Upload, view, edit, verify, and delete receipts
- **Real-time Processing**: Visual progress indicator during OCR processing
- **JWT Authentication**: Secure login with token-based authentication

## Tech Stack

| Component | Technology |
|-----------|------------|
| Frontend | HTML5, Tailwind CSS, Vanilla JavaScript |
| Backend | Node.js, Express.js |
| Database | SQLite (better-sqlite3) |
| OCR | OCR.space API + Tesseract.js (self-hosted) |
| Authentication | JWT (jsonwebtoken) |
| File Upload | Multer |

## OCR Options (No OpenAI Required!)

This application uses **completely free** OCR solutions:

### Primary: OCR.space API
- **Cost**: FREE (25,000 requests/month)
- **Setup**: Just sign up at https://ocr.space/ocrapi for an API key
- **Speed**: Fast cloud-based processing
- **Accuracy**: Good for clear receipts

### Fallback: Tesseract.js
- **Cost**: COMPLETELY FREE (self-hosted)
- **Setup**: No API key needed, runs locally
- **Speed**: Slower (first run downloads language data)
- **Accuracy**: Good for most receipts, no internet required

## Project Structure

```
receipt-scan-saas/
├── package.json              # Node.js dependencies
├── .env.example              # Environment configuration template
├── README.md                 # This file
├── deploy/                   # Deployment files
│   ├── deploy.sh            # Automated deployment script
│   ├── nginx.conf           # Nginx reverse proxy config
│   └── receiptscan.service  # Systemd service file
│
├── server/                   # Backend code
│   ├── server.js            # Main Express application
│   ├── schema.sql           # Database schema
│   ├── database.js          # SQLite database operations
│   ├── middleware/
│   │   └── auth.js          # JWT authentication middleware
│   ├── routes/
│   │   ├── auth.js          # Authentication routes
│   │   └── receipts.js      # Receipt CRUD routes
│   └── services/
│       └── ocr.js           # OCR service (OCR.space + Tesseract)
│
├── public/                   # Frontend static files
│   ├── index.html           # Landing page
│   ├── login.html           # Login/Register page
│   ├── dashboard.html       # Main dashboard
│   ├── upload.html          # Receipt upload page
│   ├── css/
│   │   └── styles.css       # Custom styles
│   └── js/
│       ├── api.js           # API client
│       ├── ui.js            # UI utilities
│       ├── dashboard.js     # Dashboard logic
│       └── upload.js        # Upload logic
│
└── uploads/                  # Uploaded receipt images
```

## Prerequisites

- Node.js 18+ 
- npm or yarn
- OCR.space API key (optional - free test key included)
- A VPS with SSH access

## Installation (Local Development)

### 1. Clone and Install Dependencies

```bash
cd receipt-scan-saas
npm install
```

### 2. Configure Environment

Copy the example environment file:

```bash
cp .env.example .env
```

Edit `.env` with your configuration:

```env
PORT=3000
NODE_ENV=development
JWT_SECRET=your-secure-random-string

# OCR Configuration
OCR_PROVIDER=ocr_space
OCR_SPACE_API_KEY=helloworld
OCR_TIMEOUT=15000

FRONTEND_URL=http://localhost:3000
```

**Get your free OCR.space API key**: https://ocr.space/ocrapi

### 3. Start the Server

```bash
npm start
```

The server will start on http://localhost:3000

## VPS Deployment (Port 80/443)

Since your VPS doesn't allow port 3000 externally, we'll use a **reverse proxy** setup. The app runs on port 3000 internally, and nginx forwards traffic from port 80 to it.

### Option 1: Automated Deployment

The easiest way to deploy is using the automated deployment script:

```bash
# Upload the project to your VPS, then run:
cd receipt-scan-saas
chmod +x deploy/deploy.sh
sudo ./deploy/deploy.sh
```

### Option 2: Manual Deployment

#### Step 1: Connect to Your VPS

```bash
ssh your-user@your-server-ip
```

#### Step 2: Install Required Software

```bash
# Update system
sudo apt update && sudo apt upgrade -y

# Install Node.js
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo bash -
sudo apt install -y nodejs

# Install Nginx
sudo apt install -y nginx

# Verify installations
node --version
npm --version
nginx -v
```

#### Step 3: Upload Application Files

Upload the project to your VPS. You can use SCP, SFTP, or git clone:

```bash
# Example using git
git clone https://your-repo-url.git /var/www/receipt-scan-saas
```

Or using SCP from your local machine:

```bash
scp -r /path/to/receipt-scan-saas user@your-server:/var/www/
```

#### Step 4: Install Dependencies

```bash
cd /var/www/receipt-scan-saas
npm install --production
```

#### Step 5: Create Required Directories

```bash
mkdir -p /var/www/receipt-scan-saas/uploads
mkdir -p /var/www/receipt-scan-saas/data
mkdir -p /var/log/receiptscan
```

#### Step 6: Configure Environment

```bash
sudo mkdir -p /etc/receiptscan
sudo nano /etc/receiptscan/.env
```

Add the following configuration:

```env
# ReceiptScan Environment Configuration
PORT=3000
NODE_ENV=production

# Generate a secure JWT secret:
# openssl rand -base64 32
JWT_SECRET=your-super-secure-random-string-here

# OCR Configuration
OCR_PROVIDER=ocr_space
OCR_SPACE_API_KEY=helloworld  # Or your own key from ocr.space
OCR_TIMEOUT=15000

# Domain and URLs
DOMAIN_NAME=your-domain.com
FRONTEND_URL=http://your-domain.com
```

#### Step 7: Set Permissions

```bash
sudo chown -R www-data:www-data /var/www/receipt-scan-saas
sudo chmod -R 755 /var/www/receipt-scan-saas
```

#### Step 8: Configure Nginx Reverse Proxy

Create the nginx configuration:

```bash
sudo nano /etc/nginx/sites-available/receiptscan
```

Add this configuration (replace `your-domain.com` with your actual domain):

```nginx
server {
    listen 80;
    server_name your-domain.com www.your-domain.com;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
        
        # Timeouts
        proxy_connect_timeout 60s;
        proxy_send_timeout 60s;
        proxy_read_timeout 60s;
    }
}
```

Enable the site and test:

```bash
sudo ln -s /etc/nginx/sites-available/receiptscan /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

#### Step 9: Set Up Systemd Service (Auto-start on Boot)

Create the service file:

```bash
sudo nano /etc/systemd/system/receiptscan.service
```

Add this content:

```ini
[Unit]
Description=ReceiptScan SaaS
After=network.target

[Service]
Type=simple
User=www-data
Group=www-data
WorkingDirectory=/var/www/receipt-scan-saas
ExecStart=/usr/bin/node /var/www/receipt-scan-saas/server/server.js
Restart=always
Environment=NODE_ENV=production
EnvironmentFile=/etc/receiptscan/.env

# Security hardening
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/www/receipt-scan-saas/uploads /var/www/receipt-scan-saas/data

# Logging
StandardOutput=journal
StandardError=journal
SyslogIdentifier=receiptscan

[Install]
WantedBy=multi-user.target
```

Enable and start the service:

```bash
sudo systemctl daemon-reload
sudo systemctl enable receiptscan
sudo systemctl start receiptscan
```

Check the status:

```bash
sudo systemctl status receiptscan
```

View logs:

```bash
# Real-time logs
sudo journalctl -u receiptscan -f

# Recent logs
sudo journalctl -u receiptscan --no-pager | tail -50
```

#### Step 10: Access Your Application

Your application should now be accessible at:
- **HTTP**: http://your-domain.com
- **API**: http://your-domain.com/api

## Adding HTTPS (Let's Encrypt)

For production, you should enable HTTPS:

### Step 1: Install Certbot

```bash
sudo apt install -y certbot python3-certbot-nginx
```

### Step 2: Obtain SSL Certificate

```bash
sudo certbot --nginx -d your-domain.com -d www.your-domain.com
```

Certbot will automatically modify your nginx config to enable HTTPS and redirect HTTP to HTTPS.

### Step 3: Verify Auto-renewal

```bash
sudo certbot renew --dry-run
```

## Managing Your Application

### Start/Stop/Restart

```bash
sudo systemctl start receiptscan
sudo systemctl stop receiptscan
sudo systemctl restart receiptscan
```

### View Logs

```bash
# Real-time logs
sudo journalctl -u receiptscan -f

# All logs
sudo journalctl -u receiptscan

# Last 100 lines
sudo journalctl -u receiptscan --no-pager | tail -100
```

### Check Status

```bash
sudo systemctl status receiptscan
```

### Restart After Code Changes

```bash
sudo systemctl restart receiptscan
```

## OCR Configuration Options

### Option 1: OCR.space Only (Recommended)

```env
OCR_PROVIDER=ocr_space
OCR_SPACE_API_KEY=your-api-key
```

### Option 2: Tesseract.js Only (Fully Offline)

```env
OCR_PROVIDER=tesseract
```

### Option 3: Hybrid (Best Reliability)

```env
OCR_PROVIDER=hybrid
OCR_SPACE_API_KEY=your-api-key
```

## API Endpoints

### Authentication

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | /api/auth/register | Create new account & tenant |
| POST | /api/auth/login | Login and get tokens |
| GET | /api/auth/me | Get current user profile |
| POST | /api/auth/logout | Logout |
| POST | /api/auth/refresh | Refresh access token |

### Receipts

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | /api/receipts/upload | Upload and process receipt |
| GET | /api/receipts | List receipts (with filters) |
| GET | /api/receipts/:id | Get receipt details |
| PUT | /api/receipts/:id | Update receipt data |
| PUT | /api/receipts/:id/verify | Mark as verified |
| DELETE | /api/receipts/:id | Delete receipt |
| GET | /api/receipts/stats/categories | Spending by category |
| GET | /api/receipts/stats/monthly | Monthly spending trend |

## Environment Variables

| Variable | Required | Description | Default |
|----------|----------|-------------|---------|
| PORT | No | Internal server port | 3000 |
| NODE_ENV | No | Environment | development |
| JWT_SECRET | Yes | Secret key for JWT tokens | - |
| OCR_PROVIDER | No | OCR provider | ocr_space |
| OCR_SPACE_API_KEY | For OCR.space | Free API key | helloworld |
| OCR_TIMEOUT | No | OCR timeout (ms) | 15000 |
| DOMAIN_NAME | No | Your domain | - |
| FRONTEND_URL | No | Frontend URL for CORS | localhost:3000 |

## Troubleshooting

### Application Won't Start

```bash
# Check for port conflicts
sudo lsof -i :3000

# Check Node.js errors
sudo journalctl -u receiptscan -n 50
```

### Nginx Errors

```bash
# Test nginx config
sudo nginx -t

# Check nginx status
sudo systemctl status nginx

# Check nginx error logs
sudo tail -50 /var/log/nginx/error.log
```

### OCR Not Working

1. Check `OCR_SPACE_API_KEY` is set
2. Try hybrid mode: `OCR_PROVIDER=hybrid`
3. Check logs for OCR errors

### Database Errors

1. Check file permissions on data directory
2. Delete `data/receipts.db` and restart to reinitialize

### CORS Errors

1. Update `FRONTEND_URL` in .env
2. Restart the application

## Performance Tips

- **Tesseract.js**: First run downloads ~20MB language data
- **OCR.space**: Rate limited to 25,000 requests/month free
- **SQLite**: For high traffic, consider migrating to PostgreSQL
- **Memory**: Increase Node.js memory limit for heavy loads

## Backup and Restore

### Backup

```bash
# Backup database
sudo cp /var/www/receipt-scan-saas/data/receipts.db /backup/receipts.db.$(date +%Y%m%d)

# Backup uploads
sudo tar -czf /backup/uploads.$(date +%Y%m%d).tar.gz /var/www/receipt-scan-saas/uploads

# Backup environment
sudo cp /etc/receiptscan/.env /backup/.env.$(date +%Y%m%d)
```

### Restore

```bash
# Restore database
sudo cp /backup/receipts.db.20240101 /var/www/receipt-scan-saas/data/receipts.db
sudo chown www-data:www-data /var/www/receipt-scan-saas/data/receipts.db

# Restart app
sudo systemctl restart receiptscan
```

## License

MIT License

## Support

For issues and feature requests, please open a GitHub issue.
