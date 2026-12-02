// index.js - Market Connect Backend (FULL UPDATED — Investor Masters + Role-Based Profile)
const express = require('express');
const mysql = require('mysql');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const http = require('http');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const nodemailer = require('nodemailer');
const sharp = require('sharp');
const { PDFDocument } = require('pdf-lib');

const PORT = 3012;
const app = express();
const server = http.createServer(app);

const UPLOAD_DIR = path.join(__dirname, '/uploads');

function ensureUploadDir() {
  try {
    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
      console.log('📁 Created upload directory:', UPLOAD_DIR);
    } else {
      console.log('📁 Upload directory exists:', UPLOAD_DIR);
    }
    fs.accessSync(UPLOAD_DIR, fs.constants.W_OK);
    console.log('✅ Upload directory is writable');
    return true;
  } catch (err) {
    console.error('❌ Upload directory error:', err.message);
    return false;
  }
}

const JWT_SECRET =
  process.env.JWT_SECRET ||
  'market_connect_super_secret_key_change_this_in_production_12345';
const JWT_EXPIRES_IN = '3650d';

const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  path: '/keshava/socket.io/',
  pingTimeout: 60000,
  pingInterval: 25000,
});

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(cors());
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Credentials', true);
  next();
});

app.use('/app/uploads', express.static(UPLOAD_DIR));


// const db = mysql.createPool({

//   host: 'localhost',
//   user: 'root',
//   password: '',
//   database: 'market_connect',

//   connectionLimit: 15,
//   queueLimit: 0,
//   waitForConnections: true,

//   connectTimeout: 30000,
//   acquireTimeout: 30000,
//   timeout: 60000,

//   enableKeepAlive: true,
//   keepAliveInitialDelay: 10000,

//   charset: 'utf8mb4',
//   multipleStatements: false,
// });

// ═══════════════════════════════════════════════════════════
// 🔌 MYSQL CONNECTION POOL  (fixes "Cannot enqueue Query after fatal error")
// ═══════════════════════════════════════════════════════════



const db = mysql.createPool({
  host: '66.116.235.37',
  user: 'swplonline_keshavastock_user',
  password: 'p@mqc4lxJdbf9Jna',
  database: 'swplonline_keshavastocktrading_db',

  connectionLimit: 15,
  queueLimit: 0,
  waitForConnections: true,

  connectTimeout: 30000,
  acquireTimeout: 30000,
  timeout: 60000,

  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,

  charset: 'utf8mb4',
  multipleStatements: false,
});

// Startup ping (non-fatal)
db.getConnection((err, conn) => {
  if (err) {
    console.error('❌ DB pool initial connect failed:', err.message);
    return;
  }
  conn.ping((pingErr) => {
    if (pingErr) console.error('❌ DB ping failed:', pingErr.message);
    else console.log('✅ MySQL Pool Ready');
  });
  conn.release();
});

// Safe query wrapper — retries once if the socket died
const dbQuery = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.query(sql, params, (err, result) => {
      if (err) {
        if (
          err.code === 'PROTOCOL_CONNECTION_LOST' ||
          err.code === 'ECONNRESET' ||
          err.code === 'ETIMEDOUT' ||
          err.fatal
        ) {
          console.warn('⚠️ DB connection lost — retrying query once...');
          return db.query(sql, params, (err2, result2) => {
            if (err2) return reject(err2);
            resolve(result2);
          });
        }
        return reject(err);
      }
      resolve(result);
    });
  });


const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, unique + path.extname(file.originalname).toLowerCase());
  },
});

const fileFilter = (req, file, cb) => {
  const allowedMimes = [
    'image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif',
    'application/pdf',
  ];
  if (allowedMimes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Invalid file type. Only JPG, PNG, WEBP, GIF, PDF allowed.'));
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 15 * 1024 * 1024 },
});

// ═══════════════════════════════════════════════════════════
// 🖼️ MEDIA PROCESSOR — WebP convert + compress + PDF resize
// ═══════════════════════════════════════════════════════════

async function processImageToWebp(file) {
  try {
    const inputPath = path.join(UPLOAD_DIR, file.filename);
    const baseName = path.parse(file.filename).name;
    const webpFilename = `${baseName}.webp`;
    const outputPath = path.join(UPLOAD_DIR, webpFilename);

    await sharp(inputPath)
      .rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78, effort: 4 })
      .toFile(outputPath);

    if (file.filename !== webpFilename && fs.existsSync(inputPath)) {
      try { fs.unlinkSync(inputPath); } catch (e) {}
    }

    const newSize = fs.statSync(outputPath).size;
    console.log(
      `🖼️ WebP: ${file.filename} → ${webpFilename} | ${(file.size / 1024).toFixed(0)}KB → ${(newSize / 1024).toFixed(0)}KB`
    );

    return { filename: webpFilename, size: newSize, converted: true };
  } catch (err) {
    console.error('❌ processImageToWebp error:', err.message);
    return { filename: file.filename, size: file.size, converted: false };
  }
}

async function processPdf(file) {
  try {
    const inputPath = path.join(UPLOAD_DIR, file.filename);
    const buffer = fs.readFileSync(inputPath);

    const pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
    const pageCount = pdfDoc.getPageCount();

    pdfDoc.setTitle('');
    pdfDoc.setAuthor('');
    pdfDoc.setSubject('');
    pdfDoc.setKeywords([]);
    pdfDoc.setProducer('');
    pdfDoc.setCreator('');

    const optimizedBytes = await pdfDoc.save({
      useObjectStreams: true,
      addDefaultPage: false,
    });

    fs.writeFileSync(inputPath, optimizedBytes);

    console.log(
      `📄 PDF: ${file.filename} | pages=${pageCount} | ${(file.size / 1024).toFixed(0)}KB → ${(optimizedBytes.length / 1024).toFixed(0)}KB`
    );

    return { filename: file.filename, size: optimizedBytes.length };
  } catch (err) {
    console.error('❌ processPdf error:', err.message);
    return { filename: file.filename, size: file.size };
  }
}

async function processUploadedFile(file) {
  if (!file) return null;
  const mime = (file.mimetype || '').toLowerCase();

  if (mime === 'application/pdf') {
    const res = await processPdf(file);
    return { ...file, filename: res.filename, size: res.size, isPdf: true };
  }

  const res = await processImageToWebp(file);
  return { ...file, filename: res.filename, size: res.size, isPdf: false };
}

// ═══════════════════════════════════════════════════════════

const EMAIL_CONFIG = {
  host: 'smtp.gmail.com',
  port: 587,
  secure: false,
  auth: {
    user: 'marketconnectpvt@gmail.com',
    pass: 'aqsm cdei boai irmr',
  },
};

const emailTransporter = nodemailer.createTransport(EMAIL_CONFIG);

emailTransporter.verify((error, success) => {
  if (error) {
    console.error('❌ Email SMTP error:', error.message);
  } else {
    console.log('✅ Email SMTP ready');
  }
});

const INVESTOR_ROLE_ID = 'ROLE001';

const FREE_TIER_LIMITS = {
  msgPerDay: 0, msgPerMonth: 0, connPerDay: 0, connPerMonth: 0,
};

const USER_VERIFICATION = {
  PENDING: '1', APPROVED: '2', REJECTED: '3', SUSPENDED: '4',
};
const USER_STATUS = {
  ACTIVE: '1', INACTIVE: '2', BLOCKED: '3', DELETED: '4',
};
const CONNECTION_STATUS = {
  PENDING: '1', ACCEPTED: '2', REJECTED: '3', BLOCKED: '4',
};
const MESSAGE_STATUS = {
  SENT: '1', DELIVERED: '2', READ: '3', FAILED: '4',
};
const GALLERY_STATUS = { ACTIVE: '1', INACTIVE: '2', DELETED: '3' };
const MASTER_STATUS = { ACTIVE: '1', INACTIVE: '2' };
const DOCUMENT_STATUS = {
  PENDING: '1', APPROVED: '2', REJECTED: '3', EXPIRED: '4',
};
const REFERRAL_STATUS = { PENDING: '1', COMPLETED: '2', CANCELLED: '3' };
const WALLET_STATUS = { ACTIVE: '1', FROZEN: '2', CLOSED: '3' };
const TRANSACTION_TYPE = {
  REFERRAL_REWARD: '1', WITHDRAWAL: '2', REFUND: '3', BONUS: '4',
  SUBSCRIPTION_PURCHASE: '5', TOPUP: '6',
};
const TRANSACTION_STATUS = {
  PENDING: '1', COMPLETED: '2', FAILED: '3', REJECTED: '4',
};
const SUBSCRIPTION_STATUS = {
  ACTIVE: '1', EXPIRED: '2', CANCELLED: '3', REFUNDED: '4',
};
const ANNOUNCEMENT_STATUS = {
  ACTIVE: '1', INACTIVE: '2', EXPIRED: '3',
};

// ==================== HELPERS ====================
function validateEnum(value, allowedObj, fieldName = 'Value', allowNull = false) {
  if (value === null || value === undefined || value === '') {
    if (allowNull) return { valid: true };
    return { valid: false, error: `${fieldName} is required` };
  }
  const allowed = Object.values(allowedObj);
  if (!allowed.includes(String(value))) {
    return {
      valid: false,
      error: `${fieldName} must be one of: ${allowed.join(', ')}. Got: "${value}"`,
    };
  }
  return { valid: true };
}

function getActorId(req) {
  if (req.user?.user_id) return req.user.user_id;
  if (req.user?.admin_id) return req.user.admin_id;
  if (req.body?.user_id) return req.body.user_id;
  if (req.body?.admin_id) return req.body.admin_id;
  return null;
}

function isInvestorRole(role_id) {
  return role_id === INVESTOR_ROLE_ID;
}

function canInteract(senderRoleId, receiverRoleId) {
  if (!senderRoleId || !receiverRoleId) {
    return { allowed: false, reason: 'Role information missing' };
  }
  const senderIsInvestor = isInvestorRole(senderRoleId);
  const receiverIsInvestor = isInvestorRole(receiverRoleId);

  if (senderIsInvestor) return { allowed: true };
  if (receiverIsInvestor) return { allowed: true };

  return {
    allowed: false,
    reason:
      'Only Investor (ROLE001) can interact with all roles. Other roles can only interact with Investor.',
  };
}

async function canUsersInteract(senderUserId, receiverUserId) {
  try {
    if (senderUserId === receiverUserId) {
      return { allowed: false, reason: 'Cannot interact with yourself' };
    }
    const [senderRow] = await dbQuery(
      `SELECT role_id FROM users WHERE user_id = ? LIMIT 1`,
      [senderUserId]
    );
    const [receiverRow] = await dbQuery(
      `SELECT role_id FROM users WHERE user_id = ? LIMIT 1`,
      [receiverUserId]
    );
    if (!senderRow || !receiverRow) {
      return { allowed: false, reason: 'User not found' };
    }
    return canInteract(senderRow.role_id, receiverRow.role_id);
  } catch (err) {
    console.error('❌ canUsersInteract error:', err);
    return { allowed: false, reason: 'Server error' };
  }
}

async function checkBlockBetween(user1, user2) {
  try {
    const rows = await dbQuery(
      `SELECT * FROM connections 
       WHERE ((sender_id = ? AND receiver_id = ?) 
          OR (sender_id = ? AND receiver_id = ?))
         AND status = ?
       LIMIT 1`,
      [user1, user2, user2, user1, CONNECTION_STATUS.BLOCKED]
    );
    if (rows.length === 0) return { blocked: false };
    return {
      blocked: true,
      blocked_by: rows[0].blocked_by,
      connection: rows[0],
    };
  } catch (err) {
    console.error('❌ checkBlockBetween error:', err);
    return { blocked: false };
  }
}

async function isUserVerified(userId) {
  try {
    const rows = await dbQuery(
      `SELECT is_verified FROM users WHERE user_id = ? LIMIT 1`,
      [userId]
    );
    if (rows.length === 0) return { found: false, verified: false };
    return {
      found: true,
      verified: rows[0].is_verified === USER_VERIFICATION.APPROVED,
      status: rows[0].is_verified,
    };
  } catch (err) {
    console.error('❌ isUserVerified error:', err);
    return { found: false, verified: false };
  }
}

async function requireVerified(req, res, next) {
  try {
    const uid = req.user?.user_id;
    if (!uid) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const check = await isUserVerified(uid);
    if (!check.found) {
      return res.status(401).json({ error: 'User not found' });
    }
    if (!check.verified) {
      return res.status(403).json({
        error:
          'Your account is pending verification. Please wait for admin approval to use this feature.',
        verification_required: true,
        verification_status: check.status,
      });
    }
    next();
  } catch (err) {
    console.error('❌ requireVerified middleware error:', err);
    return res.status(500).json({ error: 'Server error' });
  }
}

// ==================== LIMIT HELPERS ====================
async function getUserPlanLimits(userId) {
  try {
    const result = await dbQuery(
      `SELECT s.plan_id, s.plan_name, 
              sp.msg_limit_per_day, sp.msg_limit_per_month
       FROM subscriptions s
       LEFT JOIN subscription_plans sp ON s.plan_id = sp.plan_id
       WHERE s.user_id = ? AND s.status = ?
       ORDER BY s.id DESC LIMIT 1`,
      [userId, SUBSCRIPTION_STATUS.ACTIVE]
    );

    if (result.length === 0) {
      return {
        planId: null, planName: null, dailyLimit: 0, monthlyLimit: 0,
        isFreeTier: false, noPlan: true,
      };
    }

    const row = result[0];
    return {
      planId: row.plan_id,
      planName: row.plan_name,
      dailyLimit: parseInt(row.msg_limit_per_day) || 0,
      monthlyLimit: parseInt(row.msg_limit_per_month) || 0,
      isFreeTier: false,
      noPlan: false,
    };
  } catch (err) {
    console.error('❌ getUserPlanLimits error:', err);
    return {
      planId: null, planName: null, dailyLimit: 0, monthlyLimit: 0,
      isFreeTier: false, noPlan: true,
    };
  }
}

async function checkMessageLimit(userId) {
  try {
    const today = new Date().toISOString().split('T')[0];
    const currentMonth = today.substring(0, 7);

    const plan = await getUserPlanLimits(userId);
    const { planId, dailyLimit, monthlyLimit, planName, noPlan } = plan;

    if (noPlan || (dailyLimit === 0 && monthlyLimit === 0)) {
      return {
        allowed: false,
        reason: 'No active plan. Please purchase a plan to send messages.',
        no_plan: true,
        dailyCount: 0, dailyLimit: 0, monthlyCount: 0, monthlyLimit: 0,
        planId: null, planName: null,
      };
    }

    let usageResult = await dbQuery(
      `SELECT * FROM message_usage WHERE user_id = ? AND date = ? LIMIT 1`,
      [userId, today]
    );

    if (usageResult.length === 0) {
      const usageId = 'MUS' + Date.now();
      await dbQuery(
        `INSERT INTO message_usage 
          (message_usage_id, usage_id, user_id, date, month, 
           daily_count, monthly_count, plan_id, 
           daily_limit, monthly_limit, status, create_at, created_by)
         VALUES (?, ?, ?, ?, ?, '0', '0', ?, ?, ?, '1', NOW(), ?)`,
        [usageId, usageId, userId, today, currentMonth, planId, dailyLimit, monthlyLimit, userId]
      );

      usageResult = await dbQuery(
        `SELECT * FROM message_usage WHERE user_id = ? AND date = ? LIMIT 1`,
        [userId, today]
      );
    }

    const usage = usageResult[0];
    const dailyCount = parseInt(usage.daily_count) || 0;
    const monthlyCount = parseInt(usage.monthly_count) || 0;

    if (dailyLimit > 0 && dailyCount >= dailyLimit) {
      return {
        allowed: false,
        reason: `Daily message limit reached (${dailyCount}/${dailyLimit}). Try again tomorrow or upgrade your plan.`,
        dailyCount, dailyLimit, monthlyCount, monthlyLimit, planId, planName,
      };
    }

    if (monthlyLimit > 0 && monthlyCount >= monthlyLimit) {
      return {
        allowed: false,
        reason: `Monthly message limit reached (${monthlyCount}/${monthlyLimit}). Upgrade your plan.`,
        dailyCount, dailyLimit, monthlyCount, monthlyLimit, planId, planName,
      };
    }

    return {
      allowed: true,
      dailyCount, dailyLimit, monthlyCount, monthlyLimit, planId, planName,
    };
  } catch (err) {
    console.error('❌ checkMessageLimit error:', err);
    return {
      allowed: false,
      reason: 'Unable to verify message limit. Please try again.',
      dailyCount: 0, dailyLimit: 0, monthlyCount: 0, monthlyLimit: 0,
    };
  }
}

async function incrementMessageCount(userId) {
  try {
    const today = new Date().toISOString().split('T')[0];
    const currentMonth = today.substring(0, 7);

    const check = await dbQuery(
      `SELECT id FROM message_usage WHERE user_id = ? AND date = ? LIMIT 1`,
      [userId, today]
    );

    if (check.length === 0) {
      const plan = await getUserPlanLimits(userId);
      const usageId = 'MUS' + Date.now();

      await dbQuery(
        `INSERT INTO message_usage 
          (message_usage_id, usage_id, user_id, date, month, 
           daily_count, monthly_count, plan_id, 
           daily_limit, monthly_limit, status, create_at, created_by)
         VALUES (?, ?, ?, ?, ?, '1', '1', ?, ?, ?, '1', NOW(), ?)`,
        [usageId, usageId, userId, today, currentMonth, plan.planId, plan.dailyLimit, plan.monthlyLimit, userId]
      );
    } else {
      await dbQuery(
        `UPDATE message_usage 
         SET daily_count = CAST(daily_count AS UNSIGNED) + 1,
             monthly_count = CAST(monthly_count AS UNSIGNED) + 1,
             updated_at = NOW(), updated_by = ?
         WHERE user_id = ? AND date = ?`,
        [userId, userId, today]
      );
    }
  } catch (err) {
    console.error('❌ incrementMessageCount error:', err);
  }
}

async function getUserConnectionLimits(userId) {
  try {
    const result = await dbQuery(
      `SELECT s.plan_id, s.plan_name, 
              sp.conn_limit_per_day, sp.conn_limit_per_month
       FROM subscriptions s
       LEFT JOIN subscription_plans sp ON s.plan_id = sp.plan_id
       WHERE s.user_id = ? AND s.status = ?
       ORDER BY s.id DESC LIMIT 1`,
      [userId, SUBSCRIPTION_STATUS.ACTIVE]
    );

    if (result.length === 0) {
      return {
        planId: null, planName: null, dailyLimit: 0, monthlyLimit: 0,
        isFreeTier: false, noPlan: true,
      };
    }

    const row = result[0];
    return {
      planId: row.plan_id,
      planName: row.plan_name,
      dailyLimit: parseInt(row.conn_limit_per_day) || 0,
      monthlyLimit: parseInt(row.conn_limit_per_month) || 0,
      isFreeTier: false,
      noPlan: false,
    };
  } catch (err) {
    console.error('❌ getUserConnectionLimits error:', err);
    return {
      planId: null, planName: null, dailyLimit: 0, monthlyLimit: 0,
      isFreeTier: false, noPlan: true,
    };
  }
}

async function checkConnectionLimit(userId) {
  try {
    const today = new Date().toISOString().split('T')[0];
    const currentMonth = today.substring(0, 7);

    const plan = await getUserConnectionLimits(userId);
    const { planId, dailyLimit, monthlyLimit, planName, noPlan } = plan;

    if (noPlan || (dailyLimit === 0 && monthlyLimit === 0)) {
      return {
        allowed: false,
        reason: 'No active plan. Please purchase a plan to send connection requests.',
        no_plan: true,
        dailyCount: 0, dailyLimit: 0, monthlyCount: 0, monthlyLimit: 0,
        planId: null, planName: null,
      };
    }

    let usageResult = await dbQuery(
      `SELECT * FROM connection_usage WHERE user_id = ? AND date = ? LIMIT 1`,
      [userId, today]
    );

    if (usageResult.length === 0) {
      const usageId = 'CUS' + Date.now();
      await dbQuery(
        `INSERT INTO connection_usage 
          (connection_usage_id, usage_id, user_id, date, month, 
           daily_count, monthly_count, plan_id, 
           daily_limit, monthly_limit, status, create_at, created_by)
         VALUES (?, ?, ?, ?, ?, '0', '0', ?, ?, ?, '1', NOW(), ?)`,
        [usageId, usageId, userId, today, currentMonth, planId, dailyLimit, monthlyLimit, userId]
      );

      usageResult = await dbQuery(
        `SELECT * FROM connection_usage WHERE user_id = ? AND date = ? LIMIT 1`,
        [userId, today]
      );
    }

    const usage = usageResult[0];
    const dailyCount = parseInt(usage.daily_count) || 0;
    const monthlyCount = parseInt(usage.monthly_count) || 0;

    if (dailyLimit > 0 && dailyCount >= dailyLimit) {
      return {
        allowed: false,
        reason: `Daily connection limit reached (${dailyCount}/${dailyLimit}). Try again tomorrow.`,
        dailyCount, dailyLimit, monthlyCount, monthlyLimit, planId, planName,
      };
    }

    if (monthlyLimit > 0 && monthlyCount >= monthlyLimit) {
      return {
        allowed: false,
        reason: `Monthly connection limit reached (${monthlyCount}/${monthlyLimit}). Upgrade your plan.`,
        dailyCount, dailyLimit, monthlyCount, monthlyLimit, planId, planName,
      };
    }

    return {
      allowed: true,
      dailyCount, dailyLimit, monthlyCount, monthlyLimit, planId, planName,
    };
  } catch (err) {
    console.error('❌ checkConnectionLimit error:', err);
    return {
      allowed: false,
      reason: 'Unable to verify connection limit. Please try again.',
      dailyCount: 0, dailyLimit: 0, monthlyCount: 0, monthlyLimit: 0,
    };
  }
}

async function incrementConnectionCount(userId) {
  try {
    const today = new Date().toISOString().split('T')[0];
    const currentMonth = today.substring(0, 7);

    const check = await dbQuery(
      `SELECT id FROM connection_usage WHERE user_id = ? AND date = ? LIMIT 1`,
      [userId, today]
    );

    if (check.length === 0) {
      const plan = await getUserConnectionLimits(userId);
      const usageId = 'CUS' + Date.now();

      await dbQuery(
        `INSERT INTO connection_usage 
          (connection_usage_id, usage_id, user_id, date, month, 
           daily_count, monthly_count, plan_id, 
           daily_limit, monthly_limit, status, create_at, created_by)
         VALUES (?, ?, ?, ?, ?, '1', '1', ?, ?, ?, '1', NOW(), ?)`,
        [usageId, usageId, userId, today, currentMonth, plan.planId, plan.dailyLimit, plan.monthlyLimit, userId]
      );
    } else {
      await dbQuery(
        `UPDATE connection_usage 
         SET daily_count = CAST(daily_count AS UNSIGNED) + 1,
             monthly_count = CAST(monthly_count AS UNSIGNED) + 1,
             updated_at = NOW(), updated_by = ?
         WHERE user_id = ? AND date = ?`,
        [userId, userId, today]
      );
    }
  } catch (err) {
    console.error('❌ incrementConnectionCount error:', err);
  }
}

async function decrementConnectionCount(userId) {
  try {
    const today = new Date().toISOString().split('T')[0];

    const check = await dbQuery(
      `SELECT id, daily_count, monthly_count FROM connection_usage 
       WHERE user_id = ? AND date = ? LIMIT 1`,
      [userId, today]
    );

    if (check.length === 0) {
      console.log(`⚠️ No usage row found for ${userId} on ${today}`);
      return;
    }

    const daily = parseInt(check[0].daily_count) || 0;
    const monthly = parseInt(check[0].monthly_count) || 0;

    const newDaily = Math.max(0, daily - 1);
    const newMonthly = Math.max(0, monthly - 1);

    await dbQuery(
      `UPDATE connection_usage 
       SET daily_count = ?, monthly_count = ?, 
           updated_at = NOW(), updated_by = ?
       WHERE user_id = ? AND date = ?`,
      [newDaily, newMonthly, userId, userId, today]
    );

    console.log(`✅ Decremented usage for ${userId}: ${daily} → ${newDaily}`);
  } catch (err) {
    console.error('❌ decrementConnectionCount error:', err);
  }
}

async function getOrCreateWallet(userId) {
  try {
    let walletResult = await dbQuery(
      `SELECT * FROM wallet WHERE user_id = ? LIMIT 1`,
      [userId]
    );

    if (walletResult.length === 0) {
      const walletId = 'WAL' + Date.now();
      await dbQuery(
        `INSERT INTO wallet 
          (wallet_id, user_id, total_earned, total_withdrawn, status, created_at, created_by)
         VALUES (?, ?, '0', '0', ?, NOW(), ?)`,
        [walletId, userId, WALLET_STATUS.ACTIVE, userId]
      );
      walletResult = await dbQuery(
        `SELECT * FROM wallet WHERE user_id = ? LIMIT 1`,
        [userId]
      );
    }

    const wallet = walletResult[0];
    const totalEarned = parseFloat(wallet.total_earned) || 0;
    const totalWithdrawn = parseFloat(wallet.total_withdrawn) || 0;
    const balance = totalEarned - totalWithdrawn;

    return {
      ...wallet,
      total_earned: totalEarned,
      total_withdrawn: totalWithdrawn,
      balance: Math.max(0, balance),
    };
  } catch (err) {
    console.error('❌ getOrCreateWallet error:', err);
    throw err;
  }
}

function createSession(userData) {
  const token = jwt.sign(
    { userId: userData.user_id, user: userData },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
  return token;
}

function validateSession(token) {
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    return {
      userId: decoded.userId,
      user: decoded.user,
      expiresAt: decoded.exp * 1000,
    };
  } catch (err) {
    return null;
  }
}

function authMiddleware(req, res, next) {
  const token = req.headers['authorization'];
  if (!token) return res.status(401).json({ error: 'No session token' });
  const session = validateSession(token);
  if (!session)
    return res.status(401).json({ error: 'Invalid/expired session' });
  req.user = session.user;
  req.sessionId = token;
  next();
}

const ROLE_ID_BASE = 1000001;

async function generateUserId(roleName) {
  const cleanRole = (roleName || 'USR').replace(/[^A-Za-z]/g, '').toUpperCase();
  const prefix = cleanRole.substring(0, 3).padEnd(3, 'X');

  const rows = await dbQuery(
    `SELECT user_id FROM users 
     WHERE user_id LIKE ? 
     ORDER BY CAST(SUBSTRING(user_id, 4) AS UNSIGNED) DESC 
     LIMIT 1`,
    [`${prefix}%`]
  );

  let nextNumber = ROLE_ID_BASE;

  if (rows.length > 0 && rows[0].user_id) {
    const suffix = rows[0].user_id.substring(3);
    const lastNumber = parseInt(suffix, 10);
    if (!isNaN(lastNumber) && lastNumber >= ROLE_ID_BASE) {
      nextNumber = lastNumber + 1;
    }
  }

  return `${prefix}${nextNumber}`;
}

function generateReferralCode(name) {
  const cleanName = (name || 'USER').replace(/[^A-Za-z]/g, '').toUpperCase();
  const prefix = cleanName.substring(0, 4) || 'USER';
  const random = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}${random}`;
}

async function sendWelcomeEmail({ toEmail, userName, userId, referralCode }) {
  try {
    if (!toEmail) {
      console.log('⚠️ No email — skipping welcome email');
      return { success: false, reason: 'no_email' };
    }

    const welcomeRows = await dbQuery(
      `SELECT massage FROM welcome WHERE status = '1' ORDER BY id ASC LIMIT 1`
    );

    const welcomeMessage =
      welcomeRows.length > 0 && welcomeRows[0].massage
        ? welcomeRows[0].massage
        : 'Welcome to Market Connect! Your account has been created successfully.';

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #F8FAFC; padding: 20px;">
        <div style="background: linear-gradient(135deg, #0A2540, #1E3A8A, #2563EB); padding: 24px; border-radius: 12px 12px 0 0; text-align: center;">
          <h1 style="color: #FFFFFF; margin: 0; font-size: 24px;">Market Connect</h1>
          <p style="color: rgba(255,255,255,0.8); margin: 6px 0 0; font-size: 13px;">Verified Financial Network</p>
        </div>

        <div style="background: #FFFFFF; padding: 28px 24px; border-radius: 0 0 12px 12px; border: 1px solid #E2E8F0; border-top: none;">
          <h2 style="color: #0F172A; margin: 0 0 12px; font-size: 20px;">Welcome, ${userName || 'User'}! 🎉</h2>

          <p style="color: #64748B; font-size: 14px; line-height: 1.6; margin: 0 0 20px;">
            ${welcomeMessage}
          </p>

          <div style="background: #EFF6FF; border-left: 4px solid #2563EB; padding: 16px; border-radius: 8px; margin: 0 0 20px;">
            <p style="margin: 0 0 10px; font-size: 13px; color: #0F172A; font-weight: 700;">
              Your Account Details:
            </p>
            <p style="margin: 0 0 6px; font-size: 13px; color: #0F172A;">
              <strong>User ID:</strong> 
              <span style="color: #2563EB; font-family: monospace; font-weight: 700;">${userId}</span>
            </p>
            <p style="margin: 0; font-size: 13px; color: #0F172A;">
              <strong>Referral Code:</strong> 
              <span style="color: #10B981; font-family: monospace; font-weight: 700;">${referralCode}</span>
            </p>
          </div>

          <div style="background: #FEF3C7; border-left: 4px solid #F59E0B; padding: 14px; border-radius: 8px; margin: 0 0 20px;">
            <p style="margin: 0; font-size: 12px; color: #92400E;">
              ⏳ <strong>Pending Verification:</strong> Your account is under review. 
              You will be able to use all features once our admin team verifies your documents (typically within 24–48 hours).
            </p>
          </div>

          <p style="color: #64748B; font-size: 13px; line-height: 1.6; margin: 20px 0 0;">
            Need help? Reply to this email or contact us through the app.
          </p>

          <p style="color: #0F172A; font-size: 13px; margin: 20px 0 0;">
            Best regards,<br/>
            <strong>The Market Connect Team</strong>
          </p>
        </div>

        <div style="text-align: center; padding: 16px 0 0;">
          <p style="font-size: 11px; color: #94A3B8; margin: 0;">
            © ${new Date().getFullYear()} Market Connect • Secure • Trusted • Verified
          </p>
        </div>
      </div>
    `;

    const info = await emailTransporter.sendMail({
      from: `"Market Connect" <${EMAIL_CONFIG.auth.user}>`,
      to: toEmail,
      subject: '🎉 Welcome to Market Connect — Account Created',
      html,
      text: `Welcome ${userName || 'User'}!\n\n${welcomeMessage}\n\nUser ID: ${userId}\nReferral Code: ${referralCode}\n\nYour account is pending verification (24-48 hours).\n\n— Market Connect`,
    });

    console.log('✅ Welcome email sent to:', toEmail, '| ID:', info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (err) {
    console.error('❌ Welcome email error:', err.message);
    return { success: false, error: err.message };
  }
}

// ═══════════════════════════════════════════════════════════
// 🔐 PASSWORD RESET OTP HELPERS
// ═══════════════════════════════════════════════════════════

function generateOTP() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

async function sendOTPEmail({ toEmail, userName, otp, expiryMinutes = 10 }) {
  try {
    if (!toEmail) return { success: false, reason: 'no_email' };

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #F8FAFC; padding: 20px;">
        <div style="background: linear-gradient(135deg, #0A2540, #1E3A8A, #2563EB); padding: 24px; border-radius: 12px 12px 0 0; text-align: center;">
          <h1 style="color: #FFFFFF; margin: 0; font-size: 22px;">Market Connect</h1>
          <p style="color: rgba(255,255,255,0.8); margin: 6px 0 0; font-size: 12px;">Password Reset OTP</p>
        </div>

        <div style="background: #FFFFFF; padding: 28px 24px; border-radius: 0 0 12px 12px; border: 1px solid #E2E8F0; border-top: none;">
          <h2 style="color: #0F172A; margin: 0 0 12px; font-size: 18px;">Hello ${userName || 'User'},</h2>

          <p style="color: #64748B; font-size: 14px; line-height: 1.6; margin: 0 0 20px;">
            We received a request to reset your password. Use the OTP below to continue:
          </p>

          <div style="background: #EFF6FF; border: 2px dashed #2563EB; padding: 20px; border-radius: 12px; text-align: center; margin: 0 0 20px;">
            <p style="margin: 0 0 8px; font-size: 12px; color: #64748B; font-weight: 600; letter-spacing: 1px;">YOUR OTP CODE</p>
            <p style="margin: 0; font-size: 36px; font-weight: 900; color: #1E3A8A; letter-spacing: 8px; font-family: monospace;">${otp}</p>
            <p style="margin: 8px 0 0; font-size: 11px; color: #EF4444;">Valid for ${expiryMinutes} minutes</p>
          </div>

          <div style="background: #FEF3C7; border-left: 4px solid #F59E0B; padding: 14px; border-radius: 8px; margin: 0 0 20px;">
            <p style="margin: 0; font-size: 12px; color: #92400E;">
              ⚠️ <strong>Security Notice:</strong> If you did not request a password reset, please ignore this email. Your account is safe.
            </p>
          </div>

          <p style="color: #0F172A; font-size: 13px; margin: 20px 0 0;">
            Best regards,<br/>
            <strong>The Market Connect Team</strong>
          </p>
        </div>

        <div style="text-align: center; padding: 16px 0 0;">
          <p style="font-size: 11px; color: #94A3B8; margin: 0;">
            © ${new Date().getFullYear()} Market Connect • Secure • Trusted • Verified
          </p>
        </div>
      </div>
    `;

    const info = await emailTransporter.sendMail({
      from: `"Market Connect" <${EMAIL_CONFIG.auth.user}>`,
      to: toEmail,
      subject: '🔐 Your Password Reset OTP — Market Connect',
      html,
      text: `Hello ${userName || 'User'}!\n\nYour OTP for password reset is: ${otp}\n\nValid for ${expiryMinutes} minutes.\n\n— Market Connect`,
    });

    console.log('✅ OTP email sent to:', toEmail, '| ID:', info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (err) {
    console.error('❌ OTP email error:', err.message);
    return { success: false, error: err.message };
  }
}

async function generateGalleryId() {
  const result = await dbQuery(
    `SELECT user_gallery_id FROM user_gallery 
     WHERE user_gallery_id LIKE 'GLY%' 
     ORDER BY id DESC LIMIT 1`
  );
  let nextNumber = 1;
  if (result.length > 0 && result[0].user_gallery_id) {
    const lastNumber = parseInt(
      result[0].user_gallery_id.replace('GLY', ''),
      10
    );
    if (!isNaN(lastNumber)) nextNumber = lastNumber + 1;
  }
  return 'GLY' + String(nextNumber).padStart(7, '0');
}

function toFullUrl(req, photo) {
  if (!photo) return null;
  if (photo.startsWith('http://') || photo.startsWith('https://')) return photo;
  return `${req.protocol}://${req.get('host')}/app/uploads/${photo}`;
}

function extractFilename(photo) {
  if (!photo) return null;
  if (photo.startsWith('http://') || photo.startsWith('https://')) return photo;
  if (photo.includes('/')) return photo.split('/').pop();
  return photo;
}

async function fetchStaticPageById(id, fallbackTitle = 'Page') {
  const rows = await dbQuery(
    `SELECT id, page_menu, media, content, status, created_at, updated_at
     FROM app_static_page WHERE id = ? LIMIT 1`,
    [id]
  );
  if (rows.length === 0) return null;
  const row = rows[0];
  return {
    id: row.id,
    page_menu:
      row.page_menu && String(row.page_menu).trim()
        ? row.page_menu
        : fallbackTitle,
    media: row.media,
    content: row.content,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

// ==================== SOCKET.IO ====================
const onlineUsers = new Map();

io.on('connection', (socket) => {
  console.log(' Socket connected:', socket.id);
  let currentUserId = null;

  const getBlockedUserIds = async (userId) => {
    try {
      const rows = await dbQuery(
        `SELECT sender_id, receiver_id FROM connections 
         WHERE (sender_id = ? OR receiver_id = ?) 
           AND status = ?`,
        [userId, userId, CONNECTION_STATUS.BLOCKED]
      );
      const hidden = new Set();
      rows.forEach((r) => {
        const other = r.sender_id === userId ? r.receiver_id : r.sender_id;
        hidden.add(other);
      });
      return hidden;
    } catch (e) {
      return new Set();
    }
  };

  socket.on('user_online', async (userId) => {
    if (onlineUsers.has(userId)) {
      const oldSocketId = onlineUsers.get(userId);
      if (oldSocketId !== socket.id) {
        const oldSocket = io.sockets.sockets.get(oldSocketId);
        if (oldSocket) oldSocket.disconnect(true);
      }
    }

    currentUserId = userId;
    socket.userId = userId;
    onlineUsers.set(userId, socket.id);

    console.log(' User online:', userId, '| Total:', onlineUsers.size);

    const hiddenUsers = await getBlockedUserIds(userId);

    const currentOnlineIds = Array.from(onlineUsers.keys()).filter(
      (id) => id !== userId && !hiddenUsers.has(id)
    );
    socket.emit('online_users_list', { onlineUsers: currentOnlineIds });

    io.sockets.sockets.forEach((s) => {
      if (s.userId && s.userId !== userId && !hiddenUsers.has(s.userId)) {
        s.emit('user_status', { user_id: userId, is_online: true });
      }
    });

    try {
      const limitCheck = await checkMessageLimit(userId);
      socket.emit('message_usage_update', {
        daily_count: limitCheck.dailyCount,
        daily_limit: limitCheck.dailyLimit,
        monthly_count: limitCheck.monthlyCount,
        monthly_limit: limitCheck.monthlyLimit,
        no_plan: limitCheck.no_plan || false,
      });
    } catch (e) {}

    try {
      const connLimit = await checkConnectionLimit(userId);
      socket.emit('connection_usage_update', {
        daily_count: connLimit.dailyCount,
        daily_limit: connLimit.dailyLimit,
        monthly_count: connLimit.monthlyCount,
        monthly_limit: connLimit.monthlyLimit,
        no_plan: connLimit.no_plan || false,
      });
    } catch (e) {}
  });

  socket.on('send_message', async (data) => {
    try {
      const { sender_id, receiver_id, message, message_type = 'text' } = data;

      const verify = await isUserVerified(sender_id);
      if (!verify.found || !verify.verified) {
        socket.emit('message_error', {
          error: 'Your account is pending verification. Please wait for admin approval.',
          verification_required: true,
          verification_status: verify.status,
        });
        return;
      }

      const limitCheck = await checkMessageLimit(sender_id);
      if (!limitCheck.allowed) {
        socket.emit('message_error', {
          error: limitCheck.reason,
          limit_reached: true,
          no_plan: limitCheck.no_plan || false,
          daily_count: limitCheck.dailyCount,
          daily_limit: limitCheck.dailyLimit,
          monthly_count: limitCheck.monthlyCount,
          monthly_limit: limitCheck.monthlyLimit,
        });
        return;
      }

      const blockCheck = await checkBlockBetween(sender_id, receiver_id);
      if (blockCheck.blocked) {
        socket.emit('message_error', {
          error: 'Cannot send message. User is blocked.',
        });
        return;
      }

      const messageId = 'MSG' + Date.now();
      await dbQuery(
        `INSERT INTO chat_messages 
          (message_id, sender_id, receiver_id, message, message_type, 
           is_read, status, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, '0', ?, NOW(), ?)`,
        [messageId, sender_id, receiver_id, message, message_type, MESSAGE_STATUS.SENT, sender_id]
      );

      await incrementMessageCount(sender_id);

      const messageData = {
        message_id: messageId,
        sender_id,
        receiver_id,
        message,
        message_type,
        is_read: '0',
        status: MESSAGE_STATUS.SENT,
        created_at: new Date().toISOString(),
      };

      const rSocket = onlineUsers.get(receiver_id);
      if (rSocket) io.to(rSocket).emit('new_message', messageData);

      socket.emit('message_usage_update', {
        daily_count: limitCheck.dailyCount + 1,
        daily_limit: limitCheck.dailyLimit,
        monthly_count: limitCheck.monthlyCount + 1,
        monthly_limit: limitCheck.monthlyLimit,
        no_plan: false,
      });
    } catch (error) {
      socket.emit('message_error', { error: error.message });
    }
  });

  socket.on('typing', async (data) => {
    const { sender_id, receiver_id, is_typing } = data;
    const blockCheck = await checkBlockBetween(sender_id, receiver_id);
    if (blockCheck.blocked) return;

    const rSocket = onlineUsers.get(receiver_id);
    if (rSocket) {
      io.to(rSocket).emit('user_typing', { user_id: sender_id, is_typing });
    }
  });

  socket.on('mark_read', async (data) => {
    try {
      const { sender_id, receiver_id } = data;
      await dbQuery(
        `UPDATE chat_messages 
         SET is_read = '2', status = ?, updated_at = NOW(), updated_by = ?
         WHERE receiver_id = ? AND sender_id = ? AND is_read != '2'`,
        [MESSAGE_STATUS.READ, receiver_id, receiver_id, sender_id]
      );

      const sSocket = onlineUsers.get(sender_id);
      if (sSocket)
        io.to(sSocket).emit('messages_read', { by_user: receiver_id });
    } catch (error) {
      console.error(' Mark read error:', error);
    }
  });

  socket.on('disconnect', async (reason) => {
    console.log(' Socket disconnected:', socket.id);

    if (currentUserId && onlineUsers.get(currentUserId) === socket.id) {
      onlineUsers.delete(currentUserId);
      console.log(' User offline:', currentUserId);

      const hiddenUsers = await getBlockedUserIds(currentUserId);
      io.sockets.sockets.forEach((s) => {
        if (s.userId && s.userId !== currentUserId && !hiddenUsers.has(s.userId)) {
          s.emit('user_status', { user_id: currentUserId, is_online: false });
        }
      });
    }
  });
});

// ==================== ROUTES ====================

app.get('/keshava/roles', async (req, res) => {
  try {
    const roles = await dbQuery(
      `SELECT role_id, role_name, img, color_primary, color_secondary 
       FROM role_master WHERE status = ? ORDER BY id ASC`,
      [MASTER_STATUS.ACTIVE]
    );
    const formattedRoles = roles.map((r) => ({
      role_id: r.role_id,
      role_name: r.role_name,
      img: r.img || null,
      color_primary: r.color_primary || '#2563EB',
      color_secondary: r.color_secondary || '#60A5FA',
      is_investor: r.role_id === INVESTOR_ROLE_ID,
    }));
    return res.json({ success: true, roles: formattedRoles });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/keshava/document-types', async (req, res) => {
  try {
    const types = await dbQuery(
      `SELECT document_type_id, document_type_name 
       FROM document_type_master WHERE status = ?`,
      [MASTER_STATUS.ACTIVE]
    );
    return res.json({ success: true, documentTypes: types });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/keshava/company-types', async (req, res) => {
  try {
    const types = await dbQuery(
      `SELECT company_type_id, company_type_name 
       FROM company_type_master WHERE status = ?`,
      [MASTER_STATUS.ACTIVE]
    );
    return res.json({ success: true, companyTypes: types });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/keshava/registration-types', async (req, res) => {
  try {
    const types = await dbQuery(
      `SELECT registration_type_id, registration_name 
       FROM registration_type_master WHERE status = ? ORDER BY id ASC`,
      [MASTER_STATUS.ACTIVE]
    );
    return res.json({ success: true, registrationTypes: types });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

// ═══════════════════════════════════════════════════════════
// ✅ INVESTOR MASTERS (NEW)
// ═══════════════════════════════════════════════════════════

app.get('/keshava/investor-types', async (req, res) => {
  try {
    const rows = await dbQuery(
      `SELECT investor_type_id, investor_type_name, color_secondary 
       FROM investor_type_master 
       WHERE status = ? OR status IS NULL
       ORDER BY id ASC`,
      [MASTER_STATUS.ACTIVE]
    );
    return res.json({
      success: true,
      count: rows.length,
      investorTypes: rows,
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/keshava/investment-experiences', async (req, res) => {
  try {
    const rows = await dbQuery(
      `SELECT investment_experience_id, investment_experience_name 
       FROM investment_experience_master 
       ORDER BY id ASC`
    );
    return res.json({
      success: true,
      count: rows.length,
      investmentExperiences: rows,
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/keshava/preferred-investment-amounts', async (req, res) => {
  try {
    const rows = await dbQuery(
      `SELECT preferred_investment_amount_id, preferred_investment_amount_name, color_secondary 
       FROM preferred_investment_amount_master 
       WHERE status = ? OR status IS NULL
       ORDER BY id ASC`,
      [MASTER_STATUS.ACTIVE]
    );
    return res.json({
      success: true,
      count: rows.length,
      preferredInvestmentAmounts: rows,
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/keshava/investor-interests', async (req, res) => {
  try {
    const rows = await dbQuery(
      `SELECT investor_interest_id, investor_interest_name 
       FROM investor_interest_master 
       WHERE status = ? OR status IS NULL
       ORDER BY id ASC`,
      [MASTER_STATUS.ACTIVE]
    );
    return res.json({
      success: true,
      count: rows.length,
      investorInterests: rows,
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

// ═══════════════════════════════════════════════════════════

app.get('/keshava/states', async (req, res) => {
  try {
    const states = await dbQuery(
      `SELECT id, state_id, state_name, country_code 
       FROM master_state ORDER BY state_name ASC`
    );
    return res.json({ success: true, states });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/keshava/districts/:state_id', async (req, res) => {
  try {
    const { state_id } = req.params;
    const districts = await dbQuery(
      `SELECT id, district_id, district_name, state_id, country_code 
       FROM master_district 
       WHERE CONVERT(state_id USING utf8mb4) COLLATE utf8mb4_general_ci = CONVERT(? USING utf8mb4) COLLATE utf8mb4_general_ci
       ORDER BY district_name ASC`,
      [state_id]
    );
    return res.json({ success: true, districts });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/keshava/register', async (req, res) => {
  const {
    role_id, name, email, mobile, password,
    profile_photo, gallery_photos, city_name, state_id, district_id,
    registration_type_id, registration_license_number,
    referral_code_used, terms_accepted, privacy_accepted,
  } = req.body || {};

  if (!role_id || !name || !email || !mobile || !password) {
    return res.status(400).json({ error: 'All required fields must be filled' });
  }

  const termsOK = terms_accepted === '1' || terms_accepted === 1 || terms_accepted === true || String(terms_accepted) === '1';
  const privacyOK = privacy_accepted === '1' || privacy_accepted === 1 || privacy_accepted === true || String(privacy_accepted) === '1';

  if (!termsOK) return res.status(400).json({ error: 'You must accept the Terms and Conditions to register' });
  if (!privacyOK) return res.status(400).json({ error: 'You must accept the Privacy Policy to register' });

  try {
    const existing = await dbQuery(`SELECT user_id FROM users WHERE email = ? OR mobile = ? LIMIT 1`, [email, mobile]);
    if (existing.length > 0) return res.status(400).json({ error: 'Email or Mobile already registered' });

    const roleResult = await dbQuery(`SELECT role_name FROM role_master WHERE role_id = ? LIMIT 1`, [role_id]);
    if (roleResult.length === 0) return res.status(400).json({ error: 'Invalid role selected' });

    const roleName = roleResult[0].role_name;
    const userId = await generateUserId(roleName);
    const newReferralCode = generateReferralCode(name);

    let referrerId = null;
    if (referral_code_used && referral_code_used.trim()) {
      const referrerResult = await dbQuery(`SELECT user_id FROM users WHERE referral_code = ? LIMIT 1`, [referral_code_used.trim().toUpperCase()]);
      if (referrerResult.length > 0) referrerId = referrerResult[0].user_id;
    }

    const cleanProfilePhoto = extractFilename(profile_photo);

    await dbQuery(
      `INSERT INTO users 
        (user_id, role_id, name, email, mobile, password, profile_photo,
         city_name, state_id, district_id, registration_type_id, registration_license_number,
         is_verified, referral_code, terms_accepted, privacy_accepted, referred_by, status, create_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?)`,
      [
        userId, role_id, name, email, mobile, password, cleanProfilePhoto || null,
        city_name || null, state_id || null, district_id || null,
        registration_type_id || null, registration_license_number || null,
        USER_VERIFICATION.PENDING, newReferralCode, termsOK ? '1' : '0', privacyOK ? '1' : '0',
        referrerId, USER_STATUS.ACTIVE, userId,
      ]
    );

    if (Array.isArray(gallery_photos) && gallery_photos.length > 0) {
      for (const photo of gallery_photos) {
        if (!photo) continue;
        const cleanPhoto = extractFilename(photo);
        const galleryId = await generateGalleryId();
        await dbQuery(
          `INSERT INTO user_gallery (user_gallery_id, user_id, gallery_photo, status, create_at, created_by) VALUES (?, ?, ?, ?, NOW(), ?)`,
          [galleryId, userId, cleanPhoto, GALLERY_STATUS.ACTIVE, userId]
        );
      }
    }

    sendWelcomeEmail({
      toEmail: email, userName: name, userId: userId, referralCode: newReferralCode,
    }).catch((e) => console.error('❌ sendWelcomeEmail (async):', e.message));

    const newUserData = {
      user_id: userId,
      role_id: role_id,
      name: name,
      email: email,
      mobile: mobile,
      is_verified: USER_VERIFICATION.PENDING,
      is_verified_bool: false,
      referral_code: newReferralCode,
      is_investor: role_id === INVESTOR_ROLE_ID,
    };
    const sessionId = createSession(newUserData);

    return res.json({
      success: true,
      message: 'Registration successful! Please wait for verification.',
      user_id: userId,
      referral_code: newReferralCode,
      sessionId: sessionId,
      user: newUserData,
    });
  } catch (error) {
    console.error('❌ Register error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/keshava/login', async (req, res) => {
  const { user_id, password } = req.body;
  if (!user_id || !password) {
    return res.status(400).json({
      error: 'User ID / Email / Mobile and password required',
    });
  }

  try {
    const query = `
      SELECT u.id, u.user_id, u.role_id, u.name, u.email, u.mobile,
        u.password, u.profile_photo, u.city_name, u.state_id, u.district_id,
        u.registration_type_id, u.registration_license_number,
        u.is_verified, u.status, u.referral_code,
        r.role_name,
        ms.state_name,
        md.district_name,
        rtm.registration_name,
        ip.investor_type_id, ip.investment_experience_id, 
        ip.preferred_investment_amount_id, ip.investor_interest_id
      FROM users u
      LEFT JOIN role_master r 
        ON u.role_id COLLATE utf8mb4_general_ci = r.role_id COLLATE utf8mb4_general_ci
      LEFT JOIN master_state ms 
        ON u.state_id COLLATE utf8mb4_general_ci = ms.state_id COLLATE utf8mb4_general_ci
      LEFT JOIN master_district md 
        ON u.district_id COLLATE utf8mb4_general_ci = md.district_id COLLATE utf8mb4_general_ci
      LEFT JOIN registration_type_master rtm 
        ON u.registration_type_id COLLATE utf8mb4_general_ci = rtm.registration_type_id COLLATE utf8mb4_general_ci
      LEFT JOIN investor_profiles ip 
        ON u.user_id COLLATE utf8mb4_general_ci = ip.user_id COLLATE utf8mb4_general_ci
      WHERE (u.user_id = ? OR u.email = ? OR u.mobile = ?) 
        AND u.status = ?
      LIMIT 1
    `;
    const results = await dbQuery(query, [
      user_id, user_id, user_id, USER_STATUS.ACTIVE,
    ]);

    if (results.length === 0) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const user = results[0];
    if (user.password !== password) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const isVerified = user.is_verified === USER_VERIFICATION.APPROVED;
    const primaryImageUrl = toFullUrl(req, user.profile_photo);

    const userData = {
      id: user.id,
      user_id: user.user_id,
      role_id: user.role_id,
      role_name: user.role_name,
      name: user.name,
      email: user.email,
      mobile: user.mobile,
      image: primaryImageUrl,
      city_name: user.city_name,
      state_id: user.state_id,
      state_name: user.state_name,
      district_id: user.district_id,
      district_name: user.district_name,
      registration_type_id: user.registration_type_id,
      registration_name: user.registration_name,
      registration_license_number: user.registration_license_number,

      // ✅ Investor fields
      investor_type_id: user.investor_type_id || null,
      investment_experience_id: user.investment_experience_id || null,
      preferred_investment_amount_id: user.preferred_investment_amount_id || null,
      investor_interest_id: user.investor_interest_id || null,

      is_verified: user.is_verified,
      is_verified_bool: isVerified,
      referral_code: user.referral_code,
      is_investor: user.role_id === INVESTOR_ROLE_ID,
    };

    const sessionId = createSession(userData);

    return res.json({
      success: true,
      sessionId,
      user: userData,
      userType: user.role_name,
      requires_verification: !isVerified,
      verification_status: user.is_verified,
      message: isVerified
        ? 'Login successful'
        : 'Account pending verification. You can log in but actions are restricted until admin approves.',
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

// ═══════════════════════════════════════════════════════════
// 🔐 FORGOT PASSWORD — STEP 1: SEND OTP
// ═══════════════════════════════════════════════════════════
app.post('/keshava/forgot-password/send-otp', async (req, res) => {
  const { identifier } = req.body;

  if (!identifier || !identifier.trim()) {
    return res.status(400).json({
      success: false,
      error: 'User ID / Email / Mobile is required',
    });
  }

  try {
    const rows = await dbQuery(
      `SELECT user_id, name, email, mobile FROM users 
       WHERE (user_id = ? OR email = ? OR mobile = ?) 
         AND status = ?
       LIMIT 1`,
      [identifier.trim(), identifier.trim(), identifier.trim(), USER_STATUS.ACTIVE]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'No account found with this identifier',
      });
    }

    const user = rows[0];

    if (!user.email) {
      return res.status(400).json({
        success: false,
        error: 'No email linked to this account. Contact admin.',
      });
    }

    const recent = await dbQuery(
      `SELECT id, created_at FROM password_reset_otp 
       WHERE user_id = ? AND created_at > DATE_SUB(NOW(), INTERVAL 60 SECOND)
       ORDER BY id DESC LIMIT 1`,
      [user.user_id]
    );

    if (recent.length > 0) {
      const secondsLeft = Math.ceil(
        60 - (new Date() - new Date(recent[0].created_at)) / 1000
      );
      return res.status(429).json({
        success: false,
        error: `Please wait ${secondsLeft}s before requesting a new OTP`,
        retry_after: secondsLeft,
      });
    }

    await dbQuery(
      `UPDATE password_reset_otp SET is_used = 1 
       WHERE user_id = ? AND is_used = 0`,
      [user.user_id]
    );

    const otpCode = generateOTP();
    const otpId = 'OTP' + Date.now() + Math.floor(Math.random() * 1000);
    const expiryMinutes = 10;

    await dbQuery(
      `INSERT INTO password_reset_otp 
        (otp_id, user_id, email, otp_code, attempts, is_used, expires_at)
       VALUES (?, ?, ?, ?, 0, 0, DATE_ADD(NOW(), INTERVAL ? MINUTE))`,
      [otpId, user.user_id, user.email, otpCode, expiryMinutes]
    );

    const emailResult = await sendOTPEmail({
      toEmail: user.email,
      userName: user.name,
      otp: otpCode,
      expiryMinutes,
    });

    if (!emailResult.success) {
      return res.status(500).json({
        success: false,
        error: 'Failed to send OTP email. Please try again.',
      });
    }

    const [localPart, domain] = user.email.split('@');
    const maskedEmail =
      localPart.length > 2
        ? `${localPart[0]}${'*'.repeat(Math.min(localPart.length - 2, 4))}${localPart.slice(-1)}@${domain}`
        : `***@${domain}`;

    return res.json({
      success: true,
      message: 'OTP sent to your registered email',
      otp_id: otpId,
      masked_email: maskedEmail,
      expires_in_minutes: expiryMinutes,
      user_id: user.user_id,
    });
  } catch (error) {
    console.error('❌ send-otp error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/keshava/forgot-password/verify-otp', async (req, res) => {
  const { otp_id, otp_code } = req.body;

  if (!otp_id || !otp_code) {
    return res.status(400).json({
      success: false,
      error: 'otp_id and otp_code are required',
    });
  }

  try {
    const rows = await dbQuery(
      `SELECT * FROM password_reset_otp WHERE otp_id = ? LIMIT 1`,
      [otp_id]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Invalid OTP request. Please request a new OTP.',
      });
    }

    const record = rows[0];

    if (record.is_used === 1) {
      return res.status(400).json({
        success: false,
        error: 'This OTP has already been used. Request a new one.',
      });
    }

    if (new Date(record.expires_at) < new Date()) {
      return res.status(400).json({
        success: false,
        error: 'OTP has expired. Please request a new one.',
        expired: true,
      });
    }

    if (parseInt(record.attempts) >= 5) {
      return res.status(429).json({
        success: false,
        error: 'Too many wrong attempts. Request a new OTP.',
      });
    }

    if (String(record.otp_code) !== String(otp_code).trim()) {
      await dbQuery(
        `UPDATE password_reset_otp SET attempts = attempts + 1 WHERE otp_id = ?`,
        [otp_id]
      );
      const remaining = 5 - (parseInt(record.attempts) + 1);
      return res.status(400).json({
        success: false,
        error: `Incorrect OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
        attempts_remaining: remaining,
      });
    }

    await dbQuery(
      `UPDATE password_reset_otp SET is_used = 2 WHERE otp_id = ?`,
      [otp_id]
    );

    return res.json({
      success: true,
      message: 'OTP verified successfully',
      otp_id,
      verified: true,
    });
  } catch (error) {
    console.error('❌ verify-otp error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/keshava/forgot-password/reset', async (req, res) => {
  const { otp_id, new_password } = req.body;

  if (!otp_id || !new_password) {
    return res.status(400).json({
      success: false,
      error: 'otp_id and new_password are required',
    });
  }

  if (String(new_password).length < 6) {
    return res.status(400).json({
      success: false,
      error: 'Password must be at least 6 characters',
    });
  }

  try {
    const rows = await dbQuery(
      `SELECT * FROM password_reset_otp WHERE otp_id = ? LIMIT 1`,
      [otp_id]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Invalid reset request',
      });
    }

    const record = rows[0];

    if (record.is_used !== 2) {
      return res.status(403).json({
        success: false,
        error: 'OTP not verified. Please verify OTP first.',
      });
    }

    if (new Date(record.expires_at) < new Date()) {
      return res.status(400).json({
        success: false,
        error: 'Session expired. Please request a new OTP.',
        expired: true,
      });
    }

    await dbQuery(
      `UPDATE users SET password = ?, updated_at = NOW(), updated_by = ?
       WHERE user_id = ?`,
      [new_password, record.user_id, record.user_id]
    );

    await dbQuery(
      `UPDATE password_reset_otp SET is_used = 1 WHERE otp_id = ?`,
      [otp_id]
    );

    return res.json({
      success: true,
      message: 'Password reset successful. Please login with your new password.',
    });
  } catch (error) {
    console.error('❌ reset password error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/keshava/check-session', async (req, res) => {
  try {
    const sessionId = req.headers['authorization'];
    if (!sessionId) {
      return res
        .status(401)
        .json({ valid: false, error: 'No session token' });
    }
    const session = validateSession(sessionId);
    if (!session) {
      return res
        .status(401)
        .json({ valid: false, error: 'Invalid or expired session' });
    }

    const verifyCheck = await isUserVerified(session.user.user_id);
    const freshUser = {
      ...session.user,
      is_verified: verifyCheck.status || session.user.is_verified,
      is_verified_bool: !!verifyCheck.verified,
    };

    return res.json({
      valid: true,
      user: freshUser,
      userType: session.user.role_name,
      requires_verification: !verifyCheck.verified,
      verification_status: verifyCheck.status,
    });
  } catch (error) {
    return res.status(500).json({ valid: false, error: error.message });
  }
});

app.post('/keshava/logout', async (req, res) => {
  try {
    return res.json({ success: true, message: 'Logged out successfully' });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

// ✅ /user/:user_id — without profile_locked
app.get('/keshava/user/:user_id', authMiddleware, async (req, res) => {
  try {
    const { user_id } = req.params;
    const viewerId = req.user.user_id;

    const query = `
      SELECT 
        u.*, 
        r.role_name,
        ud.logo, ud.registered_address, ud.website, ud.services, ud.about,
        ud.branches, ud.registration_details, ud.registration_number, 
        ud.experience, ud.avg_response_time, ud.rating, ud.declaration_text,
        ms.state_name,
        md.district_name,
        rtm.registration_name,
        ip.investor_type_id,
        itm.investor_type_name,
        ip.investment_experience_id,
        iem.investment_experience_name,
        ip.preferred_investment_amount_id,
        piam.preferred_investment_amount_name,
        ip.investor_interest_id,
        iim.investor_interest_name
      FROM users u
      LEFT JOIN role_master r 
        ON CONVERT(u.role_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(r.role_id USING utf8mb4) COLLATE utf8mb4_general_ci
      LEFT JOIN user_details ud 
        ON CONVERT(u.user_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(ud.user_id USING utf8mb4) COLLATE utf8mb4_general_ci
      LEFT JOIN master_state ms 
        ON CONVERT(u.state_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(ms.state_id USING utf8mb4) COLLATE utf8mb4_general_ci
      LEFT JOIN master_district md 
        ON CONVERT(u.district_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(md.district_id USING utf8mb4) COLLATE utf8mb4_general_ci
      LEFT JOIN registration_type_master rtm 
        ON CONVERT(u.registration_type_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(rtm.registration_type_id USING utf8mb4) COLLATE utf8mb4_general_ci
      LEFT JOIN investor_profiles ip
        ON CONVERT(u.user_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(ip.user_id USING utf8mb4) COLLATE utf8mb4_general_ci
      LEFT JOIN investor_type_master itm
        ON CONVERT(ip.investor_type_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(itm.investor_type_id USING utf8mb4) COLLATE utf8mb4_general_ci
      LEFT JOIN investment_experience_master iem
        ON CONVERT(ip.investment_experience_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(iem.investment_experience_id USING utf8mb4) COLLATE utf8mb4_general_ci
      LEFT JOIN preferred_investment_amount_master piam
        ON CONVERT(ip.preferred_investment_amount_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(piam.preferred_investment_amount_id USING utf8mb4) COLLATE utf8mb4_general_ci
      LEFT JOIN investor_interest_master iim
        ON CONVERT(ip.investor_interest_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(iim.investor_interest_id USING utf8mb4) COLLATE utf8mb4_general_ci
      WHERE u.user_id = ? LIMIT 1
    `;
    const results = await dbQuery(query, [user_id]);
    if (results.length === 0)
      return res.status(404).json({ error: 'User not found' });

    const user = results[0];
    delete user.password;

    const isSelf = viewerId === user_id;
    let isConnected = false;

    if (!isSelf) {
      const connRows = await dbQuery(
        `SELECT id FROM connections
         WHERE ((sender_id = ? AND receiver_id = ?)
             OR (sender_id = ? AND receiver_id = ?))
           AND status = ? LIMIT 1`,
        [viewerId, user_id, user_id, viewerId, CONNECTION_STATUS.ACCEPTED]
      );
      isConnected = connRows.length > 0;
    }

    if (!isSelf && !isConnected) {
      user.email = null;
      user.mobile = null;
    }

    user.is_connected = isConnected || isSelf;
    user.profile_photo = toFullUrl(req, user.profile_photo);

    user.location =
      [user.city_name, user.district_name, user.state_name]
        .filter(Boolean)
        .join(', ') || null;

    const connCountResult = await dbQuery(
      `SELECT COUNT(*) as total 
       FROM connections 
       WHERE (sender_id = ? OR receiver_id = ?) 
         AND status = ?`,
      [user_id, user_id, CONNECTION_STATUS.ACCEPTED]
    );
    user.total_connections = connCountResult[0]?.total || 0;

    const gallery = await dbQuery(
      `SELECT user_gallery_id, gallery_photo, create_at 
       FROM user_gallery 
       WHERE CONVERT(user_id USING utf8mb4) COLLATE utf8mb4_general_ci 
           = CONVERT(? USING utf8mb4) COLLATE utf8mb4_general_ci 
         AND status = ? 
       ORDER BY id ASC`,
      [user_id, GALLERY_STATUS.ACTIVE]
    );

    const galleryWithUrls = gallery.map((g) => ({
      ...g,
      gallery_photo: toFullUrl(req, g.gallery_photo),
    }));

    user.gallery = galleryWithUrls;
    user.primary_image = user.profile_photo;

    return res.json({ success: true, user });
  } catch (error) {
    console.error('❌ /user/:user_id error:', error);
    return res.status(500).json({ error: error.message });
  }
});

// ═══════════════════════════════════════════════════════════
// ✅ ROLE-BASED /user-details with PROFILE LOCK
// ═══════════════════════════════════════════════════════════
// ✅ /user-details — original (no profile_locked)
app.post('/keshava/user-details', authMiddleware, async (req, res) => {
  try {
    const {
      user_id, logo, registered_address, website, services, about, branches,
      registration_details, registration_number, experience, avg_response_time,
      rating, declaration_text, city_name, state_id, district_id,
      registration_type_id, registration_license_number,
      investor_type_id, investment_experience_id,
      preferred_investment_amount_id, investor_interest_id,
    } = req.body;
    const actorId = getActorId(req);

    if (!user_id) {
      return res.status(400).json({ error: 'user_id is required' });
    }

    // ✅ Check role
    const roleRows = await dbQuery(
      `SELECT role_id FROM users WHERE user_id = ? LIMIT 1`,
      [user_id]
    );
    if (roleRows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    const isInvestorUser = roleRows[0].role_id === INVESTOR_ROLE_ID;

    // ✅ COMMON — users table
    if (isInvestorUser) {
      await dbQuery(
        `UPDATE users SET 
          city_name = COALESCE(?, city_name),
          state_id = COALESCE(?, state_id),
          district_id = COALESCE(?, district_id),
          updated_at = NOW(), updated_by = ?
         WHERE user_id = ?`,
        [city_name || null, state_id || null, district_id || null, actorId, user_id]
      );
    } else {
      await dbQuery(
        `UPDATE users SET 
          city_name = COALESCE(?, city_name),
          state_id = COALESCE(?, state_id),
          district_id = COALESCE(?, district_id),
          registration_type_id = COALESCE(?, registration_type_id),
          registration_license_number = COALESCE(?, registration_license_number),
          updated_at = NOW(), updated_by = ?
         WHERE user_id = ?`,
        [
          city_name || null, state_id || null, district_id || null,
          registration_type_id || null, registration_license_number || null,
          actorId, user_id,
        ]
      );
    }

    // ✅ COMMON — user_details table (NO profile_locked)
    const existing = await dbQuery(
      `SELECT id FROM user_details WHERE user_id = ? LIMIT 1`,
      [user_id]
    );

    if (isInvestorUser) {
      if (existing.length > 0) {
        await dbQuery(
          `UPDATE user_details SET 
            services = ?, about = ?,
            experience = ?, avg_response_time = ?, rating = ?,
            declaration_text = ?,
            updated_at = NOW(), updated_by = ?
           WHERE user_id = ?`,
          [
            services || null, about || null,
            experience || null, avg_response_time || null, rating || null,
            declaration_text || null, actorId, user_id,
          ]
        );
      } else {
        const detailId = 'UD' + Date.now();
        await dbQuery(
          `INSERT INTO user_details 
            (user_details_id, user_id, 
             services, about,
             experience, avg_response_time, rating, 
             declaration_text, status, create_at, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?)`,
          [
            detailId, user_id,
            services || null, about || null,
            experience || null, avg_response_time || null, rating || null,
            declaration_text || null, MASTER_STATUS.ACTIVE, actorId,
          ]
        );
      }
    } else {
      if (existing.length > 0) {
        await dbQuery(
          `UPDATE user_details SET 
            logo = ?, registered_address = ?, website = ?, services = ?,
            about = ?, branches = ?, registration_details = ?, registration_number = ?,
            experience = ?, avg_response_time = ?, rating = ?,
            declaration_text = ?,
            updated_at = NOW(), updated_by = ?
           WHERE user_id = ?`,
          [
            logo || null, registered_address || null, website || null,
            services || null, about || null, branches || null,
            registration_details || null, registration_number || null,
            experience || null, avg_response_time || null, rating || null,
            declaration_text || null, actorId, user_id,
          ]
        );
      } else {
        const detailId = 'UD' + Date.now();
        await dbQuery(
          `INSERT INTO user_details 
            (user_details_id, user_id, logo, registered_address, website, 
             services, about, branches, registration_details, registration_number, 
             experience, avg_response_time, rating, 
             declaration_text, status, create_at, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?)`,
          [
            detailId, user_id, logo || null, registered_address || null,
            website || null, services || null, about || null, branches || null,
            registration_details || null, registration_number || null,
            experience || null, avg_response_time || null, rating || null,
            declaration_text || null, MASTER_STATUS.ACTIVE, actorId,
          ]
        );
      }
    }

    // ✅ INVESTOR — investor_profiles
    if (isInvestorUser) {
      const ipExisting = await dbQuery(
        `SELECT id FROM investor_profiles WHERE user_id = ? LIMIT 1`,
        [user_id]
      );

      if (ipExisting.length > 0) {
        await dbQuery(
          `UPDATE investor_profiles SET 
            investor_type_id = COALESCE(?, investor_type_id),
            investment_experience_id = COALESCE(?, investment_experience_id),
            preferred_investment_amount_id = COALESCE(?, preferred_investment_amount_id),
            investor_interest_id = COALESCE(?, investor_interest_id),
            status = '1',
            updated_at = NOW(), updated_by = ?
           WHERE user_id = ?`,
          [
            investor_type_id || null,
            investment_experience_id || null,
            preferred_investment_amount_id || null,
            investor_interest_id || null,
            actorId, user_id,
          ]
        );
      } else {
        const ipId = 'IP' + Date.now();
        await dbQuery(
          `INSERT INTO investor_profiles 
            (investor_profiles_id, user_id, 
             investor_type_id, investment_experience_id,
             preferred_investment_amount_id, investor_interest_id,
             status, created_at, created_by)
           VALUES (?, ?, ?, ?, ?, ?, '1', NOW(), ?)`,
          [
            ipId, user_id,
            investor_type_id || null,
            investment_experience_id || null,
            preferred_investment_amount_id || null,
            investor_interest_id || null,
            actorId,
          ]
        );
      }
    }

    return res.json({ success: true, message: 'Details updated' });
  } catch (error) {
    console.error('❌ user-details error:', error);
    return res.status(500).json({ error: error.message });
  }
});

app.post(
  '/keshava/upload-document',
  authMiddleware,
  upload.single('document'),
  async (req, res) => {
    try {
      const { user_id, role_id, document_type_id, documents_name } = req.body;
      let file = req.file;
      if (!file) return res.status(400).json({ error: 'No file uploaded' });
      if (!user_id || !document_type_id) {
        return res
          .status(400)
          .json({ error: 'user_id and document_type_id required' });
      }

      file = await processUploadedFile(file);

      const actorId = getActorId(req);

      const existing = await dbQuery(
        `SELECT * FROM user_documents 
         WHERE user_id = ? AND document_type_id = ? 
         ORDER BY id DESC LIMIT 1`,
        [user_id, document_type_id]
      );

      if (existing.length > 0) {
        const old = existing[0];

        if (old.status === DOCUMENT_STATUS.APPROVED) {
          try {
            fs.unlinkSync(path.join(UPLOAD_DIR, file.filename));
          } catch (e) {}
          return res.status(403).json({
            error:
              'Document already approved and cannot be changed. Contact admin.',
            code: 'DOC_LOCKED',
          });
        }

        const oldFilename = old.documents_name;

        await dbQuery(
          `UPDATE user_documents 
           SET documents_name = ?, status = ?, updated_at = NOW(), updated_by = ?
           WHERE documents_id = ?`,
          [file.filename, DOCUMENT_STATUS.PENDING, actorId, old.documents_id]
        );

        if (oldFilename && oldFilename !== file.filename) {
          const oldPath = path.join(UPLOAD_DIR, oldFilename);
          if (fs.existsSync(oldPath)) {
            try {
              fs.unlinkSync(oldPath);
            } catch (e) {
              console.log('⚠️ Could not delete old file:', e.message);
            }
          }
        }

        return res.json({
          success: true,
          message: 'Document updated successfully. Awaiting re-verification.',
          document_id: old.documents_id,
          file_name: file.filename,
          file_url: toFullUrl(req, file.filename),
          action: 'updated',
        });
      }

      const docId = 'DOC' + Date.now();

      await dbQuery(
        `INSERT INTO user_documents 
          (documents_id, user_id, role_id, documents_name, 
           document_type_id, status, create_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, NOW(), ?)`,
        [
          docId, user_id, role_id, file.filename,
          document_type_id, DOCUMENT_STATUS.PENDING, actorId,
        ]
      );

      return res.json({
        success: true,
        message: 'Document uploaded successfully',
        document_id: docId,
        file_name: file.filename,
        file_url: toFullUrl(req, file.filename),
        action: 'created',
      });
    } catch (error) {
      console.error('❌ upload-document error:', error);
      return res.status(500).json({ error: error.message });
    }
  }
);

app.get('/keshava/user-documents/:user_id', authMiddleware, async (req, res) => {
  try {
    const { user_id } = req.params;
    const docs = await dbQuery(
      `SELECT 
         d.*,
         dtm.document_type_name
       FROM user_documents d
       LEFT JOIN document_type_master dtm 
         ON d.document_type_id COLLATE utf8mb4_general_ci = dtm.document_type_id COLLATE utf8mb4_general_ci
       WHERE d.user_id = ? 
       ORDER BY d.id DESC`,
      [user_id]
    );

    const docsWithUrls = docs.map((d) => ({
      ...d,
      file_url: d.documents_name ? toFullUrl(req, d.documents_name) : null,
    }));

    return res.json({ success: true, documents: docsWithUrls });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post(
  '/keshava/user/profile-photo/upload',
  authMiddleware,
  upload.single('photo'),
  async (req, res) => {
    try {
      const { user_id } = req.body;
      let file = req.file;
      if (!file) return res.status(400).json({ error: 'No file uploaded' });
      if (!user_id) return res.status(400).json({ error: 'user_id required' });

      file = await processUploadedFile(file);

      const actorId = getActorId(req);

      const oldRow = await dbQuery(
        `SELECT profile_photo FROM users WHERE user_id = ? LIMIT 1`,
        [user_id]
      );
      const oldFilename = oldRow[0]?.profile_photo;

      await dbQuery(
        `UPDATE users SET profile_photo = ?, updated_at = NOW(), updated_by = ?
         WHERE user_id = ?`,
        [file.filename, actorId, user_id]
      );

      if (oldFilename && oldFilename !== file.filename) {
        const oldPath = path.join(UPLOAD_DIR, oldFilename);
        if (fs.existsSync(oldPath)) {
          try {
            fs.unlinkSync(oldPath);
          } catch (e) {
            console.log('⚠️ Could not delete old profile photo:', e.message);
          }
        }
      }

      return res.json({
        success: true,
        message: 'Profile photo updated successfully',
        profile_photo: toFullUrl(req, file.filename),
      });
    } catch (error) {
      console.error('❌ profile-photo upload error:', error);
      return res.status(500).json({ error: error.message });
    }
  }
);

app.post('/keshava/user/profile-photo/delete', authMiddleware, async (req, res) => {
  try {
    const { user_id } = req.body;
    if (!user_id) return res.status(400).json({ error: 'user_id required' });

    const actorId = getActorId(req);

    const oldRow = await dbQuery(
      `SELECT profile_photo FROM users WHERE user_id = ? LIMIT 1`,
      [user_id]
    );
    const oldFilename = oldRow[0]?.profile_photo;

    await dbQuery(
      `UPDATE users SET profile_photo = NULL, updated_at = NOW(), updated_by = ?
       WHERE user_id = ?`,
      [actorId, user_id]
    );

    if (oldFilename) {
      const oldPath = path.join(UPLOAD_DIR, oldFilename);
      if (fs.existsSync(oldPath)) {
        try {
          fs.unlinkSync(oldPath);
        } catch (e) {
          console.log('⚠️ Could not delete profile photo file:', e.message);
        }
      }
    }

    return res.json({
      success: true,
      message: 'Profile photo removed',
    });
  } catch (error) {
    console.error('❌ profile-photo delete error:', error);
    return res.status(500).json({ error: error.message });
  }
});

app.post(
  '/keshava/user-gallery/upload',
  authMiddleware,
  upload.single('photo'),
  async (req, res) => {
    try {
      const { user_id } = req.body;
      let file = req.file;
      if (!file) return res.status(400).json({ error: 'No file uploaded' });
      if (!user_id) return res.status(400).json({ error: 'user_id required' });

      file = await processUploadedFile(file);

      const actorId = getActorId(req);
      const galleryId = await generateGalleryId();
      const photoFilename = file.filename;

      await dbQuery(
        `INSERT INTO user_gallery 
        (user_gallery_id, user_id, gallery_photo, status, create_at, created_by)
       VALUES (?, ?, ?, ?, NOW(), ?)`,
        [galleryId, user_id, photoFilename, GALLERY_STATUS.ACTIVE, actorId]
      );

      return res.json({
        success: true,
        message: 'Gallery photo uploaded successfully',
        user_gallery_id: galleryId,
        gallery_photo: toFullUrl(req, photoFilename),
      });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }
);

app.post('/keshava/user-gallery/add', authMiddleware, async (req, res) => {
  try {
    const { user_id, gallery_photo } = req.body;
    if (!user_id || !gallery_photo) {
      return res
        .status(400)
        .json({ error: 'user_id and gallery_photo required' });
    }
    const actorId = getActorId(req);
    const cleanPhoto = extractFilename(gallery_photo);
    const galleryId = await generateGalleryId();

    await dbQuery(
      `INSERT INTO user_gallery 
        (user_gallery_id, user_id, gallery_photo, status, create_at, created_by)
       VALUES (?, ?, ?, ?, NOW(), ?)`,
      [galleryId, user_id, cleanPhoto, GALLERY_STATUS.ACTIVE, actorId]
    );

    return res.json({
      success: true,
      message: 'Photo added to gallery',
      user_gallery_id: galleryId,
      gallery_photo: toFullUrl(req, cleanPhoto),
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/keshava/user-gallery/:user_id', async (req, res) => {
  try {
    const { user_id } = req.params;
    const photos = await dbQuery(
      `SELECT id, user_gallery_id, user_id, gallery_photo, 
        status, create_at, updated_at
       FROM user_gallery WHERE user_id = ? AND status = ? ORDER BY id ASC`,
      [user_id, GALLERY_STATUS.ACTIVE]
    );
    const photosWithUrls = photos.map((p) => ({
      ...p,
      gallery_photo: toFullUrl(req, p.gallery_photo),
    }));
    return res.json({
      success: true,
      count: photosWithUrls.length,
      photos: photosWithUrls,
      primary_image: null,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post('/keshava/user-gallery/delete', authMiddleware, async (req, res) => {
  try {
    const { user_gallery_id, user_id } = req.body;
    if (!user_gallery_id || !user_id) {
      return res
        .status(400)
        .json({ error: 'user_gallery_id and user_id required' });
    }
    const actorId = getActorId(req);

    const existing = await dbQuery(
      `SELECT id, gallery_photo FROM user_gallery 
       WHERE user_gallery_id = ? AND user_id = ? LIMIT 1`,
      [user_gallery_id, user_id]
    );
    if (existing.length === 0)
      return res.status(404).json({ error: 'Gallery photo not found' });

    await dbQuery(
      `UPDATE user_gallery SET status = ?, updated_at = NOW(), updated_by = ?
       WHERE user_gallery_id = ?`,
      [GALLERY_STATUS.INACTIVE, actorId, user_gallery_id]
    );

    return res.json({ success: true, message: 'Gallery photo deleted' });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post('/keshava/verify-user', authMiddleware, async (req, res) => {
  try {
    const { user_id, status } = req.body;
    if (!user_id || !status) {
      return res.status(400).json({ error: 'user_id and status required' });
    }
    const v = validateEnum(status, USER_VERIFICATION, 'verification status');
    if (!v.valid) return res.status(400).json({ error: v.error });
    const actorId = getActorId(req);

    await dbQuery(
      `UPDATE users SET is_verified = ?, updated_at = NOW(), updated_by = ?
       WHERE user_id = ?`,
      [status, actorId, user_id]
    );
    return res.json({
      success: true,
      message: `User ${status} successfully`,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/keshava/admin/users', async (req, res) => {
  try {
    const users = await dbQuery(
      `SELECT u.id, u.user_id, u.name, u.email, u.mobile, 
              u.profile_photo, u.is_verified, u.status, u.referral_code, r.role_name
       FROM users u
       LEFT JOIN role_master r 
         ON u.role_id COLLATE utf8mb4_general_ci = r.role_id COLLATE utf8mb4_general_ci
       ORDER BY u.id DESC`
    );
    const usersWithUrls = users.map((u) => ({
      ...u,
      profile_photo: toFullUrl(req, u.profile_photo),
    }));
    return res.json({ success: true, users: usersWithUrls });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

// /professionals — same fix
app.get('/keshava/professionals', authMiddleware, async (req, res) => {
  try {
    const { category, search } = req.query;
    const myUserId = req.user.user_id;
    const myRoleId = req.user.role_id;
    const iAmInvestor = isInvestorRole(myRoleId);

    let query = `
      SELECT u.id, u.user_id, u.name, u.email, u.mobile,
        u.profile_photo, u.city_name, u.state_id, u.district_id, u.role_id,
        u.registration_type_id, u.registration_license_number,
        u.is_verified, u.status, r.role_id, r.role_name,
        ud.logo, ud.registered_address, ud.website, ud.services,
        ud.about, ud.branches, ud.registration_details, 
        ud.registration_number, ud.experience,
        ud.avg_response_time, ud.rating,
        ms.state_name,
        md.district_name,
        rtm.registration_name,
        ip.investor_type_id,
        itm.investor_type_name,
        ip.investment_experience_id,
        iem.investment_experience_name,
        ip.preferred_investment_amount_id,
        piam.preferred_investment_amount_name,
        ip.investor_interest_id,
        iim.investor_interest_name
      FROM users u
      LEFT JOIN role_master r 
        ON CONVERT(u.role_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(r.role_id USING utf8mb4) COLLATE utf8mb4_general_ci
      LEFT JOIN user_details ud 
        ON CONVERT(u.user_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(ud.user_id USING utf8mb4) COLLATE utf8mb4_general_ci
      LEFT JOIN master_state ms 
        ON CONVERT(u.state_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(ms.state_id USING utf8mb4) COLLATE utf8mb4_general_ci
      LEFT JOIN master_district md 
        ON CONVERT(u.district_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(md.district_id USING utf8mb4) COLLATE utf8mb4_general_ci
      LEFT JOIN registration_type_master rtm 
        ON CONVERT(u.registration_type_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(rtm.registration_type_id USING utf8mb4) COLLATE utf8mb4_general_ci
      LEFT JOIN investor_profiles ip
        ON CONVERT(u.user_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(ip.user_id USING utf8mb4) COLLATE utf8mb4_general_ci
      LEFT JOIN investor_type_master itm
        ON CONVERT(ip.investor_type_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(itm.investor_type_id USING utf8mb4) COLLATE utf8mb4_general_ci
      LEFT JOIN investment_experience_master iem
        ON CONVERT(ip.investment_experience_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(iem.investment_experience_id USING utf8mb4) COLLATE utf8mb4_general_ci
      LEFT JOIN preferred_investment_amount_master piam
        ON CONVERT(ip.preferred_investment_amount_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(piam.preferred_investment_amount_id USING utf8mb4) COLLATE utf8mb4_general_ci
      LEFT JOIN investor_interest_master iim
        ON CONVERT(ip.investor_interest_id USING utf8mb4) COLLATE utf8mb4_general_ci 
         = CONVERT(iim.investor_interest_id USING utf8mb4) COLLATE utf8mb4_general_ci
      WHERE u.is_verified = ? AND u.status = ? AND u.user_id != ?
    `;
    const params = [USER_VERIFICATION.APPROVED, USER_STATUS.ACTIVE, myUserId];

    if (!iAmInvestor) {
      query += ` AND u.role_id = ?`;
      params.push(INVESTOR_ROLE_ID);
    }
    if (category && category !== 'All') {
      query += ` AND r.role_name = ?`;
      params.push(category);
    }
    if (search) {
      query += ` AND (u.name LIKE ? OR r.role_name LIKE ?)`;
      params.push(`%${search}%`, `%${search}%`);
    }
    query += ` ORDER BY u.id DESC LIMIT 50`;

    const results = await dbQuery(query, params);

    const professionals = await Promise.all(
      results.map(async (u) => {
        const gallery = await dbQuery(
          `SELECT user_gallery_id, gallery_photo FROM user_gallery 
           WHERE CONVERT(user_id USING utf8mb4) COLLATE utf8mb4_general_ci 
               = CONVERT(? USING utf8mb4) COLLATE utf8mb4_general_ci 
             AND status = ? 
           ORDER BY id ASC`,
          [u.user_id, GALLERY_STATUS.ACTIVE]
        );
        const galleryUrls = gallery.map((g) => toFullUrl(req, g.gallery_photo));
        const primaryPhotoUrl = toFullUrl(req, u.profile_photo);

        const connCountResult = await dbQuery(
          `SELECT COUNT(*) as total 
           FROM connections 
           WHERE (sender_id = ? OR receiver_id = ?) 
             AND status = ?`,
          [u.user_id, u.user_id, CONNECTION_STATUS.ACCEPTED]
        );
        const totalConnections = connCountResult[0]?.total || 0;

        const location =
          [u.city_name, u.district_name, u.state_name]
            .filter(Boolean)
            .join(', ') || 'India';

        return {
          id: u.id,
          user_id: u.user_id,
          name: u.name,
          category: u.role_name,
          role_id: u.role_id,
          is_investor: u.role_id === INVESTOR_ROLE_ID,
          location,
          city_name: u.city_name,
          state_id: u.state_id,
          state_name: u.state_name,
          district_id: u.district_id,
          district_name: u.district_name,
          registration_type_id: u.registration_type_id,
          registration_name: u.registration_name,
          registration_license_number: u.registration_license_number,
          investor_type_id: u.investor_type_id,
          investor_type_name: u.investor_type_name,
          investment_experience_id: u.investment_experience_id,
          investment_experience_name: u.investment_experience_name,
          preferred_investment_amount_id: u.preferred_investment_amount_id,
          preferred_investment_amount_name: u.preferred_investment_amount_name,
          investor_interest_id: u.investor_interest_id,
          investor_interest_name: u.investor_interest_name,
          verified: u.is_verified === USER_VERIFICATION.APPROVED,
          experience: u.experience || null,
          rating: u.rating || null,
          total_connections: totalConnections,
          avg_response_time: u.avg_response_time || null,
          description: u.about || null,
          about: u.about || null,
          avatar: primaryPhotoUrl || 'https://via.placeholder.com/150',
          gallery: galleryUrls,
          logo: u.logo,
          website: u.website,
          services: u.services,
          branches: u.branches,
          registration_details: u.registration_details,
          registration_number: u.registration_number,
        };
      })
    );

    return res.json({
      success: true,
      count: professionals.length,
      professionals,
      viewer_is_investor: iAmInvestor,
    });
  } catch (error) {
    console.error('❌ /professionals error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/keshava/categories', authMiddleware, async (req, res) => {
  try {
    const query = `
      SELECT r.role_id, r.role_name, COUNT(u.id) as count
      FROM role_master r
      LEFT JOIN users u 
        ON u.role_id COLLATE utf8mb4_general_ci = r.role_id COLLATE utf8mb4_general_ci
        AND u.is_verified = ? AND u.status = ?
      WHERE r.status = ?
      GROUP BY r.role_id, r.role_name ORDER BY r.id ASC
    `;
    const results = await dbQuery(query, [
      USER_VERIFICATION.APPROVED, USER_STATUS.ACTIVE, MASTER_STATUS.ACTIVE,
    ]);
    const categories = results.map((r) => ({
      id: r.role_id,
      name: r.role_name,
      count: r.count || 0,
      is_investor: r.role_id === INVESTOR_ROLE_ID,
    }));
    return res.json({ success: true, categories });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post(
  '/keshava/connection/send',
  authMiddleware,
  requireVerified,
  async (req, res) => {
    try {
      const { receiver_id, message } = req.body;
      const sender_id = req.user.user_id;

      if (!receiver_id)
        return res.status(400).json({ error: 'receiver_id required' });
      if (sender_id === receiver_id)
        return res.status(400).json({ error: 'Cannot connect to yourself' });

      const check = await canUsersInteract(sender_id, receiver_id);
      if (!check.allowed) {
        return res
          .status(403)
          .json({ error: check.reason, restriction: 'role_based' });
      }

      const limitCheck = await checkConnectionLimit(sender_id);
      if (!limitCheck.allowed) {
        return res.status(429).json({
          error: limitCheck.reason,
          limit_reached: true,
          no_plan: limitCheck.no_plan || false,
          daily_count: limitCheck.dailyCount,
          daily_limit: limitCheck.dailyLimit,
          monthly_count: limitCheck.monthlyCount,
          monthly_limit: limitCheck.monthlyLimit,
        });
      }

      const blockCheck = await checkBlockBetween(sender_id, receiver_id);
      if (blockCheck.blocked) {
        return res
          .status(403)
          .json({ error: 'Cannot send request. User is blocked.' });
      }

      const existing = await dbQuery(
        `SELECT * FROM connections 
         WHERE (sender_id = ? AND receiver_id = ?) 
            OR (sender_id = ? AND receiver_id = ?) LIMIT 1`,
        [sender_id, receiver_id, receiver_id, sender_id]
      );

      if (existing.length > 0) {
        const conn = existing[0];
        if (conn.status === CONNECTION_STATUS.ACCEPTED) {
          return res.status(400).json({ error: 'Already connected' });
        }
        if (conn.status === CONNECTION_STATUS.PENDING) {
          return res.status(400).json({ error: 'Request already pending' });
        }
        if (conn.status === CONNECTION_STATUS.REJECTED) {
          await incrementConnectionCount(sender_id);

          await dbQuery(
            `UPDATE connections SET status = ?, message = ?, updated_at = NOW(), updated_by = ?
             WHERE id = ?`,
            [CONNECTION_STATUS.PENDING, message || '', sender_id, conn.id]
          );

          const senderSocketId = onlineUsers.get(sender_id);
          if (senderSocketId) {
            io.to(senderSocketId).emit('connection_usage_update', {
              daily_count: limitCheck.dailyCount + 1,
              daily_limit: limitCheck.dailyLimit,
              monthly_count: limitCheck.monthlyCount + 1,
              monthly_limit: limitCheck.monthlyLimit,
              no_plan: false,
            });
          }

          return res.json({
            success: true,
            message: 'Connection request sent again',
            connection_id: conn.connection_id,
          });
        }
      }

      const connectionId = 'CONN' + Date.now();
      await dbQuery(
        `INSERT INTO connections 
          (connection_id, sender_id, receiver_id, message, status, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, NOW(), ?)`,
        [connectionId, sender_id, receiver_id, message || '', CONNECTION_STATUS.PENDING, sender_id]
      );

      await incrementConnectionCount(sender_id);

      const senderSocketId = onlineUsers.get(sender_id);
      if (senderSocketId) {
        io.to(senderSocketId).emit('connection_usage_update', {
          daily_count: limitCheck.dailyCount + 1,
          daily_limit: limitCheck.dailyLimit,
          monthly_count: limitCheck.monthlyCount + 1,
          monthly_limit: limitCheck.monthlyLimit,
          no_plan: false,
        });
      }

      return res.json({
        success: true,
        message: 'Connection request sent successfully',
        connection_id: connectionId,
      });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }
);

app.get('/keshava/connections', authMiddleware, async (req, res) => {
  try {
    const user_id = req.user.user_id;

    const pending = await dbQuery(
      `SELECT c.*, u.name as sender_name, u.profile_photo as sender_photo, 
              r.role_name as sender_role, u.role_id as sender_role_id
       FROM connections c
       LEFT JOIN users u 
         ON c.sender_id COLLATE utf8mb4_general_ci = u.user_id COLLATE utf8mb4_general_ci
       LEFT JOIN role_master r 
         ON u.role_id COLLATE utf8mb4_general_ci = r.role_id COLLATE utf8mb4_general_ci
       WHERE c.receiver_id = ? AND c.status = ? ORDER BY c.id DESC`,
      [user_id, CONNECTION_STATUS.PENDING]
    );

    const sent = await dbQuery(
      `SELECT c.*, u.name as receiver_name, u.profile_photo as receiver_photo, 
              r.role_name as receiver_role, u.role_id as receiver_role_id
       FROM connections c
       LEFT JOIN users u 
         ON c.receiver_id COLLATE utf8mb4_general_ci = u.user_id COLLATE utf8mb4_general_ci
       LEFT JOIN role_master r 
         ON u.role_id COLLATE utf8mb4_general_ci = r.role_id COLLATE utf8mb4_general_ci
       WHERE c.sender_id = ? AND c.status = ? ORDER BY c.id DESC`,
      [user_id, CONNECTION_STATUS.PENDING]
    );

    const accepted = await dbQuery(
      `SELECT c.*, 
        CASE WHEN c.sender_id = ? THEN c.receiver_id ELSE c.sender_id END as connected_user_id,
        CASE WHEN c.sender_id = ? THEN u2.name ELSE u1.name END as connected_name,
        CASE WHEN c.sender_id = ? THEN u2.profile_photo ELSE u1.profile_photo END as connected_photo,
        CASE WHEN c.sender_id = ? THEN r2.role_name ELSE r1.role_name END as connected_role,
        CASE WHEN c.sender_id = ? THEN u2.role_id ELSE u1.role_id END as connected_role_id
       FROM connections c
       LEFT JOIN users u1 
         ON c.sender_id COLLATE utf8mb4_general_ci = u1.user_id COLLATE utf8mb4_general_ci
       LEFT JOIN users u2 
         ON c.receiver_id COLLATE utf8mb4_general_ci = u2.user_id COLLATE utf8mb4_general_ci
       LEFT JOIN role_master r1 
         ON u1.role_id COLLATE utf8mb4_general_ci = r1.role_id COLLATE utf8mb4_general_ci
       LEFT JOIN role_master r2 
         ON u2.role_id COLLATE utf8mb4_general_ci = r2.role_id COLLATE utf8mb4_general_ci
       WHERE (c.sender_id = ? OR c.receiver_id = ?) AND c.status = ?
       ORDER BY c.id DESC`,
      [user_id, user_id, user_id, user_id, user_id, user_id, user_id, CONNECTION_STATUS.ACCEPTED]
    );

    const pendingWithUrls = pending.map((p) => ({
      ...p,
      sender_photo: toFullUrl(req, p.sender_photo),
    }));
    const sentWithUrls = sent.map((s) => ({
      ...s,
      receiver_photo: toFullUrl(req, s.receiver_photo),
    }));
    const acceptedWithUrls = accepted.map((a) => ({
      ...a,
      connected_photo: toFullUrl(req, a.connected_photo),
    }));

    return res.json({
      success: true,
      pending: pendingWithUrls,
      sent: sentWithUrls,
      accepted: acceptedWithUrls,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post('/keshava/connection/accept', authMiddleware, async (req, res) => {
  try {
    const { connection_id } = req.body;
    const user_id = req.user.user_id;
    if (!connection_id)
      return res.status(400).json({ error: 'connection_id required' });

    const conn = await dbQuery(
      `SELECT * FROM connections WHERE connection_id = ? LIMIT 1`,
      [connection_id]
    );
    if (conn.length === 0)
      return res.status(404).json({ error: 'Connection not found' });
    if (conn[0].receiver_id !== user_id)
      return res.status(403).json({ error: 'Unauthorized' });

    await dbQuery(
      `UPDATE connections SET status = ?, updated_at = NOW(), updated_by = ?
       WHERE connection_id = ?`,
      [CONNECTION_STATUS.ACCEPTED, user_id, connection_id]
    );
    return res.json({ success: true, message: 'Connection accepted' });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post('/keshava/connection/reject', authMiddleware, async (req, res) => {
  try {
    const { connection_id } = req.body;
    const user_id = req.user.user_id;
    if (!connection_id)
      return res.status(400).json({ error: 'connection_id required' });

    const conn = await dbQuery(
      `SELECT * FROM connections WHERE connection_id = ? LIMIT 1`,
      [connection_id]
    );
    if (conn.length === 0)
      return res.status(404).json({ error: 'Connection not found' });
    if (conn[0].receiver_id !== user_id)
      return res.status(403).json({ error: 'Unauthorized' });

    await dbQuery(
      `UPDATE connections SET status = ?, updated_at = NOW(), updated_by = ?
       WHERE connection_id = ?`,
      [CONNECTION_STATUS.REJECTED, user_id, connection_id]
    );
    return res.json({ success: true, message: 'Connection rejected' });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post('/keshava/connection/cancel', authMiddleware, async (req, res) => {
  try {
    const { connection_id } = req.body;
    const user_id = req.user.user_id;

    if (!connection_id) {
      return res.status(400).json({ error: 'connection_id required' });
    }

    const conn = await dbQuery(
      `SELECT * FROM connections WHERE connection_id = ? LIMIT 1`,
      [connection_id]
    );

    if (conn.length === 0) {
      return res.status(404).json({ error: 'Connection not found' });
    }

    if (conn[0].sender_id !== user_id) {
      return res.status(403).json({
        error: 'Only the sender can cancel this request',
      });
    }

    if (conn[0].status !== CONNECTION_STATUS.PENDING) {
      return res.status(400).json({
        error: 'Only pending requests can be cancelled',
      });
    }

    await dbQuery(`DELETE FROM connections WHERE connection_id = ?`, [
      connection_id,
    ]);

    await decrementConnectionCount(user_id);

    try {
      const logId = 'LOG' + Date.now();
      await dbQuery(
        `INSERT INTO connections_log 
          (log_id, connection_id, sender_id, receiver_id, status, 
           action, action_by, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, 'CANCEL', ?, NOW(), ?)`,
        [logId, connection_id, conn[0].sender_id, conn[0].receiver_id, CONNECTION_STATUS.REJECTED, user_id, user_id]
      );
    } catch (logErr) {
      console.error('❌ Log error:', logErr);
    }

    const receiverSocketId = onlineUsers.get(conn[0].receiver_id);
    if (receiverSocketId) {
      io.to(receiverSocketId).emit('connection_cancelled', {
        connection_id,
        cancelled_by: user_id,
      });
    }

    const limitCheck = await checkConnectionLimit(user_id);
    const senderSocketId = onlineUsers.get(user_id);
    if (senderSocketId) {
      io.to(senderSocketId).emit('connection_usage_update', {
        daily_count: limitCheck.dailyCount,
        daily_limit: limitCheck.dailyLimit,
        monthly_count: limitCheck.monthlyCount,
        monthly_limit: limitCheck.monthlyLimit,
        no_plan: limitCheck.no_plan || false,
      });
    }

    return res.json({
      success: true,
      message: 'Connection request cancelled successfully',
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post('/keshava/connection/disconnect', authMiddleware, async (req, res) => {
  try {
    const { connection_id } = req.body;
    const user_id = req.user.user_id;

    if (!connection_id) {
      return res.status(400).json({ error: 'connection_id required' });
    }

    const conn = await dbQuery(
      `SELECT * FROM connections WHERE connection_id = ? LIMIT 1`,
      [connection_id]
    );

    if (conn.length === 0) {
      return res.status(404).json({ error: 'Connection not found' });
    }

    const c = conn[0];

    if (c.sender_id !== user_id && c.receiver_id !== user_id) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    if (c.status !== CONNECTION_STATUS.ACCEPTED) {
      return res.status(400).json({
        error: 'Only accepted connections can be disconnected',
      });
    }

    await dbQuery(`DELETE FROM connections WHERE connection_id = ?`, [
      connection_id,
    ]);

    await decrementConnectionCount(user_id);

    try {
      const logId = 'LOG' + Date.now();
      await dbQuery(
        `INSERT INTO connections_log 
          (log_id, connection_id, sender_id, receiver_id, status, 
           action, action_by, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, 'DISCONNECT', ?, NOW(), ?)`,
        [logId, connection_id, c.sender_id, c.receiver_id, CONNECTION_STATUS.REJECTED, user_id, user_id]
      );
    } catch (logErr) {
      console.error('❌ Log error:', logErr);
    }

    const otherUserId = c.sender_id === user_id ? c.receiver_id : c.sender_id;
    const otherSocket = onlineUsers.get(otherUserId);
    if (otherSocket) {
      io.to(otherSocket).emit('connection_disconnected', {
        connection_id,
        disconnected_by: user_id,
      });
    }

    const limitCheck = await checkConnectionLimit(user_id);
    const senderSocketId = onlineUsers.get(user_id);
    if (senderSocketId) {
      io.to(senderSocketId).emit('connection_usage_update', {
        daily_count: limitCheck.dailyCount,
        daily_limit: limitCheck.dailyLimit,
        monthly_count: limitCheck.monthlyCount,
        monthly_limit: limitCheck.monthlyLimit,
        no_plan: limitCheck.no_plan || false,
      });
    }

    return res.json({
      success: true,
      message: 'Disconnected successfully',
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/keshava/connection/status/:user_id', authMiddleware, async (req, res) => {
  try {
    const my_id = req.user.user_id;
    const { user_id } = req.params;

    const conn = await dbQuery(
      `SELECT * FROM connections 
       WHERE (sender_id = ? AND receiver_id = ?) 
          OR (sender_id = ? AND receiver_id = ?) LIMIT 1`,
      [my_id, user_id, user_id, my_id]
    );
    if (conn.length === 0) return res.json({ success: true, status: 'none' });

    return res.json({
      success: true,
      status: conn[0].status,
      connection: conn[0],
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post(
  '/keshava/chat/send',
  authMiddleware,
  requireVerified,
  async (req, res) => {
    try {
      const { receiver_id, message, message_type = 'text', file_url = null } = req.body;
      const sender_id = req.user.user_id;

      if (!receiver_id || !message) {
        return res
          .status(400)
          .json({ error: 'receiver_id and message required' });
      }

      const limitCheck = await checkMessageLimit(sender_id);
      if (!limitCheck.allowed) {
        return res.status(429).json({
          error: limitCheck.reason,
          limit_reached: true,
          no_plan: limitCheck.no_plan || false,
          daily_count: limitCheck.dailyCount,
          daily_limit: limitCheck.dailyLimit,
          monthly_count: limitCheck.monthlyCount,
          monthly_limit: limitCheck.monthlyLimit,
        });
      }

      const roleCheck = await canUsersInteract(sender_id, receiver_id);
      if (!roleCheck.allowed) {
        return res
          .status(403)
          .json({ error: roleCheck.reason, restriction: 'role_based' });
      }

      const blockCheck = await checkBlockBetween(sender_id, receiver_id);
      if (blockCheck.blocked) {
        return res
          .status(403)
          .json({ error: 'Cannot send. User is blocked.' });
      }

      const conn = await dbQuery(
        `SELECT * FROM connections 
         WHERE ((sender_id = ? AND receiver_id = ?) 
            OR (sender_id = ? AND receiver_id = ?)) AND status = ? LIMIT 1`,
        [sender_id, receiver_id, receiver_id, sender_id, CONNECTION_STATUS.ACCEPTED]
      );
      if (conn.length === 0) {
        return res
          .status(403)
          .json({ error: 'You must be connected to send messages' });
      }

      const messageId = 'MSG' + Date.now();

      await dbQuery(
        `INSERT INTO chat_messages 
          (message_id, sender_id, receiver_id, message, message_type, 
           file_url, is_read, status, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, '0', ?, NOW(), ?)`,
        [messageId, sender_id, receiver_id, message, message_type, file_url, MESSAGE_STATUS.SENT, sender_id]
      );

      await incrementMessageCount(sender_id);

      const messageData = {
        message_id: messageId,
        sender_id,
        receiver_id,
        message,
        message_type,
        file_url,
        is_read: '0',
        status: MESSAGE_STATUS.SENT,
        created_at: new Date().toISOString(),
      };

      const receiverSocketId = onlineUsers.get(receiver_id);
      if (receiverSocketId) {
        io.to(receiverSocketId).emit('new_message', messageData);
      }

      return res.json({
        success: true,
        message: 'Message sent successfully',
        message_id: messageId,
        data: messageData,
      });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }
);

app.get('/keshava/chat/history/:user_id', authMiddleware, async (req, res) => {
  try {
    const my_id = req.user.user_id;
    const { user_id } = req.params;

    const roleCheck = await canUsersInteract(my_id, user_id);
    if (!roleCheck.allowed) {
      return res.status(403).json({
        error: roleCheck.reason,
        restriction: 'role_based',
        messages: [],
      });
    }

    const messages = await dbQuery(
      `SELECT * FROM chat_messages 
       WHERE (
         (sender_id = ? AND receiver_id = ? AND deleted_for_sender = '0')
         OR
         (sender_id = ? AND receiver_id = ? AND deleted_for_receiver = '0')
       )
       ORDER BY id ASC LIMIT 200`,
      [my_id, user_id, user_id, my_id]
    );

    await dbQuery(
      `UPDATE chat_messages 
       SET is_read = '1', status = ?, updated_at = NOW(), updated_by = ?
       WHERE receiver_id = ? AND sender_id = ? AND is_read = '0'`,
      [MESSAGE_STATUS.READ, my_id, my_id, user_id]
    );

    return res.json({ success: true, messages });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/keshava/chat/list', authMiddleware, async (req, res) => {
  try {
    const my_id = req.user.user_id;

    const query = `
      SELECT cm.*,
        CASE WHEN cm.sender_id = ? THEN cm.receiver_id ELSE cm.sender_id END as other_user_id,
        u.name as other_user_name,
        u.profile_photo as other_user_photo,
        u.role_id as other_user_role_id,
        r.role_name as other_user_role
      FROM chat_messages cm
      LEFT JOIN users u 
        ON u.user_id COLLATE utf8mb4_general_ci = 
           (CASE WHEN cm.sender_id = ? THEN cm.receiver_id ELSE cm.sender_id END) COLLATE utf8mb4_general_ci
      LEFT JOIN role_master r 
        ON u.role_id COLLATE utf8mb4_general_ci = r.role_id COLLATE utf8mb4_general_ci
      WHERE cm.id IN (
        SELECT MAX(id) FROM chat_messages
        WHERE sender_id = ? OR receiver_id = ?
        GROUP BY CASE WHEN sender_id = ? THEN receiver_id ELSE sender_id END
      )
      ORDER BY cm.id DESC
    `;
    const chats = await dbQuery(query, [my_id, my_id, my_id, my_id, my_id]);

    const unread = await dbQuery(
      `SELECT sender_id, COUNT(*) as count 
       FROM chat_messages WHERE receiver_id = ? AND is_read = '0' 
       GROUP BY sender_id`,
      [my_id]
    );

    const unreadMap = {};
    unread.forEach((u) => {
      unreadMap[u.sender_id] = u.count;
    });

    const chatList = chats.map((c) => ({
      message_id: c.message_id,
      user_id: c.other_user_id,
      name: c.other_user_name || 'Unknown',
      avatar: toFullUrl(req, c.other_user_photo) || 'https://via.placeholder.com/100',
      role: c.other_user_role || 'Professional',
      role_id: c.other_user_role_id,
      is_investor: c.other_user_role_id === INVESTOR_ROLE_ID,
      last_message: c.message,
      time: c.created_at,
      unread: unreadMap[c.other_user_id] || 0,
      is_read: c.is_read,
    }));

    return res.json({ success: true, chats: chatList });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post('/keshava/chat/mark-read', authMiddleware, async (req, res) => {
  try {
    const { sender_id } = req.body;
    const receiver_id = req.user.user_id;
    if (!sender_id)
      return res.status(400).json({ error: 'sender_id required' });

    await dbQuery(
      `UPDATE chat_messages 
       SET is_read = '1', status = ?, updated_at = NOW(), updated_by = ?
       WHERE receiver_id = ? AND sender_id = ? AND is_read = '0'`,
      [MESSAGE_STATUS.READ, receiver_id, receiver_id, sender_id]
    );
    return res.json({ success: true, message: 'Marked as read' });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/keshava/chat/unread-count', authMiddleware, async (req, res) => {
  try {
    const my_id = req.user.user_id;
    const result = await dbQuery(
      `SELECT COUNT(*) as count FROM chat_messages 
       WHERE receiver_id = ? AND is_read = '0'`,
      [my_id]
    );
    return res.json({ success: true, count: result[0].count || 0 });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/keshava/online-users', authMiddleware, async (req, res) => {
  try {
    const my_id = req.user.user_id;
    const rows = await dbQuery(
      `SELECT sender_id, receiver_id FROM connections 
       WHERE (sender_id = ? OR receiver_id = ?) AND status = ?`,
      [my_id, my_id, CONNECTION_STATUS.BLOCKED]
    );
    const hidden = new Set();
    rows.forEach((r) => {
      const other = r.sender_id === my_id ? r.receiver_id : r.sender_id;
      hidden.add(other);
    });

    const onlineIds = Array.from(onlineUsers.keys()).filter(
      (id) => id !== my_id && !hidden.has(id)
    );
    return res.json({ success: true, onlineUsers: onlineIds });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post('/keshava/chat/clear', authMiddleware, async (req, res) => {
  try {
    const my_id = req.user.user_id;
    const { user_id } = req.body;
    if (!user_id) return res.status(400).json({ error: 'user_id required' });

    await dbQuery(
      `UPDATE chat_messages 
       SET deleted_for_sender = '1', updated_at = NOW(), updated_by = ?
       WHERE sender_id = ? AND receiver_id = ?`,
      [my_id, my_id, user_id]
    );

    await dbQuery(
      `UPDATE chat_messages 
       SET deleted_for_receiver = '1', updated_at = NOW(), updated_by = ?
       WHERE sender_id = ? AND receiver_id = ?`,
      [my_id, user_id, my_id]
    );

    return res.json({ success: true, message: 'Chat cleared for you only' });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post('/keshava/user/block', authMiddleware, async (req, res) => {
  try {
    const my_id = req.user.user_id;
    const { user_id } = req.body;

    if (!user_id) return res.status(400).json({ error: 'user_id required' });
    if (my_id === user_id)
      return res.status(400).json({ error: 'Cannot block yourself' });

    const existingBlock = await dbQuery(
      `SELECT * FROM connections 
       WHERE ((sender_id = ? AND receiver_id = ?) 
          OR (sender_id = ? AND receiver_id = ?))
         AND status = ?
       LIMIT 1`,
      [my_id, user_id, user_id, my_id, CONNECTION_STATUS.BLOCKED]
    );

    let connId;

    if (existingBlock.length > 0) {
      await dbQuery(
        `UPDATE connections 
         SET blocked_by = ?, updated_at = NOW(), updated_by = ?
         WHERE id = ?`,
        [my_id, my_id, existingBlock[0].id]
      );
      connId = existingBlock[0].connection_id;
    } else {
      const existing = await dbQuery(
        `SELECT * FROM connections 
         WHERE (sender_id = ? AND receiver_id = ?) 
            OR (sender_id = ? AND receiver_id = ?)
         LIMIT 1`,
        [my_id, user_id, user_id, my_id]
      );

      if (existing.length > 0) {
        await dbQuery(
          `UPDATE connections 
           SET status = ?, blocked_by = ?, updated_at = NOW(), updated_by = ?
           WHERE id = ?`,
          [CONNECTION_STATUS.BLOCKED, my_id, my_id, existing[0].id]
        );
        connId = existing[0].connection_id;
      } else {
        const connectionId = 'CONN' + Date.now();
        await dbQuery(
          `INSERT INTO connections 
            (connection_id, sender_id, receiver_id, message, status, 
             blocked_by, created_at, created_by)
           VALUES (?, ?, ?, 'Blocked', ?, ?, NOW(), ?)`,
          [connectionId, my_id, user_id, CONNECTION_STATUS.BLOCKED, my_id, my_id]
        );
        connId = connectionId;
      }
    }

    try {
      const logId = 'LOG' + Date.now();
      await dbQuery(
        `INSERT INTO connections_log 
          (log_id, connection_id, sender_id, receiver_id, status, 
           blocked_by, action, action_by, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, 'BLOCK', ?, NOW(), ?)`,
        [logId, connId, my_id, user_id, CONNECTION_STATUS.BLOCKED, my_id, my_id, my_id]
      );
    } catch (logErr) {
      console.error('❌ Log error:', logErr);
    }

    const mySocket = onlineUsers.get(my_id);
    const theirSocket = onlineUsers.get(user_id);

    if (mySocket) {
      io.to(mySocket).emit('user_blocked', {
        by_user: my_id,
        blocked_user: user_id,
        i_blocked: true,
      });
    }
    if (theirSocket) {
      io.to(theirSocket).emit('user_blocked', {
        by_user: my_id,
        blocked_user: user_id,
        i_blocked: false,
      });
    }

    return res.json({ success: true, message: 'User blocked successfully' });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post('/keshava/user/unblock', authMiddleware, async (req, res) => {
  try {
    const my_id = req.user.user_id;
    const { user_id } = req.body;
    if (!user_id) return res.status(400).json({ error: 'user_id required' });

    const blockEntry = await dbQuery(
      `SELECT * FROM connections 
       WHERE ((sender_id = ? AND receiver_id = ?) 
          OR (sender_id = ? AND receiver_id = ?))
         AND status = ?
         AND blocked_by = ?
       LIMIT 1`,
      [my_id, user_id, user_id, my_id, CONNECTION_STATUS.BLOCKED, my_id]
    );

    if (blockEntry.length === 0) {
      return res.status(403).json({
        error: 'You did not block this user. Only the blocker can unblock.',
      });
    }

    const conn = blockEntry[0];

    await dbQuery(
      `UPDATE connections 
       SET status = ?, blocked_by = NULL, updated_at = NOW(), updated_by = ?
       WHERE id = ?`,
      [CONNECTION_STATUS.ACCEPTED, my_id, conn.id]
    );

    try {
      const logId = 'LOG' + Date.now();
      await dbQuery(
        `INSERT INTO connections_log 
          (log_id, connection_id, sender_id, receiver_id, status, 
           blocked_by, action, action_by, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, 'UNBLOCK', ?, NOW(), ?)`,
        [logId, conn.connection_id, conn.sender_id, conn.receiver_id, CONNECTION_STATUS.ACCEPTED, conn.blocked_by, my_id, my_id]
      );
    } catch (logErr) {
      console.error('❌ Log error:', logErr);
    }

    const mySocket = onlineUsers.get(my_id);
    const theirSocket = onlineUsers.get(user_id);

    if (mySocket) {
      io.to(mySocket).emit('user_unblocked', {
        by_user: my_id,
        unblocked_user: user_id,
      });
    }
    if (theirSocket) {
      io.to(theirSocket).emit('user_unblocked', {
        by_user: my_id,
        unblocked_user: user_id,
      });
    }

    return res.json({
      success: true,
      message: 'User unblocked successfully',
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post('/keshava/user/report', authMiddleware, async (req, res) => {
  try {
    const my_id = req.user.user_id;
    const { user_id, reason, description } = req.body;
    if (!user_id || !reason) {
      return res.status(400).json({ error: 'user_id and reason required' });
    }

    const reportId = 'RPT' + Date.now();
    await dbQuery(
      `INSERT INTO user_reports 
        (report_id, reporter_id, reported_user_id, reason, description, 
         status, created_at, created_by)
       VALUES (?, ?, ?, ?, ?, '1', NOW(), ?)`,
      [reportId, my_id, user_id, reason, description || '', my_id]
    );

    return res.json({
      success: true,
      message: 'Report submitted successfully',
      report_id: reportId,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/keshava/user/block-status/:user_id', authMiddleware, async (req, res) => {
  try {
    const my_id = req.user.user_id;
    const { user_id } = req.params;

    const iBlocked = await dbQuery(
      `SELECT * FROM connections 
       WHERE ((sender_id = ? AND receiver_id = ?) 
          OR (sender_id = ? AND receiver_id = ?))
         AND status = ? AND blocked_by = ? LIMIT 1`,
      [my_id, user_id, user_id, my_id, CONNECTION_STATUS.BLOCKED, my_id]
    );

    const theyBlocked = await dbQuery(
      `SELECT * FROM connections 
       WHERE ((sender_id = ? AND receiver_id = ?) 
          OR (sender_id = ? AND receiver_id = ?))
         AND status = ? AND blocked_by = ? LIMIT 1`,
      [my_id, user_id, user_id, my_id, CONNECTION_STATUS.BLOCKED, user_id]
    );

    return res.json({
      success: true,
      i_blocked: iBlocked.length > 0,
      they_blocked_me: theyBlocked.length > 0,
      is_blocked: iBlocked.length > 0,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/keshava/message-usage', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const limitCheck = await checkMessageLimit(userId);

    return res.json({
      success: true,
      usage: {
        daily_count: limitCheck.dailyCount || 0,
        daily_limit: limitCheck.dailyLimit || 0,
        monthly_count: limitCheck.monthlyCount || 0,
        monthly_limit: limitCheck.monthlyLimit || 0,
        daily_remaining:
          limitCheck.dailyLimit > 0
            ? Math.max(0, limitCheck.dailyLimit - limitCheck.dailyCount)
            : -1,
        monthly_remaining:
          limitCheck.monthlyLimit > 0
            ? Math.max(0, limitCheck.monthlyLimit - limitCheck.monthlyCount)
            : -1,
        plan_id: limitCheck.planId || null,
        plan_name: limitCheck.planName || null,
        no_plan: limitCheck.no_plan || false,
      },
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/keshava/connection-usage', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const limitCheck = await checkConnectionLimit(userId);

    return res.json({
      success: true,
      usage: {
        daily_count: limitCheck.dailyCount || 0,
        daily_limit: limitCheck.dailyLimit || 0,
        monthly_count: limitCheck.monthlyCount || 0,
        monthly_limit: limitCheck.monthlyLimit || 0,
        daily_remaining:
          limitCheck.dailyLimit > 0
            ? Math.max(0, limitCheck.dailyLimit - limitCheck.dailyCount)
            : -1,
        monthly_remaining:
          limitCheck.monthlyLimit > 0
            ? Math.max(0, limitCheck.monthlyLimit - limitCheck.monthlyCount)
            : -1,
        plan_id: limitCheck.planId || null,
        plan_name: limitCheck.planName || null,
        no_plan: limitCheck.no_plan || false,
      },
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/keshava/admin/connection-logs', async (req, res) => {
  try {
    const { user_id, action, limit = 100 } = req.query;

    let query = `SELECT * FROM connections_log WHERE 1=1`;
    const params = [];

    if (user_id) {
      query += ` AND (sender_id = ? OR receiver_id = ?)`;
      params.push(user_id, user_id);
    }
    if (action) {
      query += ` AND action = ?`;
      params.push(action);
    }

    query += ` ORDER BY id DESC LIMIT ?`;
    params.push(parseInt(limit) || 100);

    const logs = await dbQuery(query, params);
    return res.json({ success: true, count: logs.length, logs });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/keshava/referral/info', authMiddleware, async (req, res) => {
  try {
    const user_id = req.user.user_id;
    const userResult = await dbQuery(
      `SELECT referral_code, name FROM users WHERE user_id = ? LIMIT 1`,
      [user_id]
    );
    if (userResult.length === 0)
      return res.status(404).json({ error: 'User not found' });

    let referralCode = userResult[0].referral_code;
    if (!referralCode) {
      referralCode = generateReferralCode(userResult[0].name || 'USER');
      await dbQuery(
        `UPDATE users SET referral_code = ?, updated_at = NOW(), updated_by = ?
         WHERE user_id = ?`,
        [referralCode, user_id, user_id]
      );
    }

    const wallet = await getOrCreateWallet(user_id);

    const referralCount = await dbQuery(
      `SELECT COUNT(*) as count FROM referrals WHERE referrer_id = ?`,
      [user_id]
    );

    return res.json({
      success: true,
      referral_code: referralCode,
      wallet: {
        total_earned: wallet.total_earned,
        total_withdrawn: wallet.total_withdrawn,
        balance: wallet.balance,
      },
      total_referrals: referralCount[0]?.count || 0,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/keshava/referral/list', authMiddleware, async (req, res) => {
  try {
    const user_id = req.user.user_id;
    const referrals = await dbQuery(
      `SELECT r.*, u.name as referred_name, u.email as referred_email,
        u.profile_photo as referred_photo
       FROM referrals r
       LEFT JOIN users u 
         ON r.referred_user_id COLLATE utf8mb4_general_ci = u.user_id COLLATE utf8mb4_general_ci
       WHERE r.referrer_id = ? ORDER BY r.id DESC`,
      [user_id]
    );
    const referralsWithUrls = referrals.map((r) => ({
      ...r,
      referred_photo: toFullUrl(req, r.referred_photo),
    }));
    return res.json({
      success: true,
      count: referralsWithUrls.length,
      referrals: referralsWithUrls,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/keshava/wallet/transactions', authMiddleware, async (req, res) => {
  try {
    const user_id = req.user.user_id;
    const transactions = await dbQuery(
      `SELECT * FROM wallet_transactions WHERE user_id = ? ORDER BY id DESC LIMIT 50`,
      [user_id]
    );
    return res.json({
      success: true,
      count: transactions.length,
      transactions,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/keshava/wallet/balance', authMiddleware, async (req, res) => {
  try {
    const user_id = req.user.user_id;
    const wallet = await getOrCreateWallet(user_id);

    return res.json({
      success: true,
      wallet: {
        wallet_id: wallet.wallet_id,
        total_earned: wallet.total_earned,
        total_withdrawn: wallet.total_withdrawn,
        balance: wallet.balance,
        status: wallet.status,
      },
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post(
  '/keshava/subscription/purchase-with-wallet',
  authMiddleware,
  requireVerified,
  async (req, res) => {
    try {
      const user_id = req.user.user_id;
      const { plan_id } = req.body;

      if (!plan_id) {
        return res.status(400).json({ error: 'plan_id is required' });
      }

      const planResult = await dbQuery(
        `SELECT * FROM subscription_plans WHERE plan_id = ? AND status = ? LIMIT 1`,
        [plan_id, MASTER_STATUS.ACTIVE]
      );
      if (planResult.length === 0) {
        return res.status(404).json({ error: 'Plan not found or inactive' });
      }
      const plan = planResult[0];
      const planAmount = parseFloat(plan.amount) || 0;

      const wallet = await getOrCreateWallet(user_id);

      if (wallet.balance < planAmount) {
        return res.status(400).json({
          error: `Insufficient wallet balance. Available: ₹${wallet.balance}, Required: ₹${planAmount}`,
          wallet_balance: wallet.balance,
          required: planAmount,
          shortfall: Math.max(0, planAmount - wallet.balance),
        });
      }

      await dbQuery(
        `UPDATE subscriptions SET status = ?, updated_at = NOW(), updated_by = ?
         WHERE user_id = ? AND status = ?`,
        [SUBSCRIPTION_STATUS.EXPIRED, user_id, user_id, SUBSCRIPTION_STATUS.ACTIVE]
      );

      const subscriptionId = 'SUB' + Date.now();
      const startDate = new Date();
      const endDate = new Date();
      endDate.setDate(endDate.getDate() + (parseInt(plan.duration_days) || 30));

      await dbQuery(
        `INSERT INTO subscriptions 
          (subscription_id, user_id, plan_id, plan_name, amount, start_date, end_date, 
           payment_id, status, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?)`,
        [
          subscriptionId, user_id, plan.plan_id, plan.plan_name, plan.amount,
          startDate.toISOString().split('T')[0],
          endDate.toISOString().split('T')[0],
          'WALLET_' + Date.now(),
          SUBSCRIPTION_STATUS.ACTIVE,
          user_id,
        ]
      );

      const newTotalWithdrawn = wallet.total_withdrawn + planAmount;
      await dbQuery(
        `UPDATE wallet SET total_withdrawn = ?, updated_at = NOW(), updated_by = ?
         WHERE user_id = ?`,
        [newTotalWithdrawn, user_id, user_id]
      );

      const txnId = 'TXN' + Date.now();
      await dbQuery(
        `INSERT INTO wallet_transactions 
          (transaction_id, user_id, type, amount, description, status, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, NOW(), ?)`,
        [
          txnId, user_id, TRANSACTION_TYPE.SUBSCRIPTION_PURCHASE, planAmount,
          `Subscription purchased: ${plan.plan_name} (Wallet)`,
          TRANSACTION_STATUS.COMPLETED, user_id,
        ]
      );

      const userSocketId = onlineUsers.get(user_id);
      if (userSocketId) {
        const msgLimit = await checkMessageLimit(user_id);
        const connLimit = await checkConnectionLimit(user_id);

        io.to(userSocketId).emit('message_usage_update', {
          daily_count: msgLimit.dailyCount,
          daily_limit: msgLimit.dailyLimit,
          monthly_count: msgLimit.monthlyCount,
          monthly_limit: msgLimit.monthlyLimit,
          no_plan: false,
        });

        io.to(userSocketId).emit('connection_usage_update', {
          daily_count: connLimit.dailyCount,
          daily_limit: connLimit.dailyLimit,
          monthly_count: connLimit.monthlyCount,
          monthly_limit: connLimit.monthlyLimit,
          no_plan: false,
        });

        io.to(userSocketId).emit('wallet_updated', {
          balance: wallet.balance - planAmount,
          total_earned: wallet.total_earned,
          total_withdrawn: newTotalWithdrawn,
        });
      }

      return res.json({
        success: true,
        message: 'Subscription activated using wallet balance',
        subscription_id: subscriptionId,
        payment_method: 'WALLET',
        amount_paid: planAmount,
        new_wallet_balance: wallet.balance - planAmount,
        plan: {
          name: plan.plan_name,
          amount: plan.amount,
          duration: plan.duration_days,
          start_date: startDate.toISOString().split('T')[0],
          end_date: endDate.toISOString().split('T')[0],
          msg_limit_per_day: parseInt(plan.msg_limit_per_day) || 0,
          msg_limit_per_month: parseInt(plan.msg_limit_per_month) || 0,
          conn_limit_per_day: parseInt(plan.conn_limit_per_day) || 0,
          conn_limit_per_month: parseInt(plan.conn_limit_per_month) || 0,
        },
      });
    } catch (error) {
      console.error('❌ Wallet purchase error:', error);
      return res.status(500).json({ error: error.message });
    }
  }
);

app.post(
  '/keshava/wallet/topup-razorpay',
  authMiddleware,
  requireVerified,
  async (req, res) => {
    try {
      const user_id = req.user.user_id;
      const { amount, razorpay_payment_id } = req.body;

      if (!amount || parseFloat(amount) <= 0) {
        return res.status(400).json({ error: 'Valid amount is required' });
      }
      if (!razorpay_payment_id) {
        return res.status(400).json({ error: 'razorpay_payment_id required' });
      }

      const topupAmount = parseFloat(amount);

      const wallet = await getOrCreateWallet(user_id);
      const newTotalEarned = wallet.total_earned + topupAmount;

      await dbQuery(
        `UPDATE wallet SET total_earned = ?, updated_at = NOW(), updated_by = ?
         WHERE user_id = ?`,
        [newTotalEarned, user_id, user_id]
      );

      const txnId = 'TXN' + Date.now();
      await dbQuery(
        `INSERT INTO wallet_transactions 
          (transaction_id, user_id, type, amount, description, status, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, NOW(), ?)`,
        [
          txnId, user_id, TRANSACTION_TYPE.TOPUP, topupAmount,
          `Wallet top-up via Razorpay (${razorpay_payment_id})`,
          TRANSACTION_STATUS.COMPLETED, user_id,
        ]
      );

      const userSocketId = onlineUsers.get(user_id);
      if (userSocketId) {
        io.to(userSocketId).emit('wallet_updated', {
          balance: wallet.balance + topupAmount,
          total_earned: newTotalEarned,
          total_withdrawn: wallet.total_withdrawn,
        });
      }

      return res.json({
        success: true,
        message: 'Wallet topped up successfully',
        new_balance: wallet.balance + topupAmount,
        amount_added: topupAmount,
      });
    } catch (error) {
      console.error('❌ Razorpay topup error:', error);
      return res.status(500).json({ error: error.message });
    }
  }
);

app.get('/keshava/referral/validate/:code', async (req, res) => {
  try {
    const { code } = req.params;
    if (!code)
      return res
        .status(400)
        .json({ success: false, valid: false, error: 'Referral code required' });

    const result = await dbQuery(
      `SELECT user_id, name FROM users WHERE referral_code = ? LIMIT 1`,
      [code.trim().toUpperCase()]
    );
    if (result.length === 0) {
      return res.json({
        success: true,
        valid: false,
        error: 'Invalid referral code',
      });
    }
    return res.json({
      success: true,
      valid: true,
      referrer: { user_id: result[0].user_id, name: result[0].name },
      message: `Referred by ${result[0].name}`,
    });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, valid: false, error: error.message });
  }
});

app.get('/keshava/referral-reward', async (req, res) => {
  try {
    const result = await dbQuery(
      `SELECT reward_id, reward_code, reward_amount, reward_name,
              share_message_template, share_append_message, share_title
       FROM referral_rewards WHERE status = ? ORDER BY id ASC LIMIT 1`,
      [MASTER_STATUS.ACTIVE]
    );
    if (result.length === 0) {
      return res.json({
        success: true,
        reward: {
          reward_amount: 50,
          reward_name: 'Default Reward',
          share_message_template: null,
          share_append_message: null,
          share_title: 'Join Market Connect',
        },
      });
    }
    return res.json({ success: true, reward: result[0] });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/keshava/referral-rewards', async (req, res) => {
  try {
    const rewards = await dbQuery(
      `SELECT reward_id, reward_code, reward_amount, reward_name,
              share_message_template, share_append_message, share_title
       FROM referral_rewards WHERE status = ? 
       ORDER BY CAST(reward_amount AS UNSIGNED) ASC`,
      [MASTER_STATUS.ACTIVE]
    );
    if (rewards.length === 0) {
      return res.json({
        success: true,
        rewards: [
          {
            reward_id: 'RW_DEFAULT',
            reward_code: 'DEFAULT',
            reward_amount: '50',
            reward_name: 'Standard Referral Reward',
            share_message_template: null,
            share_append_message: null,
            share_title: 'Join Market Connect',
          },
        ],
      });
    }
    return res.json({ success: true, count: rewards.length, rewards });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/keshava/subscription-plans', async (req, res) => {
  try {
    const { role_id } = req.query;
    const plans = await dbQuery(
      `SELECT plan_id, plan_name, plan_for_role, amount, duration_days, features,
              msg_limit_per_day, msg_limit_per_month,
              conn_limit_per_day, conn_limit_per_month
       FROM subscription_plans WHERE status = ? ORDER BY CAST(amount AS UNSIGNED) ASC`,
      [MASTER_STATUS.ACTIVE]
    );

    let filteredPlans = plans;
    if (role_id) {
      filteredPlans = plans.filter((p) => {
        try {
          const roles = JSON.parse(p.plan_for_role || '[]');
          return roles.includes(role_id);
        } catch (e) {
          return false;
        }
      });
    }

    const formattedPlans = filteredPlans.map((p) => ({
      plan_id: p.plan_id,
      plan_name: p.plan_name,
      plan_for_role: p.plan_for_role,
      amount: parseFloat(p.amount) || 0,
      duration_days: parseInt(p.duration_days) || 30,
      features: p.features
        ? p.features.split(',').map((f) => f.trim())
        : [],
      msg_limit_per_day: parseInt(p.msg_limit_per_day) || 0,
      msg_limit_per_month: parseInt(p.msg_limit_per_month) || 0,
      conn_limit_per_day: parseInt(p.conn_limit_per_day) || 0,
      conn_limit_per_month: parseInt(p.conn_limit_per_month) || 0,
    }));

    return res.json({
      success: true,
      count: formattedPlans.length,
      plans: formattedPlans,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/keshava/my-subscription', authMiddleware, async (req, res) => {
  try {
    const user_id = req.user.user_id;
    const result = await dbQuery(
      `SELECT * FROM subscriptions WHERE user_id = ? AND status = ? ORDER BY id DESC LIMIT 1`,
      [user_id, SUBSCRIPTION_STATUS.ACTIVE]
    );
    if (result.length === 0) {
      return res.json({
        success: true,
        has_subscription: false,
        subscription: null,
      });
    }
    return res.json({
      success: true,
      has_subscription: true,
      subscription: result[0],
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post(
  '/keshava/create-subscription',
  authMiddleware,
  requireVerified,
  async (req, res) => {
    try {
      const user_id = req.user.user_id;
      const { plan_id, payment_id } = req.body;
      if (!plan_id) return res.status(400).json({ error: 'plan_id required' });

      const planResult = await dbQuery(
        `SELECT * FROM subscription_plans WHERE plan_id = ? LIMIT 1`,
        [plan_id]
      );
      if (planResult.length === 0)
        return res.status(404).json({ error: 'Plan not found' });
      const plan = planResult[0];

      await dbQuery(
        `UPDATE subscriptions SET status = ?, updated_at = NOW(), updated_by = ?
         WHERE user_id = ? AND status = ?`,
        [SUBSCRIPTION_STATUS.EXPIRED, user_id, user_id, SUBSCRIPTION_STATUS.ACTIVE]
      );

      const subscriptionId = 'SUB' + Date.now();
      const startDate = new Date();
      const endDate = new Date();
      endDate.setDate(endDate.getDate() + (parseInt(plan.duration_days) || 30));

      await dbQuery(
        `INSERT INTO subscriptions 
          (subscription_id, user_id, plan_id, plan_name, amount, start_date, end_date, 
           payment_id, status, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?)`,
        [
          subscriptionId, user_id, plan.plan_id, plan.plan_name, plan.amount,
          startDate.toISOString().split('T')[0],
          endDate.toISOString().split('T')[0],
          payment_id || 'RAZORPAY_' + Date.now(),
          SUBSCRIPTION_STATUS.ACTIVE,
          user_id,
        ]
      );

      const userSocketId = onlineUsers.get(user_id);
      if (userSocketId) {
        const msgLimit = await checkMessageLimit(user_id);
        const connLimit = await checkConnectionLimit(user_id);

        io.to(userSocketId).emit('message_usage_update', {
          daily_count: msgLimit.dailyCount,
          daily_limit: msgLimit.dailyLimit,
          monthly_count: msgLimit.monthlyCount,
          monthly_limit: msgLimit.monthlyLimit,
          no_plan: false,
        });

        io.to(userSocketId).emit('connection_usage_update', {
          daily_count: connLimit.dailyCount,
          daily_limit: connLimit.dailyLimit,
          monthly_count: connLimit.monthlyCount,
          monthly_limit: connLimit.monthlyLimit,
          no_plan: false,
        });
      }

      return res.json({
        success: true,
        message: 'Subscription activated successfully',
        subscription_id: subscriptionId,
        plan: {
          name: plan.plan_name,
          amount: plan.amount,
          duration: plan.duration_days,
          start_date: startDate.toISOString().split('T')[0],
          end_date: endDate.toISOString().split('T')[0],
          msg_limit_per_day: parseInt(plan.msg_limit_per_day) || 0,
          msg_limit_per_month: parseInt(plan.msg_limit_per_month) || 0,
          conn_limit_per_day: parseInt(plan.conn_limit_per_day) || 0,
          conn_limit_per_month: parseInt(plan.conn_limit_per_month) || 0,
        },
      });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }
);

app.get('/keshava/announcements', async (req, res) => {
  try {
    const { type, priority } = req.query;
    let query = `
      SELECT id, announcement_id, type, text, title, img_url, priority,
        start_date, end_date, status, created_at
      FROM announcements WHERE status = ?
    `;
    const params = [ANNOUNCEMENT_STATUS.ACTIVE];
    if (type) {
      query += ` AND type = ?`;
      params.push(type);
    }
    if (priority) {
      query += ` AND priority = ?`;
      params.push(priority);
    }
    query += ` ORDER BY FIELD(priority, '1', '2', '3'), id DESC LIMIT 20`;

    const announcements = await dbQuery(query, params);

    const announcementsWithUrls = announcements.map((a) => ({
      ...a,
      img_url: a.img_url ? toFullUrl(req, a.img_url) : null,
    }));

    return res.json({
      success: true,
      count: announcementsWithUrls.length,
      announcements: announcementsWithUrls,
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/keshava/static-pages', async (req, res) => {
  try {
    const pages = await dbQuery(
      `SELECT id, page_menu, media, content, status, created_at, updated_at
       FROM app_static_page 
       WHERE status = '1' OR status IS NULL
       ORDER BY id ASC`
    );
    return res.json({ success: true, count: pages.length, pages });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/keshava/about-us', async (req, res) => {
  try {
    const page = await fetchStaticPageById(1, 'About Us');
    if (!page) {
      return res
        .status(404)
        .json({ success: false, error: 'About Us page not found' });
    }
    return res.json({ success: true, page });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/keshava/privacy-policy', async (req, res) => {
  try {
    const page = await fetchStaticPageById(2, 'Privacy Policy');
    if (!page) {
      return res
        .status(404)
        .json({ success: false, error: 'Privacy Policy page not found' });
    }
    return res.json({ success: true, page });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/keshava/terms-conditions', async (req, res) => {
  try {
    const page = await fetchStaticPageById(3, 'Terms and Conditions');
    if (!page) {
      return res
        .status(404)
        .json({ success: false, error: 'Terms page not found' });
    }
    return res.json({ success: true, page });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/keshava/verified-by-market-connect', async (req, res) => {
  try {
    const page = await fetchStaticPageById(4, 'Verified by Market Connect');
    if (!page) {
      return res.status(404).json({
        success: false,
        error: 'Verified by Market Connect page not found',
      });
    }
    return res.json({ success: true, page });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/keshava/static-page/:slug', async (req, res) => {
  try {
    const { slug } = req.params;
    const results = await dbQuery(
      `SELECT id, page_menu, media, content, status, created_at, updated_at
       FROM app_static_page 
       WHERE (page_menu = ? OR REPLACE(LOWER(page_menu), ' ', '-') = ?)
       LIMIT 1`,
      [slug, slug.toLowerCase()]
    );

    if (results.length === 0) {
      return res.status(404).json({ success: false, error: 'Page not found' });
    }

    const row = results[0];
    return res.json({
      success: true,
      page: {
        ...row,
        page_menu:
          row.page_menu && String(row.page_menu).trim()
            ? row.page_menu
            : 'Page',
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/keshava/faqs', async (req, res) => {
  try {
    const { search } = req.query;

    let query = `
      SELECT id, faq_id, question, answer, display_order, status, 
             created_at, updated_at
      FROM faq_master 
      WHERE status = '1'
    `;
    const params = [];

    if (search && search.trim()) {
      query += ` AND (question LIKE ? OR answer LIKE ?)`;
      const term = `%${search.trim()}%`;
      params.push(term, term);
    }

    query += ` ORDER BY CAST(display_order AS UNSIGNED) ASC, id ASC`;

    const faqs = await dbQuery(query, params);

    return res.json({ success: true, count: faqs.length, faqs });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/keshava/faq/:faq_id', async (req, res) => {
  try {
    const { faq_id } = req.params;
    const results = await dbQuery(
      `SELECT id, faq_id, question, answer, display_order, status
       FROM faq_master 
       WHERE faq_id = ? AND status = '1'
       LIMIT 1`,
      [faq_id]
    );

    if (results.length === 0) {
      return res.status(404).json({ success: false, error: 'FAQ not found' });
    }

    return res.json({ success: true, faq: results[0] });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/keshava/website-data', async (req, res) => {
  try {
    const { domain } = req.query;

    let query = `
      SELECT id, whatsapp, email_1, mobile_1
      FROM app_website_data 
      WHERE 1=1
    `;
    const params = [];

    if (domain) {
      query += ` AND domain = ?`;
      params.push(domain);
    }

    query += ` ORDER BY id ASC LIMIT 1`;

    const results = await dbQuery(query, params);

    if (results.length === 0) {
      return res.json({
        success: true,
        website: null,
        message: 'No website data configured',
      });
    }

    const w = results[0];
    return res.json({
      success: true,
      website: {
        id: w.id,
        domain: w.domain,
        logo: w.logo ? toFullUrl(req, w.logo) : null,
        name: w.name,
        whatsapp: w.whatsapp,
        address: w.address_1,
        email: w.email_1,
        mobile: w.mobile_1,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

// ═══════════════════════════════════════════════════════════
// 🔔 NOTIFICATIONS
// ═══════════════════════════════════════════════════════════
app.get('/keshava/notifications', authMiddleware, async (req, res) => {
  try {
    const my_id = req.user.user_id;
    const { mark_read = '0', date_filter = 'all' } = req.query;

    let dateCondition = '';
    let dateParams = [];

    if (date_filter === 'today') {
      dateCondition = 'AND DATE(created_at) = CURDATE()';
    } else if (date_filter === 'yesterday') {
      dateCondition = 'AND DATE(created_at) = DATE_SUB(CURDATE(), INTERVAL 1 DAY)';
    } else if (date_filter === '20days') {
      dateCondition = 'AND created_at >= DATE_SUB(NOW(), INTERVAL 20 DAY)';
    } else if (date_filter === '1year') {
      dateCondition = 'AND created_at >= DATE_SUB(NOW(), INTERVAL 1 YEAR)';
    } else if (date_filter === '5year') {
      dateCondition = 'AND created_at >= DATE_SUB(NOW(), INTERVAL 5 YEAR)';
    }

    const requests = await dbQuery(
      `SELECT c.connection_id, c.sender_id, c.message, c.created_at, c.is_read,
              u.name AS sender_name, u.profile_photo AS sender_photo,
              u.role_id AS sender_role_id, r.role_name AS sender_role
       FROM connections c
       LEFT JOIN users u ON c.sender_id COLLATE utf8mb4_general_ci = u.user_id COLLATE utf8mb4_general_ci
       LEFT JOIN role_master r ON u.role_id COLLATE utf8mb4_general_ci = r.role_id COLLATE utf8mb4_general_ci
       WHERE c.receiver_id = ? AND c.status = ? 
         ${dateCondition.replace('created_at', 'c.created_at')}
       ORDER BY c.id DESC`,
      [my_id, CONNECTION_STATUS.PENDING, ...dateParams]
    );

    const messages = await dbQuery(
      `SELECT cm.sender_id, 
              SUM(CASE WHEN cm.is_read = '0' THEN 1 ELSE 0 END) AS unread_count,
              COUNT(*) AS total_count,
              MAX(cm.message) AS last_message, MAX(cm.created_at) AS last_at,
              u.name AS sender_name, u.profile_photo AS sender_photo,
              u.role_id AS sender_role_id, r.role_name AS sender_role
       FROM chat_messages cm
       LEFT JOIN users u ON cm.sender_id COLLATE utf8mb4_general_ci = u.user_id COLLATE utf8mb4_general_ci
       LEFT JOIN role_master r ON u.role_id COLLATE utf8mb4_general_ci = r.role_id COLLATE utf8mb4_general_ci
       WHERE cm.receiver_id = ? AND cm.deleted_for_receiver = '0'
         AND cm.is_read IN ('0', '1')
         ${dateCondition.replace('created_at', 'cm.created_at')}
       GROUP BY cm.sender_id, u.name, u.profile_photo, u.role_id, r.role_name
       ORDER BY last_at DESC`,
      [my_id, ...dateParams]
    );

    const accepted = await dbQuery(
      `SELECT c.connection_id, c.updated_at AS created_at,
              CASE WHEN c.sender_id = ? THEN c.receiver_id ELSE c.sender_id END AS other_user_id,
              CASE WHEN c.sender_id = ? THEN u2.name ELSE u1.name END AS other_name,
              CASE WHEN c.sender_id = ? THEN u2.profile_photo ELSE u1.profile_photo END AS other_photo,
              CASE WHEN c.sender_id = ? THEN u2.role_id ELSE u1.role_id END AS other_role_id,
              CASE WHEN c.sender_id = ? THEN r2.role_name ELSE r1.role_name END AS other_role,
              CASE WHEN c.sender_id = ? THEN 'sent' ELSE 'received' END AS direction
       FROM connections c
       LEFT JOIN users u1 ON c.sender_id COLLATE utf8mb4_general_ci = u1.user_id COLLATE utf8mb4_general_ci
       LEFT JOIN users u2 ON c.receiver_id COLLATE utf8mb4_general_ci = u2.user_id COLLATE utf8mb4_general_ci
       LEFT JOIN role_master r1 ON u1.role_id COLLATE utf8mb4_general_ci = r1.role_id COLLATE utf8mb4_general_ci
       LEFT JOIN role_master r2 ON u2.role_id COLLATE utf8mb4_general_ci = r2.role_id COLLATE utf8mb4_general_ci
       WHERE (c.sender_id = ? OR c.receiver_id = ?) 
         AND c.status = ?
         ${dateCondition.replace('created_at', 'c.updated_at')}
       ORDER BY c.updated_at DESC
       LIMIT 50`,
      [my_id, my_id, my_id, my_id, my_id, my_id, my_id, my_id, CONNECTION_STATUS.ACCEPTED, ...dateParams]
    );

    const unreadRequestCount = requests.filter(r => r.is_read === '0' || r.is_read === null).length;
    const messageCount = messages.reduce((s, m) => s + parseInt(m.unread_count || 0), 0);
    const acceptedCount = accepted.length;

    const formattedRequests = requests.map((r) => ({
      type: 'connection_request',
      connection_id: r.connection_id,
      user_id: r.sender_id,
      name: r.sender_name || 'Unknown User',
      avatar: toFullUrl(req, r.sender_photo),
      role: r.sender_role || 'Professional',
      role_id: r.sender_role_id,
      is_investor: r.sender_role_id === INVESTOR_ROLE_ID,
      message: r.message || 'wants to connect with you',
      created_at: r.created_at,
      unread: (r.is_read === '0' || r.is_read === null) ? 1 : 0,
    }));

    const formattedMessages = messages.map((m) => ({
      type: 'message',
      user_id: m.sender_id,
      name: m.sender_name || 'Unknown User',
      avatar: toFullUrl(req, m.sender_photo),
      role: m.sender_role || 'Professional',
      role_id: m.sender_role_id,
      is_investor: m.sender_role_id === INVESTOR_ROLE_ID,
      message: m.last_message || 'New message',
      unread_count: parseInt(m.unread_count || 0),
      created_at: m.last_at,
      unread: parseInt(m.unread_count || 0),
    }));

    const formattedAccepted = accepted.map((a) => ({
      type: 'connection_accepted',
      connection_id: a.connection_id,
      user_id: a.other_user_id,
      name: a.other_name || 'Unknown User',
      avatar: toFullUrl(req, a.other_photo),
      role: a.other_role || 'Professional',
      role_id: a.other_role_id,
      is_investor: a.other_role_id === INVESTOR_ROLE_ID,
      direction: a.direction,
      message: a.direction === 'sent'
        ? `${a.other_name || 'Someone'} accepted your connection request`
        : `You accepted ${a.other_name || 'their'} connection request`,
      created_at: a.created_at,
      unread: 0,
    }));

    const items = [...formattedRequests, ...formattedMessages, ...formattedAccepted]
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

    if (mark_read === '1') {
      if (requests.length > 0) {
        await dbQuery(
          `UPDATE connections SET is_read = '1' 
           WHERE receiver_id = ? AND status = ? AND (is_read = '0' OR is_read IS NULL)`,
          [my_id, CONNECTION_STATUS.PENDING]
        );
      }
      if (accepted.length > 0) {
        await dbQuery(
          `UPDATE connections SET is_read_accepted = '1' 
           WHERE (sender_id = ? OR receiver_id = ?) 
             AND status = ? AND (is_read_accepted = '0' OR is_read_accepted IS NULL)`,
          [my_id, my_id, CONNECTION_STATUS.ACCEPTED]
        );
      }
    }

    return res.json({
      success: true,
      count: unreadRequestCount + messageCount,
      request_count: requests.length,
      message_count: messages.length,
      accepted_count: acceptedCount,
      requests: formattedRequests,
      messages: formattedMessages,
      accepted: formattedAccepted,
      items,
      date_filter,
    });
  } catch (error) {
    console.error('❌ notifications error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
});

// ═══════════════════════════════════════════════════════════
// 💳 UPI QR PAYMENT ROUTES
// ═══════════════════════════════════════════════════════════

app.get('/keshava/upi-qr', async (req, res) => {
  try {
    const rows = await dbQuery(
      `SELECT id, upi_id, qr_image, instructions 
       FROM upi_qr WHERE status = '1' ORDER BY id DESC LIMIT 1`
    );
    if (rows.length === 0) {
      return res.json({ success: true, upi_qr: null, message: 'No QR configured' });
    }
    const qr = rows[0];
    return res.json({
      success: true,
      upi_qr: {
        upi_id: qr.upi_id,
        qr_image: qr.qr_image ? toFullUrl(req, qr.qr_image) : null,
        instructions: qr.instructions || 'Scan QR, pay, then upload screenshot with UTR number.',
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

app.post(
  '/keshava/wallet/topup-request',
  authMiddleware,
  requireVerified,
  upload.single('screenshot'),
  async (req, res) => {
    try {
      const { amount, utr_number } = req.body;
      const user_id = req.user.user_id;
      let file = req.file;

      if (!amount || parseFloat(amount) <= 0) {
        if (file) try { fs.unlinkSync(file.path); } catch(e){}
        return res.status(400).json({ error: 'Valid amount required' });
      }
      if (!utr_number || !utr_number.trim()) {
        if (file) try { fs.unlinkSync(file.path); } catch(e){}
        return res.status(400).json({ error: 'UTR / Transaction ID required' });
      }
      if (!file) {
        return res.status(400).json({ error: 'Payment screenshot required' });
      }

      file = await processUploadedFile(file);

      const topupAmount = parseFloat(amount);
      const topupId = 'TOPUP' + Date.now();
      const actorId = getActorId(req);

      await dbQuery(
        `INSERT INTO wallet_topup_requests 
          (topup_id, user_id, amount, screenshot, utr_number, status, 
           created_at, created_by)
         VALUES (?, ?, ?, ?, ?, '1', NOW(), ?)`,
        [topupId, user_id, topupAmount, file.filename, utr_number.trim(), actorId]
      );

      return res.json({
        success: true,
        message: 'Top-up request submitted! Admin will approve within 24 hours.',
        topup_id: topupId,
        amount: topupAmount,
      });
    } catch (error) {
      console.error('❌ topup-request error:', error);
      return res.status(500).json({ error: error.message });
    }
  }
);

app.get('/keshava/wallet/topup-requests', authMiddleware, async (req, res) => {
  try {
    const user_id = req.user.user_id;
    const requests = await dbQuery(
      `SELECT id, topup_id, amount, utr_number, status, admin_remark, 
              screenshot, created_at, approved_at
       FROM wallet_topup_requests 
       WHERE user_id = ? ORDER BY id DESC LIMIT 50`,
      [user_id]
    );
    const formatted = requests.map(r => ({
      ...r,
      screenshot: r.screenshot ? toFullUrl(req, r.screenshot) : null,
      status_text: r.status === '1' ? 'Pending' 
                 : r.status === '2' ? 'Approved' 
                 : 'Rejected',
    }));
    return res.json({ success: true, count: formatted.length, requests: formatted });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post('/keshava/admin/topup-approve', authMiddleware, async (req, res) => {
  try {
    const { topup_id, admin_remark } = req.body;
    const adminId = req.user.user_id;

    if (!topup_id) {
      return res.status(400).json({ error: 'topup_id required' });
    }

    const rows = await dbQuery(
      `SELECT * FROM wallet_topup_requests WHERE topup_id = ? LIMIT 1`,
      [topup_id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Top-up request not found' });
    }

    const reqData = rows[0];

    if (reqData.status !== '1') {
      return res.status(400).json({
        error: `Already processed (current status: ${reqData.status})`,
      });
    }

    const topupAmount = parseFloat(reqData.amount) || 0;
    if (topupAmount <= 0) {
      return res.status(400).json({ error: 'Invalid amount in request' });
    }

    const wallet = await getOrCreateWallet(reqData.user_id);
    const newTotalEarned = wallet.total_earned + topupAmount;

    await dbQuery(
      `UPDATE wallet 
       SET total_earned = ?, updated_at = NOW(), updated_by = ?
       WHERE user_id = ?`,
      [newTotalEarned, adminId, reqData.user_id]
    );

    const txnId = 'TXN' + Date.now();
    await dbQuery(
      `INSERT INTO wallet_transactions 
         (transaction_id, user_id, type, amount, description, 
          status, created_at, created_by)
       VALUES (?, ?, '6', ?, ?, '2', NOW(), ?)`,
      [txnId, reqData.user_id, topupAmount,
        `Wallet top-up approved (UTR: ${reqData.utr_number || 'N/A'})`, adminId]
    );

    await dbQuery(
      `UPDATE wallet_topup_requests 
       SET status = '2', admin_remark = ?, approved_by = ?, approved_at = NOW()
       WHERE topup_id = ?`,
      [admin_remark || 'Amount received & verified', adminId, topup_id]
    );

    const userSocketId = onlineUsers.get(reqData.user_id);
    if (userSocketId) {
      io.to(userSocketId).emit('wallet_updated', {
        balance: wallet.balance + topupAmount,
        total_earned: newTotalEarned,
        total_withdrawn: wallet.total_withdrawn,
      });

      io.to(userSocketId).emit('topup_approved', {
        topup_id,
        amount: topupAmount,
        new_balance: wallet.balance + topupAmount,
      });
    }

    return res.json({
      success: true,
      message: `₹${topupAmount} added to wallet`,
      topup_id,
      user_id: reqData.user_id,
      amount_added: topupAmount,
      new_balance: wallet.balance + topupAmount,
    });
  } catch (error) {
    console.error('❌ topup-approve error:', error);
    return res.status(500).json({ error: error.message });
  }
});

app.post('/keshava/admin/topup-reject', authMiddleware, async (req, res) => {
  try {
    const { topup_id, admin_remark } = req.body;
    const adminId = req.user.user_id;

    if (!topup_id || !admin_remark) {
      return res
        .status(400)
        .json({ error: 'topup_id and admin_remark required' });
    }

    const rows = await dbQuery(
      `SELECT * FROM wallet_topup_requests WHERE topup_id = ? LIMIT 1`,
      [topup_id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Request not found' });
    }

    if (rows[0].status !== '1') {
      return res.status(400).json({ error: 'Already processed' });
    }

    await dbQuery(
      `UPDATE wallet_topup_requests 
       SET status = '3', admin_remark = ?, approved_by = ?, approved_at = NOW()
       WHERE topup_id = ?`,
      [admin_remark, adminId, topup_id]
    );

    const userSocketId = onlineUsers.get(rows[0].user_id);
    if (userSocketId) {
      io.to(userSocketId).emit('topup_rejected', {
        topup_id,
        reason: admin_remark,
      });
    }

    return res.json({ success: true, message: 'Top-up rejected' });
  } catch (error) {
    console.error('❌ topup-reject error:', error);
    return res.status(500).json({ error: error.message });
  }
});

app.get('/keshava/admin/topup-requests', authMiddleware, async (req, res) => {
  try {
    const { status = '1' } = req.query;

    const rows = await dbQuery(
      `SELECT 
         t.id, t.topup_id, t.user_id, t.amount, t.utr_number, 
         t.screenshot, t.status, t.admin_remark, 
         t.approved_by, t.approved_at, t.created_at, t.updated_at,
         u.name AS user_name, u.email AS user_email, u.mobile AS user_mobile
       FROM wallet_topup_requests t
       LEFT JOIN users u 
         ON t.user_id COLLATE utf8mb4_general_ci = u.user_id COLLATE utf8mb4_general_ci
       WHERE t.status = ?
       ORDER BY t.id DESC
       LIMIT 100`,
      [status]
    );

    const formatted = rows.map((r) => ({
      ...r,
      screenshot: r.screenshot ? toFullUrl(req, r.screenshot) : null,
    }));

    return res.json({
      success: true,
      count: formatted.length,
      requests: formatted,
    });
  } catch (error) {
    console.error('❌ admin topup-requests error:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
});




// HEALTH CHECK
// ═══════════════════════════════════════════════════════════
// 🩺 HEALTH / DIAGNOSTICS — ek URL se sab queries test karo
// GET /keshava/health
// GET /keshava/health?full=1   (saari tables + counts)
// ═══════════════════════════════════════════════════════════
app.get('/keshava', async (req, res) => {
  const startedAt = Date.now();
  const full = req.query.full === '1' || req.query.full === 'true';

  // Har test = { name, sql, params }
  const checks = [
    // --- Core master tables ---
    { name: 'role_master',            sql: `SELECT COUNT(*) AS total FROM role_master` },
    { name: 'document_type_master',   sql: `SELECT COUNT(*) AS total FROM document_type_master` },
    { name: 'company_type_master',    sql: `SELECT COUNT(*) AS total FROM company_type_master` },
    { name: 'registration_type_master', sql: `SELECT COUNT(*) AS total FROM registration_type_master` },
    { name: 'master_state',           sql: `SELECT COUNT(*) AS total FROM master_state` },
    { name: 'master_district',        sql: `SELECT COUNT(*) AS total FROM master_district` },

    // --- Investor masters ---
    { name: 'investor_type_master',                 sql: `SELECT COUNT(*) AS total FROM investor_type_master` },
    { name: 'investment_experience_master',         sql: `SELECT COUNT(*) AS total FROM investment_experience_master` },
    { name: 'preferred_investment_amount_master',   sql: `SELECT COUNT(*) AS total FROM preferred_investment_amount_master` },
    { name: 'investor_interest_master',             sql: `SELECT COUNT(*) AS total FROM investor_interest_master` },

    // --- User / profile tables ---
    { name: 'users',                  sql: `SELECT COUNT(*) AS total FROM users` },
    { name: 'user_details',           sql: `SELECT COUNT(*) AS total FROM user_details` },
    { name: 'user_gallery',           sql: `SELECT COUNT(*) AS total FROM user_gallery` },
    { name: 'user_documents',         sql: `SELECT COUNT(*) AS total FROM user_documents` },
    { name: 'investor_profiles',      sql: `SELECT COUNT(*) AS total FROM investor_profiles` },

    // --- Connections / chat ---
    { name: 'connections',            sql: `SELECT COUNT(*) AS total FROM connections` },
    { name: 'chat_messages',          sql: `SELECT COUNT(*) AS total FROM chat_messages` },

    // --- Usage / limits ---
    { name: 'message_usage',          sql: `SELECT COUNT(*) AS total FROM message_usage` },
    { name: 'connection_usage',       sql: `SELECT COUNT(*) AS total FROM connection_usage` },

    // --- Subscription / wallet ---
    { name: 'subscriptions',          sql: `SELECT COUNT(*) AS total FROM subscriptions` },
    { name: 'subscription_plans',     sql: `SELECT COUNT(*) AS total FROM subscription_plans` },
    { name: 'wallet',                 sql: `SELECT COUNT(*) AS total FROM wallet` },

    // --- Auth / misc ---
    { name: 'password_reset_otp',     sql: `SELECT COUNT(*) AS total FROM password_reset_otp` },
    { name: 'welcome',                sql: `SELECT COUNT(*) AS total FROM welcome` },
    { name: 'app_static_page',        sql: `SELECT COUNT(*) AS total FROM app_static_page` },
  ];

  const results = [];
  let passed = 0;
  let failed = 0;

  for (const c of checks) {
    const t0 = Date.now();
    try {
      const rows = await dbQuery(c.sql, c.params || []);
      const ms = Date.now() - t0;
      const total = rows && rows[0] ? Number(rows[0].total) : null;
      results.push({
        table: c.name,
        ok: true,
        rows: total,
        ms,
        query: full ? c.sql : undefined,
      });
      passed++;
    } catch (err) {
      const ms = Date.now() - t0;
      results.push({
        table: c.name,
        ok: false,
        error: err.code || 'ERR',
        message: err.message,
        ms,
        query: full ? c.sql : undefined,
      });
      failed++;
    }
  }

  // Extra: connection pool + runtime state
  let poolInfo = null;
  try {
    poolInfo = {
      connectionLimit: db._connectionLimit ?? db.pool?._config?.connectionLimit ?? null,
      freeConnections: typeof db._freeConnections?.length === 'number'
        ? db._freeConnections.length
        : null,
      queuedRequests: typeof db._connectionQueue?.length === 'number'
        ? db._connectionQueue.length
        : null,
    };
  } catch (e) {
    poolInfo = { error: e.message };
  }

  const elapsed = Date.now() - startedAt;

  return res.status(failed > 0 ? 503 : 200).json({
    status: failed === 0 ? 'OK' : 'DEGRADED',
    db: failed === 0 ? 'ALL_QUERIES_OK' : 'SOME_QUERIES_FAILED',
    message:
      failed === 0
        ? `All ${passed} database queries executed successfully`
        : `${passed} passed, ${failed} failed`,
    timestamp: new Date().toISOString(),
    elapsed_ms: elapsed,
    summary: { total: checks.length, passed, failed },
    pool: poolInfo,
    onlineUsers: onlineUsers.size,
    tables: results,
    hints:
      failed > 0
        ? [
            'ECONNREFUSED  → DB host/port blocked (whitelist your server IP in cPanel → Remote MySQL)',
            'ER_ACCESS_DENIED_ERROR → wrong DB user/password or host not granted',
            'ER_NO_SUCH_TABLE → table missing in database',
            'ETIMEDOUT → network cannot reach DB host',
            'PROTOCOL_CONNECTION_LOST → pool should auto-recover on next query',
          ]
        : [],
  });
});

ensureUploadDir();

server.listen(PORT, '0.0.0.0', () => {
  console.log(` Server is listening on port ${PORT}`);
  console.log(` Socket.io endpoint: /keshava/socket.io/`);
  console.log(` Static files: /app/app/uploads/ → ${UPLOAD_DIR}`);
  console.log(` ✅ Login via User ID / Email / Mobile`);
  console.log(` ✅ Forgot Password OTP: send-otp / verify-otp / reset`);
  console.log(` ✅ Verification gate on: messages, connections, subscriptions`);
  console.log(` ✅ NO FREE TIER — plan purchase required`);
  console.log(` ✅ Welcome Email feature enabled`);
  console.log(` ✅ Upload directory auto-created: ${UPLOAD_DIR}`);
  console.log(` ✅ WebP conversion enabled (sharp)`);
  console.log(` ✅ PDF compression enabled (pdf-lib)`);
  console.log(` ✅ Investor Masters: /investor-types, /investment-experiences, /preferred-investment-amounts, /investor-interests`);
  console.log(` ✅ Role-based /user-details: investor_profiles vs user_details`);
});