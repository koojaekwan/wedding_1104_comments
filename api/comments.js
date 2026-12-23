/* ==========================================================================
   하객 축하 댓글 API  (Vercel Serverless Function: /api/comments)
   --------------------------------------------------------------------------
   브라우저 → 이 함수 → Supabase DB 순서로 요청이 전달됩니다.

   왜 프론트엔드에서 DB에 직접 접속하지 않나요?
     · service_role 키는 DB를 마음대로 읽고/쓰고/지울 수 있는 비밀 키입니다.
     · 비밀 키는 브라우저에 노출되면 안 되므로, 서버에서만 이 코드를 실행합니다.
     · 대신 검증을 서버에서 한 번 더 하고, 삭제 비밀번호를 해시로 보관합니다.
   자세한 해설은 CODE_GUIDE.md 의 "api/comments.js 해설" 참고.
   ========================================================================== */
'use strict';

var crypto = require('crypto');
var WebSocket = require('ws');
var createClient = require('@supabase/supabase-js').createClient;

/* validation limits — comments.js / comments.css 의 maxlength, schema.sql 의
   check 제약과 반드시 같은 값을 유지하세요. */
var AUTHOR_MAX = 20;
var MESSAGE_MAX = 500;
var PASSWORD_MIN = 4;
var PASSWORD_MAX = 20;
var PAGE_DEFAULT = 20;
var PAGE_MAX = 50;

/* --------------------------------------------------------------------------
   작은 도우미들
   ------------------------------------------------------------------------ */

/* Supabase 클라이언트 생성.
   환경변수는 Vercel 대시보드(Settings → Environment Variables)에 등록합니다.
   로컬에서는 `vercel dev` 실행 시 .env.local 파일에서 읽어 옵니다.

   Supabase↔Vercel 공식 연동(Marketplace)은 환경변수 이름이 조금 다를 수 있어
   아래 후보 이름들을 순서대로 확인합니다.
     URL: SUPABASE_URL → NEXT_PUBLIC_SUPABASE_URL
     키:  SUPABASE_SERVICE_ROLE_KEY → SUPABASE_SECRET_KEY → SUPABASE_SERVICE_KEY
   어느 이름을 쓰든 값은 서버 환경변수에서만 읽으며, 코드에 하드코딩하지 않습니다. */
function pickEnv(names) {
  for (var i = 0; i < names.length; i++) {
    var value = process.env[names[i]];
    if (typeof value === 'string' && value.trim() !== '') {
      return value.trim();
    }
  }
  return '';
}

function getSupabaseConfig() {
  return {
    url: pickEnv(['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL']),
    serviceRoleKey: pickEnv([
      'SUPABASE_SERVICE_ROLE_KEY',
      'SUPABASE_SECRET_KEY',
      'SUPABASE_SERVICE_KEY'
    ])
  };
}

/* 복사 과정에서 끝의 / 나 /rest/v1 이 붙는 실수를 흡수한다.
   올바른 값: https://<프로젝트 ref>.supabase.co */
function normalizeSupabaseUrl(url) {
  return url.replace(/\/+$/, '').replace(/\/rest\/v1$/, '').replace(/\/+$/, '');
}

function getSupabase() {
  var config = getSupabaseConfig();
  var url = normalizeSupabaseUrl(config.url);
  var serviceRoleKey = config.serviceRoleKey;

  if (!url || !serviceRoleKey) {
    return null; // 호출한 쪽에서 503 으로 응답한다 (누락 이름은 핸들러에서 표시)
  }

  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    /* supabase-js는 클라이언트 생성 시 Realtime 클라이언트도 초기화하는데,
       Node 20 이하에는 전역 WebSocket이 없어서 ws를 직접 넘겨줘야 합니다.
       (이 프로젝트는 Realtime을 사용하지 않지만 초기화 자체는 일어납니다) */
    realtime: { transport: WebSocket }
  });
}

/* 문자열 정리: 앞뒤 공백 제거 + 제어 문자 제거(줄바꿈 \n 과 탭만 유지) */
function cleanText(value, maxLength) {
  if (typeof value !== 'string') { return ''; }
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

/* 해시 필드는 밖으로 내보내지 않고 has_password 여부만 전달한다 */
function toPublicComment(row) {
  return {
    id: row.id,
    author_name: row.author_name,
    message: row.message,
    created_at: row.created_at,
    has_password: !!row.password_hash
  };
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

/* Vercel은 JSON 본문을 req.body 에 파싱해 넣어 주지만,
   로컬 테스트처럼 본문이 문자열/없음인 경우도 방어한다. */
function readBody(req) {
  if (!req.body) { return {}; }
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch (e) { return {}; }
  }
  return req.body;
}

function parseQuery(req) {
  if (req.query && Object.keys(req.query).length) { return req.query; }
  try {
    return Object.fromEntries(new URL(req.url, 'http://localhost').searchParams);
  } catch (e) {
    return {};
  }
}

/* --------------------------------------------------------------------------
   삭제 비밀번호 해시 (scrypt + salt)
   · 평문을 저장하지 않는다. "<salt>:<hash>" 형태로 password_hash 컬럼에 저장.
   · 같은 비밀번호라도 댓글마다 salt가 달라 해시가 달라진다.
   ------------------------------------------------------------------------ */
function hashPassword(password) {
  var salt = crypto.randomBytes(16).toString('hex');
  var hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return salt + ':' + hash;
}

function verifyPassword(password, stored) {
  if (!stored || stored.indexOf(':') === -1) { return false; }
  var parts = stored.split(':');
  var salt = parts[0];
  var expected = Buffer.from(parts[1], 'hex');
  var actual = crypto.scryptSync(password, salt, expected.length);
  /* 길이가 다르면 timingSafeEqual이 예외를 던지므로 먼저 검사 */
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

/* --------------------------------------------------------------------------
   IP당 요청 횟수 제한 (간이 rate limit)
   ⚠ 서버리스 환경에서는 인스턴스(실행 환경)마다 메모리가 separate 이고
     콜드 스타트 시 초기화되므로 "완벽한 차단"이 아닙니다.
     최후의 방어선은 DB check 제약 + RLS 입니다. (CODE_GUIDE.md 참고)
   ------------------------------------------------------------------------ */
var hits = new Map(); // key: "ip:bucket" → { count, resetAt }
var WINDOW_MS = 60 * 1000;
var MAX_PER_WINDOW = 10;

function isRateLimited(req, bucket) {
  var forwarded = req.headers && req.headers['x-forwarded-for'];
  var ip = String(forwarded || '').split(',')[0].trim() || 'unknown';
  var key = ip + ':' + bucket;
  var now = Date.now();
  var entry = hits.get(key);

  if (!entry || entry.resetAt <= now) {
    hits.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_PER_WINDOW;
}

/* --------------------------------------------------------------------------
   GET /api/comments?limit=20&offset=0
   → 최신 댓글부터 PAGE개씩 반환 [{ id, author_name, message, created_at, has_password }]
   ------------------------------------------------------------------------ */
async function handleGet(supabase, req, res) {
  var query = parseQuery(req);
  var limit = parseInt(query.limit, 10);
  var offset = parseInt(query.offset, 10);
  if (isNaN(limit) || limit < 1) { limit = PAGE_DEFAULT; }
  if (isNaN(offset) || offset < 0) { offset = 0; }
  limit = Math.min(limit, PAGE_MAX);

  var result = await supabase
    .from('guestbook_comments')
    .select('id, author_name, message, created_at, password_hash')
    .eq('is_hidden', false)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (result.error) { throw result.error; }

  sendJson(res, 200, (result.data || []).map(toPublicComment));
}

/* --------------------------------------------------------------------------
   POST /api/comments   { author_name, message, password?, website? }
   → 작성 성공 시 201 + 생성된 댓글 1건
   → website(허니팟)가 채워져 있으면 봇으로 보고, 저장하지 않고 성공한 척한다.
   ------------------------------------------------------------------------ */
async function handlePost(supabase, req, res) {
  if (isRateLimited(req, 'POST')) {
    return sendJson(res, 429, { error: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' });
  }

  var body = readBody(req);

  /* 허니팟: 사람이 볼 수 없는 필드. 봇이 채우면 조용히 흘려보낸다. */
  if (typeof body.website === 'string' && body.website.trim() !== '') {
    return sendJson(res, 201, { ok: true });
  }

  var authorName = cleanText(body.author_name, AUTHOR_MAX);
  var message = cleanText(body.message, MESSAGE_MAX);
  var password = typeof body.password === 'string' ? body.password.trim() : '';

  if (!authorName) {
    return sendJson(res, 400, { error: '이름을 입력해 주세요.' });
  }
  if (!message) {
    return sendJson(res, 400, { error: '축하 메시지를 입력해 주세요.' });
  }
  if (password && (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX)) {
    return sendJson(res, 400, {
      error: '비밀번호는 ' + PASSWORD_MIN + '~' + PASSWORD_MAX + '자로 입력해 주세요.'
    });
  }

  var result = await supabase
    .from('guestbook_comments')
    .insert({
      author_name: authorName,
      message: message,
      password_hash: password ? hashPassword(password) : null
    })
    .select('id, author_name, message, created_at, password_hash')
    .single();

  if (result.error) { throw result.error; }

  sendJson(res, 201, toPublicComment(result.data));
}

/* --------------------------------------------------------------------------
   DELETE /api/comments   { id, password }
   → 비밀번호를 설정한 본인 댓글만 삭제 가능
   ------------------------------------------------------------------------ */
async function handleDelete(supabase, req, res) {
  if (isRateLimited(req, 'DELETE')) {
    return sendJson(res, 429, { error: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' });
  }

  var body = readBody(req);
  var id = typeof body.id === 'string' ? body.id.trim() : '';
  var password = typeof body.password === 'string' ? body.password : '';

  if (!id || !password) {
    return sendJson(res, 400, { error: '댓글과 비밀번호를 확인해 주세요.' });
  }

  var found = await supabase
    .from('guestbook_comments')
    .select('id, password_hash')
    .eq('id', id)
    .single();

  if (found.error || !found.data) {
    return sendJson(res, 404, { error: '댓글을 찾을 수 없습니다.' });
  }
  if (!found.data.password_hash) {
    return sendJson(res, 403, { error: '비밀번호가 설정되지 않은 댓글입니다.' });
  }
  if (!verifyPassword(password, found.data.password_hash)) {
    return sendJson(res, 403, { error: '비밀번호가 올바르지 않습니다.' });
  }

  var removed = await supabase
    .from('guestbook_comments')
    .delete()
    .eq('id', id);

  if (removed.error) { throw removed.error; }

  sendJson(res, 200, { ok: true });
}

/* --------------------------------------------------------------------------
   DB 오류를 원인별로 분류해, 화면에 행동 가능한 안내를 보여 준다.
   상세 오류(코드/메시지)는 서버 로그에만 남기고, 키·URL 값은 노출하지 않는다.
   ------------------------------------------------------------------------ */
function describeServerError(error) {
  var code = error && error.code ? String(error.code) : '';
  var message = error && error.message ? String(error.message) : '';
  var cause = error && error.cause && error.cause.message ? String(error.cause.message) : '';
  var text = code + ' ' + message + ' ' + cause;

  if (code === 'PGRST205' || /schema cache|Could not find the table/i.test(text)) {
    return 'DB에 guestbook_comments 테이블이 없습니다. 연결된 Supabase 프로젝트의 SQL Editor에서 supabase/schema.sql 을 실행해 주세요.';
  }
  if (code === 'PGRST301' || /Invalid authentication|No API key|invalid api key/i.test(text)) {
    return 'Supabase 키가 올바르지 않습니다. SUPABASE_SERVICE_ROLE_KEY(또는 secret 키) 값을 확인해 주세요.';
  }
  if (/row-level security/i.test(text)) {
    return 'DB 권한 오류입니다. service_role/secret 키가 아니라 anon 키가 들어갔는지 확인해 주세요.';
  }
  if (/fetch failed|ENOTFOUND|getaddrinfo/i.test(text)) {
    return 'Supabase 서버에 연결할 수 없습니다. SUPABASE_URL 값을 확인해 주세요.';
  }
  return '댓글을 처리하는 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.';
}

/* --------------------------------------------------------------------------
   진입점 (Vercel이 /api/comments 요청마다 이 함수를 실행)
   ------------------------------------------------------------------------ */
module.exports = async function handler(req, res) {
  var supabase = getSupabase();
  if (!supabase) {
    /* 이름만 알려 주고 값은 절대 노출하지 않는다 (진단용) */
    var config = getSupabaseConfig();
    var missing = [];
    if (!config.url) { missing.push('SUPABASE_URL'); }
    if (!config.serviceRoleKey) { missing.push('SUPABASE_SERVICE_ROLE_KEY'); }
    return sendJson(res, 503, {
      error: '축하 댓글 기능이 아직 준비 중입니다. (서버 환경변수 누락: ' + missing.join(', ') + ')'
    });
  }

  try {
    if (req.method === 'GET') { return await handleGet(supabase, req, res); }
    if (req.method === 'POST') { return await handlePost(supabase, req, res); }
    if (req.method === 'DELETE') { return await handleDelete(supabase, req, res); }

    res.setHeader('Allow', 'GET, POST, DELETE');
    return sendJson(res, 405, { error: '지원하지 않는 요청 방식입니다.' });
  } catch (error) {
    /* 상세 오류는 서버 로그에만 남기고, 클라이언트에는 원인별 안내만 보낸다.
       Vercel 대시보드 → Logs 에서 [api/comments] 줄을 보면 정확한 코드/메시지를 볼 수 있다. */
    console.error(
      '[api/comments]',
      error && error.code ? error.code : '',
      error && error.message ? error.message : error
    );
    return sendJson(res, 500, { error: describeServerError(error) });
  }
};
