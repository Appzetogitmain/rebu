import { loadEnvFile } from 'node:process'
import path from 'node:path'

try {
  loadEnvFile(path.resolve('.env'))
} catch {}

// All runtime settings come from environment variables (see .env.example).
const req = (key, fallback) => {
  const v = process.env[key] ?? fallback
  if (v === undefined || v === '') throw new Error(`Missing env var ${key}`)
  return v
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 4000),
  mongoUri: req('MONGO_URI', 'mongodb://127.0.0.1:27017/rebu'),
  jwtSecret: req('JWT_SECRET'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '30d',
  adminJwtExpiresIn: process.env.ADMIN_JWT_EXPIRES_IN || '12h',
  // Public address for links to uploaded files (e.g. https://rebu.live). Blank = the address the request came in on.
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/$/, ''),
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean),
  otpProvider: process.env.OTP_PROVIDER || 'mock',
  // Code requests allowed per IP per 10 minutes. Only the end-to-end suites
  // raise it: they sign a couple of dozen numbers in on one address.
  otpSendLimit: Number(process.env.OTP_SEND_LIMIT || 5),
  demoPhone: process.env.DEMO_PHONE || '',
  demoOtp: process.env.DEMO_OTP || '',
  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID || '',
    keySecret: process.env.RAZORPAY_KEY_SECRET || '',
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
  },
  // SMS for OTP: OTP_PROVIDER=smsindiahub | msg91 | twilio (mock logs the code).
  smsIndiaHub: {
    apiKey: process.env.SMSINDIAHUB_API_KEY || '',
    senderId: process.env.SMSINDIAHUB_SENDER_ID || '',
    templateId: process.env.SMSINDIAHUB_TEMPLATE_ID || '', // DLT template id
    peId: process.env.SMSINDIAHUB_PE_ID || '', // DLT principal entity id
    route: process.env.SMSINDIAHUB_ROUTE || '', // optional, from the SMS India Hub panel
    // Must match the DLT template exactly; {code} is replaced with the OTP.
    text:
      process.env.SMSINDIAHUB_TEXT ||
      'Welcome to the REBU powered by Appzeto.Your OTP for registration is {code}.BGADEC',
  },
  msg91: {
    authKey: process.env.MSG91_AUTH_KEY || '',
    templateId: process.env.MSG91_TEMPLATE_ID || '',
  },
  twilio: {
    sid: process.env.TWILIO_ACCOUNT_SID || '',
    token: process.env.TWILIO_AUTH_TOKEN || '',
    from: process.env.TWILIO_FROM || '',
  },
  // Push: a Firebase service-account JSON (file path or the JSON itself). Blank = no push.
  fcmServiceAccount: process.env.FCM_SERVICE_ACCOUNT || '',
  // Uploads: STORAGE=cloudinary uses CLOUDINARY_URL (cloudinary://key:secret@cloud); default is local disk.
  storage: process.env.STORAGE || 'local',
  cloudinaryUrl: process.env.CLOUDINARY_URL || '',
  agora: {
    appId: process.env.AGORA_APP_ID || '',
    certificate: process.env.AGORA_APP_CERTIFICATE || '',
    tokenTtl: Number(process.env.AGORA_TOKEN_TTL || 3600),
  },
}

if (env.isProd && env.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters in production')
}
