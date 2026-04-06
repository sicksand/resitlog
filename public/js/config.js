/**
 * Application Configuration
 * Fetches config from server and provides app-wide settings
 * 
 * Usage: Set APP_NAME in .env to change the app name dynamically
 * Example: APP_NAME=MyReceiptApp
 */

const AppConfig = {
    appName: 'ResitLog',
    version: '1.0.0',
    loaded: false,

    /**
     * Initialize configuration by fetching from server
     * @returns {Promise<Object>}
     */
    async init() {
        if (this.loaded) {
            return this;
        }

        try {
            const response = await fetch('/api/config');
            if (response.ok) {
                const config = await response.json();
                this.appName = config.appName || this.appName;
                this.version = config.version || this.version;
                this.loaded = true;
            }
        } catch (error) {
            console.warn('Could not fetch app config, using defaults');
        }

        return this;
    },

    /**
     * Get the app name
     * @returns {string}
     */
    getAppName() {
        return this.appName;
    },

    /**
     * Update page title with app name
     * Handles titles with data-app-title attribute
     */
    updatePageTitle() {
        const titleEl = document.querySelector('[data-app-title]');
        if (titleEl) {
            let title = titleEl.getAttribute('data-app-title');
            if (title.includes('{APP_NAME}')) {
                title = title.replace('{APP_NAME}', this.appName);
            } else if (title.includes('ResitLog')) {
                // Keep the page-specific part and replace app name
                const parts = title.split(' - ');
                if (parts.length === 2) {
                    title = `${parts[0]} - ${this.appName}`;
                } else {
                    title = this.appName;
                }
            }
            document.title = title;
        }
    },

    /**
     * Update all elements with data-app-name attribute
     */
    updateAppNameElements() {
        document.querySelectorAll('[data-app-name]').forEach(el => {
            el.textContent = this.appName;
        });
    },

    /**
     * Run all initialization tasks
     */
    async bootstrap() {
        await this.init();
        this.updatePageTitle();
        this.updateAppNameElements();
        return this;
    }
};

// Auto-initialize if DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => AppConfig.bootstrap());
} else {
    AppConfig.bootstrap();
}

// Export for module systems
if (typeof module !== 'undefined' && module.exports) {
    module.exports = AppConfig;
}
