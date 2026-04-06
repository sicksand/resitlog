const fs = require('fs');
const path = require('path');

const CLOUDFLARE_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const CLOUDFLARE_API_KEY = process.env.CLOUDFLARE_API_KEY;

const CLOUDFLARE_IMAGES_API = `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/images/v1`;

async function uploadToCloudflareImages(buffer, filename, mimeType) {
    const formData = new FormData();
    
    const blob = new Blob([buffer], { type: mimeType });
    formData.append('file', blob, filename);

    const response = await fetch(CLOUDFLARE_IMAGES_API, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${CLOUDFLARE_API_KEY}`
        },
        body: formData
    });

    const data = await response.json();

    if (!data.success) {
        throw new Error(data.errors?.[0]?.message || 'Failed to upload to Cloudflare Images');
    }

    return {
        id: data.result.id,
        url: data.result.url,
        variants: data.result.variants
    };
}

async function deleteFromCloudflareImages(imageId) {
    const response = await fetch(`${CLOUDFLARE_IMAGES_API}/${imageId}`, {
        method: 'DELETE',
        headers: {
            'Authorization': `Bearer ${CLOUDFLARE_API_KEY}`
        }
    });

    const data = await response.json();
    return data.success;
}

function getImageUrl(variants) {
    if (variants && variants.length > 0) {
        return variants[0];
    }
    return null;
}

module.exports = {
    uploadToCloudflareImages,
    deleteFromCloudflareImages,
    getImageUrl
};
