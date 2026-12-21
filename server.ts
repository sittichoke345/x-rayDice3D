import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';

const PORT = 3000;
const ROOT_DIR = process.cwd();
const ASSETS_DIR = path.resolve(ROOT_DIR, 'public', 'assets', 'aistudio');
const REF_IMAGE_PATH = path.resolve(ASSETS_DIR, 'images_c22a01e2.jfif');
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 1_500_000;
const MIN_REQUEST_INTERVAL_MS = 850;

let cachedRefBase64: string | null = null;
let lastVerifyTime = 0;
let inFlightVerify = false;

function getReferenceImageBase64(): string {
  if (cachedRefBase64) return cachedRefBase64;
  if (!REF_IMAGE_PATH.startsWith(ASSETS_DIR + path.sep)) {
    throw new Error('Invalid reference image path');
  }
  const buf = fs.readFileSync(REF_IMAGE_PATH);
  cachedRefBase64 = buf.toString('base64');
  return cachedRefBase64;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self)');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, hasKey: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY') });
  });

  app.post('/api/verify-object', async (req, res) => {
    const now = Date.now();
    if (inFlightVerify || now - lastVerifyTime < MIN_REQUEST_INTERVAL_MS) {
      res.status(429).json({
        error: 'กำลังตรวจสอบภาพก่อนหน้า กรุณารอสักครู่',
        code: 'RATE_LIMITED',
      });
      return;
    }

    const body = req.body as { imageBase64?: unknown; mimeType?: unknown } | null;
    if (!body || typeof body.imageBase64 !== 'string' || typeof body.mimeType !== 'string') {
      res.status(400).json({ error: 'ข้อมูลภาพไม่ถูกต้อง', code: 'INVALID_BODY' });
      return;
    }

    const mimeType = body.mimeType.trim().toLowerCase();
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      res.status(400).json({ error: 'รองรับเฉพาะภาพ JPEG, PNG หรือ WebP', code: 'INVALID_MIME' });
      return;
    }

    const cleanedBase64 = body.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
    if (!cleanedBase64 || !/^[A-Za-z0-9+/=]+$/.test(cleanedBase64)) {
      res.status(400).json({ error: 'รูปแบบข้อมูลภาพไม่ถูกต้อง', code: 'INVALID_BASE64' });
      return;
    }

    const estimatedBytes = Math.floor((cleanedBase64.length * 3) / 4);
    if (estimatedBytes > MAX_IMAGE_BYTES || estimatedBytes < 200) {
      res.status(400).json({ error: 'ขนาดภาพไม่เหมาะสมสำหรับการตรวจสอบ', code: 'INVALID_SIZE' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY ใน Settings > Secrets สำหรับระบบตรวจสอบภาพวัตถุ',
        code: 'MISSING_API_KEY',
      });
      return;
    }

    let refBase64: string;
    try {
      refBase64 = getReferenceImageBase64();
    } catch {
      res.status(500).json({ error: 'ไม่พบภาพวัตถุต้นแบบบนเซิร์ฟเวอร์', code: 'REF_MISSING' });
      return;
    }

    inFlightVerify = true;
    lastVerifyTime = now;

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are a strict visual object verifier for a Thai Hi-Lo dice cup scanner. ' +
          'Compare the live camera frame against the reference image. ' +
          'The target object is a round woven bamboo Hi-Lo dice cup/cover (ฝาไฮโลไม้ไผ่สาน) made of light yellow/tan woven bamboo strips, resting on a small dish/saucer or flat surface (or held in hand over the dish). ' +
          'Return matched=true ONLY when the live frame clearly shows this type of woven bamboo Hi-Lo cover/cup. ' +
          'Return matched=false for empty tables, plain ceramic plates without the woven lid, plastic/metal cups, hands alone, faces, phones, cardboard boxes, bottles, or unrelated items. ' +
          'Respond strictly in the required JSON schema with concise Thai strings.',
        input: [
          { type: 'text', text: 'ภาพต้นแบบวัตถุเป้าหมาย (Reference Object):' },
          { type: 'image', mime_type: 'image/jpeg', data: refBase64 },
          { type: 'text', text: 'ภาพจากกล้องสดที่ต้องตรวจสอบ (Live Camera Frame):' },
          { type: 'image', mime_type: mimeType, data: cleanedBase64 },
          {
            type: 'text',
            text: 'ตรวจสอบว่าภาพจากกล้องสดมีวัตถุแบบเดียวกับภาพต้นแบบ (ฝาไฮโลไม้ไผ่สานทรงกลม/ฝาครอบลูกเต๋าไม้ไผ่สาน) หรือไม่ ให้คะแนนความมั่นใจ 0-100 พร้อมชื่อวัตถุที่เห็นและเหตุผลสั้นๆ ภาษาไทย',
          },
        ],
        generation_config: {
          thinking_level: 'minimal',
        },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              matched: {
                type: 'boolean',
                description: 'true only if the live camera clearly shows a woven bamboo Hi-Lo dice cup/lid like the reference image',
              },
              confidence: {
                type: 'number',
                description: 'Match confidence score from 0 to 100',
              },
              detectedObject: {
                type: 'string',
                description: 'Short Thai name of the main object visible in the camera frame',
              },
              reason: {
                type: 'string',
                description: 'Short Thai reason (max 12 words)',
              },
            },
            required: ['matched', 'confidence', 'detectedObject', 'reason'],
          },
        },
      });

      const rawText = (interaction.output_text ?? '').trim();
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        res.status(502).json({ error: 'เซิร์ฟเวอร์อ่านผลการตรวจจับไม่สำเร็จ', code: 'PARSE_ERROR' });
        return;
      }

      const parsed = JSON.parse(jsonMatch[0]) as {
        matched?: unknown;
        confidence?: unknown;
        detectedObject?: unknown;
        reason?: unknown;
      };

      const confidence = Math.max(
        0,
        Math.min(100, Math.round(typeof parsed.confidence === 'number' ? parsed.confidence : 0)),
      );
      const matched = Boolean(parsed.matched) && confidence >= 60;
      const detectedObject =
        typeof parsed.detectedObject === 'string' && parsed.detectedObject.trim()
          ? parsed.detectedObject.trim().slice(0, 60)
          : matched
            ? 'ฝาไฮโลไม้ไผ่สาน'
            : 'วัตถุอื่น';
      const reason =
        typeof parsed.reason === 'string' && parsed.reason.trim()
          ? parsed.reason.trim().slice(0, 120)
          : matched
            ? 'ตรงกับฝาไฮโลไม้ไผ่สานต้นแบบ'
            : 'ยังไม่พบฝาไฮโลไม้ไผ่สาน';

      res.json({
        matched,
        confidence,
        detectedObject,
        reason,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const status =
        /429|RESOURCE_EXHAUSTED/i.test(msg)
          ? 429
          : /401|403|PERMISSION_DENIED|API_KEY_INVALID/i.test(msg)
            ? 403
            : 502;
      const userMessage =
        status === 429
          ? 'เรียกใช้งานตรวจสอบภาพถี่เกินไปหรือโควตาเต็ม กรุณารอสักครู่'
          : status === 403
            ? 'กรุณาตรวจสอบ GEMINI_API_KEY ใน Settings > Secrets'
            : 'ไม่สามารถตรวจสอบภาพจากกล้องได้ในขณะนี้';
      console.error('verify-object error:', msg);
      res.status(status).json({ error: userMessage, code: 'UPSTREAM_ERROR' });
    } finally {
      inFlightVerify = false;
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    process.env.DISABLE_HMR = process.env.DISABLE_HMR || 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`X-ray Dice 3D server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
