#!/bin/bash

# ReceiptScan SaaS - Automated Deployment Script
# Run this script on your VPS to deploy the application

set -e  # Exit on error

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo -e "${GREEN}🚀 Starting ReceiptScan SaaS Deployment${NC}"
echo "=========================================="

# Check if running as root
if [ "$EUID" -ne 0 ]; then
    echo -e "${YELLOW}⚠️  Note: Not running as root. Some steps may require sudo.${NC}"
fi

# Step 1: Update system
echo -e "\n${GREEN}📦 Step 1: Updating system packages...${NC}"
apt-get update && apt-get upgrade -y

# Step 2: Install Node.js
echo -e "\n${GREEN}📦 Step 2: Installing Node.js...${NC}"
if command -v node &> /dev/null; then
    echo "Node.js is already installed: $(node --version)"
else
    # Install Node.js 18.x
    curl -fsSL https://deb.nodesource.com/setup_18.x | bash -
    apt-get install -y nodejs
    echo "Node.js installed: $(node --version)"
fi

# Step 3: Install Nginx
echo -e "\n${GREEN}🌐 Step 3: Installing Nginx...${NC}"
if command -v nginx &> /dev/null; then
    echo "Nginx is already installed"
else
    apt-get install -y nginx
    systemctl enable nginx
    systemctl start nginx
    echo "Nginx installed and started"
fi

# Step 4: Create application directory
echo -e "\n${GREEN}📁 Step 4: Setting up application directory...${NC}"
APP_DIR="/var/www/receipt-scan-saas"
if [ -d "$APP_DIR" ]; then
    echo "Application directory exists. Backing up..."
    BACKUP_DIR="/var/www/receipt-scan-saas-backup-$(date +%Y%m%d-%H%M%S)"
    cp -r "$APP_DIR" "$BACKUP_DIR"
    echo "Backup created at: $BACKUP_DIR"
else
    mkdir -p "$APP_DIR"
fi

# Step 5: Clone/upload application
echo -e "\n${GREEN}📥 Step 5: Copying application files...${NC}"
echo "Copy your application files to: $APP_DIR"
echo "You can use git clone, SCP, or FTP"

# Step 6: Install dependencies
echo -e "\n${GREEN}📦 Step 6: Installing Node.js dependencies...${NC}"
cd "$APP_DIR"
npm install --production

# Step 7: Create environment file
echo -e "\n${GREEN}⚙️  Step 7: Configuring environment...${NC}"
ENV_FILE="/etc/receiptscan/.env"
mkdir -p /etc/receiptscan

cat > "$ENV_FILE" << 'EOF'
# ReceiptScan SaaS Environment Configuration
PORT=3000
NODE_ENV=production

# Generate a secure random string for JWT_SECRET
# You can generate one with: openssl rand -base64 32
JWT_SECRET=your-super-secure-random-string-here

# OCR Configuration
OCR_PROVIDER=ocr_space
OCR_SPACE_API_KEY=helloworld

# Domain configuration
DOMAIN_NAME=your-domain.com
FRONTEND_URL=http://your-domain.com
EOF

echo "Environment file created at: $ENV_FILE"
echo -e "${YELLOW}⚠️  Please edit $ENV_FILE and set:${NC}"
echo "  - JWT_SECRET (generate with: openssl rand -base64 32)"
echo "  - DOMAIN_NAME (your domain)"
echo "  - OCR_SPACE_API_KEY (your free API key from https://ocr.space/ocrapi)"

# Step 8: Create required directories
echo -e "\n${GREEN}📁 Step 8: Creating required directories...${NC}"
mkdir -p "$APP_DIR/uploads"
mkdir -p "$APP_DIR/data"
mkdir -p /var/log/receiptscan

# Step 9: Set permissions
echo -e "\n${GREEN}🔐 Step 9: Setting permissions...${NC}"
chown -R www-data:www-data "$APP_DIR"
chmod -R 755 "$APP_DIR"

# Step 10: Copy Nginx configuration
echo -e "\n${GREEN}🌐 Step 10: Configuring Nginx...${NC}"
NGINX_CONF="/etc/nginx/sites-available/receiptscan"
cp deploy/nginx.conf "$NGINX_CONF"

echo -e "${YELLOW}⚠️  Please edit $NGINX_CONF and set your domain name${NC}"
echo "Then run: sudo ln -s /etc/nginx/sites-available/receiptscan /etc/nginx/sites-enabled/"
echo "And: sudo nginx -t && sudo systemctl reload nginx"

# Step 11: Copy systemd service
echo -e "\n${GREEN}🔧 Step 11: Setting up systemd service...${NC}"
SERVICE_FILE="/etc/systemd/system/receiptscan.service"
cp deploy/receiptscan.service "$SERVICE_FILE"
systemctl daemon-reload
systemctl enable receiptscan

echo -e "\n${GREEN}✅ Deployment steps completed!${NC}"
echo "=========================================="
echo -e "${YELLOW}Next steps:${NC}"
echo "1. Edit environment: sudo nano $ENV_FILE"
echo "2. Edit nginx config: sudo nano $NGINX_CONF"
echo "3. Enable site: sudo ln -s /etc/nginx/sites-available/receiptscan /etc/nginx/sites-enabled/"
echo "4. Test nginx: sudo nginx -t"
echo "5. Reload nginx: sudo systemctl reload nginx"
echo "6. Start app: sudo systemctl start receiptscan"
echo "7. Check status: sudo systemctl status receiptscan"
echo "8. View logs: sudo journalctl -u receiptscan -f"
echo ""
echo -e "${GREEN}🎉 Good luck with your deployment!${NC}"
