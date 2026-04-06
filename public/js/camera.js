/**
 * Camera Module for ResitLog
 * Handles camera access and capture for receipt scanning
 */

console.log('Camera.js loaded');

const Camera = {
    stream: null,
    videoElement: null,
    canvasElement: null,
    isActive: false,

    /**
     * Initialize camera interface
     * @param {HTMLVideoElement} videoElement - The video element for camera feed
     * @param {HTMLCanvasElement} canvasElement - The canvas for capturing frames
     */
    init(videoElement, canvasElement) {
        this.videoElement = videoElement;
        this.canvasElement = canvasElement;
    },

    /**
     * Check if camera API is available
     * @returns {boolean}
     */
    isAvailable() {
        return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    },

    /**
     * Start camera stream
     * @param {Object} options - Camera constraints
     * @returns {Promise<MediaStream>}
     */
    async start(options = {}) {
        if (!this.isAvailable()) {
            throw new Error('Camera API is not available in this browser');
        }

        const constraints = {
            video: {
                facingMode: 'environment', // Prefer rear camera on mobile
                width: { ideal: 1920 },
                height: { ideal: 1080 },
                ...options.video
            },
            audio: false
        };

        try {
            this.stream = await navigator.mediaDevices.getUserMedia(constraints);
            this.isActive = true;

            if (this.videoElement) {
                this.videoElement.srcObject = this.stream;
                await this.videoElement.play();
            }

            return this.stream;
        } catch (error) {
            this.isActive = false;
            if (error.name === 'NotAllowedError') {
                throw new Error('Camera permission denied. Please allow camera access to scan receipts.');
            } else if (error.name === 'NotFoundError') {
                throw new Error('No camera found on this device.');
            } else {
                throw new Error(`Failed to access camera: ${error.message}`);
            }
        }
    },

    /**
     * Stop camera stream
     */
    stop() {
        if (this.stream) {
            this.stream.getTracks().forEach(track => {
                track.stop();
            });
            this.stream = null;
        }
        this.isActive = false;

        if (this.videoElement) {
            this.videoElement.srcObject = null;
        }
    },

    /**
     * Capture current frame from video
     * @returns {Promise<File>}
     */
    async capture() {
        if (!this.stream || !this.videoElement) {
            throw new Error('Camera is not active');
        }

        const video = this.videoElement;
        const canvas = this.canvasElement || document.createElement('canvas');

        // Set canvas dimensions to match video
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;

        // Draw current video frame to canvas
        const context = canvas.getContext('2d');
        context.drawImage(video, 0, 0, canvas.width, canvas.height);

        // Convert to blob
        return new Promise((resolve, reject) => {
            canvas.toBlob((blob) => {
                if (blob) {
                    // Create a file from the blob
                    const filename = `receipt_${Date.now()}.jpg`;
                    const file = new File([blob], filename, {
                        type: 'image/jpeg',
                        lastModified: Date.now()
                    });
                    resolve(file);
                } else {
                    reject(new Error('Failed to capture image'));
                }
            }, 'image/jpeg', 0.95);
        });
    },

    /**
     * Capture and return as data URL for preview
     * @returns {string}
     */
    capturePreview() {
        if (!this.videoElement) {
            return null;
        }

        const canvas = this.canvasElement || document.createElement('canvas');
        canvas.width = this.videoElement.videoWidth;
        canvas.height = this.videoElement.videoHeight;

        const context = canvas.getContext('2d');
        context.drawImage(this.videoElement, 0, 0, canvas.width, canvas.height);

        return canvas.toDataURL('image/jpeg', 0.95);
    },

    /**
     * Switch between front and back cameras
     * @returns {Promise<void>}
     */
    async switchCamera() {
        if (!this.stream) return;

        // Get current facing mode
        const videoTrack = this.stream.getVideoTracks()[0];
        const settings = videoTrack.getSettings();
        const currentFacingMode = settings.facingMode;

        // Stop current stream
        this.stop();

        // Start with opposite facing mode
        const newFacingMode = currentFacingMode === 'environment' ? 'user' : 'environment';
        await this.start({
            video: { facingMode: newFacingMode }
        });
    },

    /**
     * Check if multiple cameras are available
     * @returns {Promise<boolean>}
     */
    async hasMultipleCameras() {
        try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const videoDevices = devices.filter(device => device.kind === 'videoinput');
            return videoDevices.length > 1;
        } catch {
            return false;
        }
    },

    /**
     * Get list of available camera devices
     * @returns {Promise<Array>}
     */
    async getDevices() {
        try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            return devices
                .filter(device => device.kind === 'videoinput')
                .map(device => ({
                    deviceId: device.deviceId,
                    label: device.label || `Camera ${device.deviceId.slice(0, 8)}`
                }));
        } catch {
            return [];
        }
    }
};

// Export for module systems
if (typeof module !== 'undefined' && module.exports) {
    module.exports = Camera;
}
