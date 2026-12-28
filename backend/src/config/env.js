const required = ['MONGO_URI', 'JWT_SECRET', 'EMAIL_OTP_SECRET', 'CAPTCHA_SECRET'];

function loadEnv() {
  if (process.env.DEMO_MODE === 'true') {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('DEMO_MODE cannot be enabled in production');
    }
    return;
  }
  if (process.env.DATABASE_MODE === 'mysql') {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('DATABASE_MODE=mysql is for local development only');
    }
    const mysqlRequired = ['MYSQL_HOST', 'MYSQL_USER', 'MYSQL_DATABASE'];
    for (const key of mysqlRequired) {
      if (!process.env[key]) throw new Error(`Missing required environment variable: ${key}`);
    }
    return;
  }
  if (process.env.DATABASE_MODE && process.env.DATABASE_MODE !== 'mongo') {
    throw new Error('DATABASE_MODE must be mysql or mongo');
  }
  for (const key of required) {
    if (!process.env[key]) {
      throw new Error(`Missing required environment variable: ${key}`);
    }
  }
}

module.exports = { loadEnv };
