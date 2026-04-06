/**
 * Redis Cache Service
 * Uses ioredis for caching session data and API responses
 */

const Redis = require('ioredis');

let redis = null;

// Initialize Redis connection
function initRedis() {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
    
    try {
        redis = new Redis(redisUrl, {
            maxRetriesPerRequest: 3,
            retryDelayOnFailover: 100,
            lazyConnect: true
        });
        
        redis.on('connect', () => {
            console.log('✅ Redis connected');
        });
        
        redis.on('error', (err) => {
            console.error('❌ Redis error:', err.message);
            redis = null;
        });
        
        // Try to connect
        redis.connect().catch(() => {
            console.log('⚠️ Redis not available, running without cache');
            redis = null;
        });
        
    } catch (err) {
        console.log('⚠️ Redis not available:', err.message);
        redis = null;
    }
}

// Cache helpers
const Cache = {
    // Get value from cache
    async get(key) {
        if (!redis) return null;
        try {
            const value = await redis.get(key);
            return value ? JSON.parse(value) : null;
        } catch (e) {
            return null;
        }
    },
    
    // Set value in cache with TTL
    async set(key, value, ttlSeconds = 300) {
        if (!redis) return;
        try {
            await redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
        } catch (e) {
            // Silent fail
        }
    },
    
    // Delete key from cache
    async del(key) {
        if (!redis) return;
        try {
            await redis.del(key);
        } catch (e) {
            // Silent fail
        }
    },
    
    // Check if Redis is available
    isReady() {
        return redis && redis.status === 'ready';
    }
};

module.exports = { initRedis, Cache };
