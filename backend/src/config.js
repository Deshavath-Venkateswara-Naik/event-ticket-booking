import 'dotenv/config';

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}. See backend/.env.example.`);
  }
  return value;
}

function positiveInt(name, max = Number.MAX_SAFE_INTEGER) {
  const value = Number(required(name));
  if (!Number.isInteger(value) || value <= 0 || value > max) {
    throw new Error(`Environment variable ${name} must be a whole number from 1 to ${max}.`);
  }
  return value;
}

export const config = {
  port: positiveInt('PORT'),
  corsOrigin: required('CORS_ORIGIN'),
  databaseUrl: required(process.env.NODE_ENV === 'test' ? 'TEST_DATABASE_URL' : 'DATABASE_URL'),
  jwtSecret: required('JWT_SECRET'),
  jwtExpiresIn: required('JWT_EXPIRES_IN'),
  webhookSecret: required('WEBHOOK_SECRET'),
  holdDurationSeconds: positiveInt('HOLD_DURATION_SECONDS'),
  expiryJobIntervalSeconds: positiveInt('EXPIRY_JOB_INTERVAL_SECONDS', 30),
  smtp: {
    host: required('SMTP_HOST'),
    port: positiveInt('SMTP_PORT'),
    user: required('SMTP_USER'),
    pass: required('SMTP_PASS'),
    from: required('MAIL_FROM'),
  },
};
