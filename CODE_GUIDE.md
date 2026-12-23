# 📖 CODE_GUIDE — 코드 해설서 (공부용)

이 문서는 `wedding_1104_comments` 프로젝트의 코드가 **어떻게/왜** 동작하는지 공부하기 위한 해설서입니다.
프로젝트 전체 소개와 배포 방법은 [`README.md`](./README.md)를 참고하세요.

---

## 0. 한눈에 보는 데이터 흐름

축하 댓글을 남겼을 때 실제로 일어나는 일입니다.

```
[하객 브라우저] comments.js
   │  ① POST /api/comments  { author_name, message, password, website }
   ▼
[Vercel 서버 함수] api/comments.js
   │  ② 검증(길이·빈값·허니팟·요청횟수) → 비밀번호 해시(scrypt)
   │  ③ supabase-js 로 insert (service_role 키 사용)
   ▼
[Supabase PostgreSQL] guestbook_comments 테이블
   │  ④ check 제약으로 한 번 더 검증
   ▼
   201 Created + 생성된 댓글 JSON 반환 → comments.js가 목록 맨 앞에 삽입
```

목록 조회의 흐름도 같습니다 (`GET /api/comments?limit=20&offset=0` → 최신순 20개).

---

## 1. 원본(`wedding_1104`)에서 무엇이 달라졌나

| 파일 | 원본 대비 변경 |
| --- | --- |
| `index.html` | 댓글 섹션 HTML 추가 (푸터 바로 위), `comments.css`/`comments.js` 로드 링크 추가, OG 주석 문구 수정 **이외 본문 무변경** |
| `style.css` | **변경 없음** (그대로 복사) |
| `script.js` | **변경 없음** (그대로 복사) |
| `pic/`, `maybe.mp3` | **변경 없음** |
| `comments.js` / `comments.css` | 🆕 신규 — 댓글 프론트엔드 |
| `api/comments.js` | 🆕 신규 — Vercel 서버리스 함수 |
| `supabase/schema.sql` | 🆕 신규 — DB 스키마 |
| `package.json`, `.env.example`, `.gitignore` | 🆕 신규 — 실행/배포 설정 |

즉, **기존 기능은 건드리지 않고** 새 파일과 섹션만 얹은 구조입니다. 기존 코드가 깨질 위험이 거의 없습니다.

---

## 2. 파일별 해설

### 2.1 `index.html` — 댓글 섹션 마크업

핵심 요소만 발췌하면 이렇습니다.

```html
<section id="guestbook-section">
  <p class="section-title reveal">Guestbook</p>
  <p id="guestbook-status" role="status" aria-live="polite"></p>   <!-- 목록 상태 안내 -->

  <form id="guestbook-form" novalidate>
    <input id="guestbook-author" maxlength="20" required>
    <textarea id="guestbook-message" maxlength="500" required></textarea>
    <input id="guestbook-password" type="password" maxlength="20"> <!-- 선택 -->
    <div class="guestbook-honeypot" aria-hidden="true">
      <input id="guestbook-website" tabindex="-1" autocomplete="off"> <!-- 허니팟 -->
    </div>
    <p id="guestbook-form-status" role="status" aria-live="polite"></p>
    <button type="submit" id="guestbook-submit">축하 글 남기기</button>
  </form>

  <ul id="guestbook-list"></ul>
  <p id="guestbook-empty" hidden>아직 남겨진 축하 댓글이 없습니다…</p>
  <button id="guestbook-more-btn" hidden>더보기</button>
</section>
```

- `novalidate`: 브라우저 기본 검증 팝업을 끄고, 검증을 JS에서 일괄 처리합니다 (안내 문구 통일).
- `role="status"` + `aria-live="polite"`: 스크린리더 사용자에게 상태 변화를 알려 주는 접근성 속성입니다.
- 폼 요소에는 실제 `name` 속성을 붙여 두어, JS가 없을 때도 어떤 데이터인지 분명히 합니다.

### 2.2 `comments.js` — 프론트엔드 로직

기존 `script.js`와 같은 스타일(즉시실행함수 IIFE + `'use strict'`)을 유지했습니다.
파일을 열면 위에서 아래로 아래 순서입니다.

1. **상수·요소 참조** — `PAGE_SIZE`, API 주소, 폼 요소들을 미리 잡아 둡니다.
   섹션이 없는 페이지에서 오류 없이 끝나도록 `if (!form) return;` 방어 코드를 넣었습니다.
2. **`formatDate`** — `Intl.DateTimeFormat('ko-KR', ...)`로 날짜를 한국식 표기로 변환.
3. **`createCommentElement`** — 댓글 1건을 DOM 노드로 생성합니다. (아래 3.4절 XSS 참고)
4. **`createDeleteArea`** — "삭제" 버튼을 누르면 비밀번호 입력 폼이 펼쳐지고,
   확인 시 `DELETE /api/comments`를 호출합니다.
5. **`loadComments`** — `GET`으로 목록을 불러와 뒤에 붙이고(append),
   받아 온 개수가 페이지 크기보다 적으면 "더보기" 버튼을 숨깁니다.
6. **폼 제출 핸들러** — 클라이언트 검증 → `POST` → 성공 시 새 댓글을 목록 맨 앞(prepend).
   이름은 편의를 위해 유지하고, 메시지/비밀번호만 비웁니다.
7. **페이지네이션 상태(`loadedCount`)** — 지금까지 화면에 올린 댓글 수.
   새 댓글 prepend 시 +1, 삭제 시 −1로 보정해 "더보기"의 `offset`이 어긋나지 않게 합니다.

> 💡 **왜 서버에서 받아 온 목록을 다시 그릴 때 `preconnect` 같은 게 필요 없나요?**
> 댓글은 스크롤 맨 아래 섹션이라, 페이지 로딩 속도에 영향을 주지 않습니다. 필요할 때 fetch 하면 됩니다.

### 2.3 `comments.css` — 스타일

- 새 색상/여백을 만들지 않고 `style.css`의 **디자인 토큰**(`--accent`, `--line`, `--r-md`, `--sh-1` 등)을
  그대로 사용해 기존 섹션과 한 덩어리처럼 보이게 했습니다.
- 동적으로 추가되는 댓글은 `.reveal`(스크롤 관찰용)이 아니라 자체 키프레임
  `guestbookIn`으로 등장합니다 — JS로 삽입된 요소는 IntersectionObserver 대상이 아니기 때문입니다.
- 허니팟 `.guestbook-honeypot`은 `display:none`이 아닌 화면 밖 배치(`left:-9999px`)입니다. (3.6절 참고)
- `white-space: pre-wrap`: textarea에 입력한 줄바꿈을 댓글에서도 그대로 보여 줍니다.

### 2.4 `api/comments.js` — Vercel 서버리스 함수 (핵심)

Vercel은 `api/` 폴더의 파일을 각각 서버리스 함수로 자동 배포합니다.
`api/comments.js` 하나가 `GET`/`POST`/`DELETE`를 모두 처리합니다.

주요 함수:

| 함수 | 하는 일 |
| --- | --- |
| `getSupabase()` | 환경변수 확인 후 supabase 클라이언트 생성. 키가 없으면 `null` → 503 응답. `realtime: { transport: WebSocket }`로 `ws`를 넘겨주는 이유: supabase-js가 클라이언트 생성 시 Realtime도 초기화하는데 Node 20 이하는 전역 WebSocket이 없어서 오류가 납니다 (이 프로젝트는 Realtime을 쓰지 않지만 초기화 자체는 일어남) |
| `cleanText(value, max)` | 문자열이 아닌 값을 걸러내고, 제어 문자 제거 후 trim·길이 절단 |
| `toPublicComment(row)` | `password_hash`를 제외하고 `has_password` 여부만 노출 |
| `hashPassword` / `verifyPassword` | scrypt + salt 해싱/검증 (3.5절) |
| `isRateLimited(req, bucket)` | IP별 분당 10회 제한 (3.6절) |
| `handleGet/Post/Delete` | 메서드별 실제 처리 |
| `module.exports = handler` | 진입점. 환경변수 없으면 503, 메서드 불일치는 405, 예외는 500 |

코드에서 배울 포인트:

- **에러를 삼키지 않는다**: DB 오류는 `console.error`로 서버 로그에 남기고,
  클라이언트에는 일반적인 문구만 보냅니다 (내부 정보 유출 방지).
- **검증을 서버에서도**: 프론트 검증을 통과하지 못한 요청이 직접 들어와도 서버가 다시 검사합니다.
- **환경변수는 요청마다 읽는다**: `getSupabase()`를 호출할 때마다 클라이언트를 만듭니다.
  서버리스 환경에서는 함수 인스턴스가 재사용될 수 있지만, 이 규모에선 단순함이 이득입니다.

### 2.5 `supabase/schema.sql` — DB 스키마

세 겹의 방어가 들어 있습니다.

1. **`check` 제약** — 이름 1~20자, 메시지 1~500자. 검증 코드를 모두 우회해도 DB가 거부합니다.
2. **인덱스** — `created_at DESC` 인덱스. 최신순 목록 조회가 “더보기”를 눌러도 빠릅니다.
3. **RLS + 정책 없음** — `alter table ... enable row level security`만 켜고
   정책을 만들지 않았으므로, `anon`/`authenticated` 역할로는 전부 차단됩니다.
   RLS를 우회하는 `service_role`만 접근 가능합니다. (3.2절)

`is_hidden` 컬럼은 운영자가 Table Editor에서 토글해 댓글을 숨기는 용도입니다.
`GET` 핸들러가 `.eq('is_hidden', false)`로 필터링하므로, 숨긴 댓글은 남의 화면에 나타나지 않습니다.

---

## 3. 핵심 개념 해설

### 3.1 왜 브라우저에서 DB에 바로 접속하지 않나요?

Supabase에는 키가 두 종류입니다.

| 키 | 성격 | 브라우저 공개 |
| --- | --- | --- |
| `anon` (publishable) | 공개용. RLS 정책으로 권한 제어 | 가능 (대신 RLS를 잘 짜야 함) |
| `service_role` | **비밀 키**. RLS 우회, 모든 권한 | ❌ 절대 불가 |

이 프로젝트에서는 삭제 기능(비밀번호 확인)과 서버 검증이 필요해서
`service_role`을 쓰는 서버 함수를 중간에 두었습니다.
대신 **RLS를 전부 차단**했으므로, 누군가 anon 키로 직접 API를 치더라도 아무것도 읽고 쓸 수 없습니다.

> anon 방식으로도 만들 수 있습니다 (`createClient(url, anonKey)`를 브라우저에서 직접 사용).
> 그 경우 RLS에 "anon은 select/insert만 허용" 정책을 걸게 되는데,
> 비밀번호 삭제처럼 "본인 확인"이 필요한 기능은 안전하게 구현하기 어렵습니다. 그래서 서버 방식을 택했습니다.

### 3.2 RLS(Row Level Security)란?

PostgreSQL의 행 단위 접근 제어입니다. `enable row level security`를 켜면
정책(policy)이 **허용**한 것만 가능하고, 기본값은 전부 거부입니다.
이 프로젝트는 정책이 없으므로 anon/authenticated는 전면 차단되고,
RLS를 우회하는 `service_role`(서버 함수 전용)만 접근합니다.

### 3.3 다층 검증 (Defense in Depth)

| 층 | 위치 | 예시 |
| --- | --- | --- |
| 1. HTML | `index.html` | `maxlength`, `required` |
| 2. 프론트 JS | `comments.js` | 빈값 확인, 비밀번호 4자 이상 안내 |
| 3. 서버 함수 | `api/comments.js` | `cleanText`, 길이/빈값 재검증, 허니팟, rate limit |
| 4. DB | `supabase/schema.sql` | `check` 제약 |

어느 한 층이 뚫려도 다음 층이 막습니다. 특히 층 1~2는 누구나 우회할 수 있으므로
실제 방어는 층 3~4가 합니다.

### 3.4 XSS 차단 — `textContent`만 사용하기

사용자가 댓글에 `<script>alert(1)</script>` 같은 악성 코드를 입력할 수 있습니다.
이 프로젝트는 댓글 이름/메시지를 **항상 `textContent`로** 넣습니다.

```js
// ❌ 위험: 문자열을 HTML로 해석해 버립니다
el.innerHTML = '<span>' + comment.author_name + '</span>';

// ✅ 안전: 문자열 그대로 텍스트로 들어갑니다
var name = document.createElement('span');
name.textContent = comment.author_name;
```

`textContent`는 대입된 문자열을 해석하지 않고 그대로 표시하므로,
태그가 입력돼도 코드가 실행되지 않습니다. 직접 테스트해 보세요 (6절 과제 참고).

### 3.5 비밀번호 해시 — scrypt + salt

삭제용 비밀번호는 **평문으로 저장하면 절대 안 됩니다.**
DB가 유출되면 모든 댓글 비밀번호가 노출되기 때문입니다.

- `crypto.scryptSync(password, salt, 64)`: 느린 해시 함수. 무차별 대입을 어렵게 합니다.
- **salt**: 댓글마다 무작위한 16바이트 값. 같은 비밀번호라도 해시가 달라져,
  “흔한 비밀번호 목록” 공격을 막습니다.
- 저장 형식: `"<salt>:<hash>"`를 `password_hash` 컬럼 한 칸에 저장합니다.
- 검증 시 `crypto.timingSafeEqual`로 비교합니다. 일반 `===` 비교는
  일치하는 글자가 길수록 반응 시간이 달라져 타이밍 공격에 취약할 수 있어 피합니다.

대신 해시는 되돌릴 수 없으므로 **비밀번호를 잊으면 신랑·신부도 복구할 수 없습니다.**
(삭제가 필요하면 Table Editor에서 행 자체를 지웁니다.)

### 3.6 스팸 방지 — 허니팟과 rate limit, 그리고 한계

- **허니팟(honeypot)**: 사람이 볼 수 없는 `website` 필드를 폼에 숨겨 둡니다.
  단순 봇은 모든 필드를 채우므로, 이 필드가 차 있으면 봇으로 보고 저장하지 않습니다.
  `display:none`으로 숨기면 봇이 숨겨진 필드를 건너뛰는 경우가 있어 화면 밖 배치 방식을 썼습니다.
  봇에게는 성공한 척 `201 { ok: true }`를 돌려줘, 봇이 우회법을 찾지 못하게 합니다.
- **Rate limit**: IP당 1분에 `POST`/`DELETE` 각각 10회까지 (`MAX_PER_WINDOW`).
  ⚠ 한계: 서버리스 인스턴스마다 메모리가 분리되고 콜드 스타트 때 초기화됩니다.
  즉 “분당 10회”는 인스턴스 기준의 **근사치**입니다. 완벽한 차단은
  Upstash Redis 같은 외부 저장소나 Cloudflare Turnstile 같은 봇 검증이 필요합니다 (7절 확장 아이디어).
  결혼식 하객 규모에서는 이 정도 + DB 제약으로 충분합니다.

### 3.7 페이지네이션 — 왜 `offset` 방식인가

`?limit=20&offset=20`처럼 “지금까지 본 개수만큼 건너뛰기” 방식입니다.
단순하고 배우기 쉽지만, 중간에 새 댓글이 달리면 한 개가 건너뛰거나 중복될 수 있습니다.
그래서 `comments.js`는 새 댓글 추가/삭제 시 `loadedCount`를 보정합니다.
규모가 커지면 `created_at + id` 커서(cursor) 기반 방식으로 바꾸는 게 정석입니다 (7절).

### 3.8 `reveal` 애니메이션과 동적 요소의 관계

기존 섹션 요소들은 `script.js`의 IntersectionObserver가 `.reveal`에 `is-in` 클래스를 붙여
스크롤 시 나타나게 합니다. 댓글 폼도 이 방식을 그대로 썼습니다 (`reveal` 클래스).
반면 **JS로 나중에 삽입되는 댓글 항목**은 관찰 대상이 아니므로,
자체 애니메이션(`guestbookIn`)으로 등장하게 분리했습니다.

---

## 4. API 상세 (직접 호출해 보기)

로컬에서 `npx vercel dev`를 켠 뒤 터미널에서 이렇게 확인할 수 있습니다.

```bash
# 목록 조회 (최신순 20개)
curl "http://localhost:3000/api/comments?limit=20&offset=0"

# 댓글 작성 (비밀번호 없이)
curl -X POST "http://localhost:3000/api/comments" \
  -H "Content-Type: application/json" \
  -d "{\"author_name\":\"홍길동\",\"message\":\"결혼 축하해요!\"}"

# 댓글 작성 (삭제 비밀번호 포함)
curl -X POST "http://localhost:3000/api/comments" \
  -H "Content-Type: application/json" \
  -d "{\"author_name\":\"홍길동\",\"message\":\"행복하세요!\",\"password\":\"1234\"}"

# 댓글 삭제 (위 응답의 id 필요)
curl -X DELETE "http://localhost:3000/api/comments" \
  -H "Content-Type: application/json" \
  -d "{\"id\":\"<댓글 id>\",\"password\":\"1234\"}"
```

응답 코드 요약: `200` 조회/삭제 성공 · `201` 작성 성공 · `400` 입력 오류 ·
`403` 비밀번호 오류/미설정 · `404` 없음 · `405` 메서드 불일치 ·
`429` 요청 과다 · `500` 서버 오류 · `503` 환경변수 미설정

---

## 5. 자주 묻는 코드 질문

**Q. 왜 `script.js`에 댓글 코드를 넣지 않고 별도 파일로 분리했나요?**
A. 기존 파일 무변경 원칙(원본 보존)과 관심사 분리 때문입니다.
댓글만 따로 공부/수정하기 쉽습니다.

**Q. `fetch('/api/comments')`는 어느 서버로 가나요?**
A. 같은 도메인의 Vercel 함수입니다. 로컬 `vercel dev`에서는 로컬 함수로 갑니다.
그래서 정적 서버(python http.server)로는 댓글만 동작하지 않습니다.

**Q. 환경변수 `SUPABASE_URL`에 프로젝트 주소만 넣으면 되나요?**
A. 네. `https://<프로젝트 ref>.supabase.co` 형태입니다. 뒤에 `/rest/v1` 같은 경로는 붙이지 않습니다.
supabase-js가 알아서 붙입니다.

**Q. 댓글을 쓴 사람 본인이 비밀번호 없이 쓴 댓글을 지우고 싶으면요?**
A. 불가능합니다 (설계상 의도). Table Editor에서 직접 지우는 게 운영자 권한 영역입니다.

**Q. `make` 같은 빌드가 필요한가요?**
A. 없습니다. Vercel이 정적 파일을 그대로 서빙하고 `/api`를 함수로 배포합니다.
`package.json`은 서버 함수가 쓰는 `@supabase/supabase-js`와 `ws` 의존성 선언용입니다.

---

## 6. 직접 실험해 볼 과제

1. **XSS 테스트**: 댓글에 `<b>테스트</b>`를 입력해 보세요. 태그가 아닌 글자 그대로 보이는지 확인.
2. **허니팟 테스트**: 개발자 도구(F12)에서 허니팟 필드(`#guestbook-website`)를 숨기지 말고
   직접 글자를 입력한 뒤 제출 → 목록에 안 올라가는지 확인.
3. **글자 수 제한 바꾸기**: 메시지 제한을 500 → 100자로 바꿔 보세요.
   README의 "꼭 함께 바꿔야 하는 곳" 4곳을 모두 고쳐야 동작합니다. 일부러 한 곳만 바꿔
   어느 층에서 막히는지 관찰해 보세요.
4. **is_hidden 토글**: Supabase Table Editor에서 방금 쓴 댓글의 `is_hidden`을 `true`로 바꾸고
   새로고침 → 목록에서 사라지는지 확인.
5. **API 직접 공격 흉내**: curl로 길이 초과 메시지를 POST → 서버(400) 또는 DB에서 막히는지 확인.
6. **비밀번호 틀린 삭제**: 잘못된 비밀번호로 DELETE → `403` 응답이 오는지 확인.

---

## 7. 확장 아이디어 (나중에 해 보기)

| 아이디어 | 방법 개요 |
| --- | --- |
| 댓글 실시간 반영 | Supabase Realtime 구독으로 다른 사람의 댓글을 새로고침 없이 표시 |
| 좋아요 버튼 | `likes` 컬럼 + 좋아요 API (중복 방지는 별도 테이블 설계가 필요) |
| 관리자 모더레이션 페이지 | `is_hidden` 토글을 웹 페이지에서 할 수 있게 (관리자 비밀번호 검증 추가) |
| 봇 검증 강화 | Cloudflare Turnstile 같은 CAPTCHA를 폼·서버 양쪽에 연동 |
| 전역 rate limit | Upstash Redis 등으로 IP별 카운터를 서버리스 인스턴스 간 공유 |
| 커서 페이지네이션 | `offset` 대신 마지막 댓글의 `(created_at, id)` 기준 조회 |
| 댓글 신고 기능 | 신고 횟수 카운터 + 임계값 초과 시 자동 숨김 |

---

## 8. 보안 체크리스트 (배포 전)

- [ ] `.env.local`이 git에 올라가지 않았는지 (`.gitignore` 확인)
- [ ] `service_role` 키가 코드/HTML 어디에도 없는지 (`grep service_role` 로 검색)
- [ ] Supabase에서 RLS가 활성화됐는지 (Table Editor → 해당 테이블 설정)
- [ ] 댓글 작성/조회/삭제 + 잘못된 비밀번호 케이스를 배포 환경에서 테스트했는지
- [ ] `og:url`/`og:image`를 배포 도메인으로 교체했는지
- [ ] 네이버 지도 콘솔에 배포 도메인 Referer를 등록했는지
