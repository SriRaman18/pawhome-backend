// Runs before every test file, before the app is imported.
// Tests never read the real .env: every value is set here explicitly, so tests
// can never connect to a development or production database by accident.
process.env.NODE_ENV = "test";
process.env.MONGODB_URI = "mongodb://127.0.0.1:1/pawhome-test-placeholder";
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
process.env.CORS_ORIGINS = "http://localhost:3000";
process.env.COOKIE_DOMAIN = "";
process.env.TRUST_PROXY = "0";
// Fast password hashing and generous rate limits for tests.
// (rateLimit.test.ts lowers the limits on purpose to test them.)
process.env.BCRYPT_ROUNDS = "4";
process.env.RATE_LIMIT_AUTH_PER_MINUTE = "1000";
process.env.RATE_LIMIT_WRITE_PER_MINUTE = "1000";
// Fake Cloudinary credentials: tests never call the real Cloudinary API.
process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
process.env.CLOUDINARY_API_KEY = "123456789012345";
process.env.CLOUDINARY_API_SECRET = "test-cloudinary-secret";
