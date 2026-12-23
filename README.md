# 💌 구재관 ♥ 이채희 모바일 청첩장 (+ 하객 축하 댓글)

2026년 11월 14일(토) 오후 5시 50분, 호텔수성 수성스퀘어 2층 아이비홀에서 열리는 결혼식을 위해 제작한 모바일 웹 청첩장입니다.

기존 정적 청첩장(`wedding_1104`)에 **맨 아래 하객 축하 댓글(Guestbook)** 섹션을 추가한 버전입니다.
댓글은 **Supabase DB에 저장**되며, 사이트는 **Vercel**에 배포하는 것을 전제로 합니다.

> 📖 코드 해설이 필요하면 [`CODE_GUIDE.md`](./CODE_GUIDE.md)를 참고하세요. (구조, 보안 원리, 직접 실험해 볼 과제 포함)

---

## ✨ 주요 기능

### 기존 청첩장 기능

- **메인 커버** — 대표 사진, 신랑·신부 이름, 예식 일시, D-Day 카운터
- **초대 인사말 & 가족 관계** — 인사말과 혼주 성함을 가족관계도 형태로 표시
- **예식 일자 / 실시간 카운트다운** — 11월 캘린더 하이라이트 + 일·시·분·초 실시간 카운트다운
- **오시는 길** — 네이버 지도 API 연동, 길찾기 링크, 자가용·대중교통 안내
- **안내사항** — 연회장 이용 시간, 주차 안내
- **갤러리** — 사진 그리드, "사진 더보기", 클릭 시 좌우 넘기기 가능한 라이트박스
- **마음 전하실 곳 (계좌 안내)** — 아코디언 토글 + 계좌번호 복사 버튼 + 토스트 알림
- **배경음악 재생** — 플로팅 버튼으로 재생/일시정지 (`maybe.mp3`)
- **청첩장 링크 공유** — 링크 복사 / Web Share API
- **스크롤 등장 애니메이션** — `reveal` 클래스 기반 페이드인

### 🆕 하객 축하 댓글 (Guestbook)

- 페이지 맨 아래(계좌 안내 다음, 푸터 위)에 댓글 섹션 추가
- **이름 / 축하 메시지(최대 500자) / 삭제용 비밀번호(선택)** 입력 폼
- 댓글 목록은 **최신순**으로 표시, 20개씩 "**더보기**"로 이어서 불러오기
- **삭제용 비밀번호를 설정한 댓글은 본인이 직접 삭제 가능** (비밀번호는 해시로 저장, 원문은 DB에 없음)
- 스팸 방지: 허니팟 필드 + IP당 분당 요청 횟수 제한 + 서버/DB 이중 검증
- 운영자(신랑·신부)가 부적절한 댓글을 숨길 수 있음 (Supabase Table Editor에서 `is_hidden` 토글)

---

## 🛠️ 기술 스택

| 영역 | 기술 |
| --- | --- |
| 프론트엔드 | HTML5 / CSS3 / Vanilla JavaScript (프레임워크·빌드 없음) |
| 댓글 API | Vercel Serverless Function (`api/comments.js`, Node.js) |
| DB | Supabase (PostgreSQL) + Row Level Security |
| Supabase 클라이언트 | `@supabase/supabase-js` (서버 함수에서만 사용) |
| 지도 | 네이버 지도 API v3 |
| 배포 | Vercel |

### 아키텍처 (왜 이렇게 연결되나요?)

```
하객 브라우저
   │  fetch('/api/comments')
   ▼
Vercel 서버 함수 (api/comments.js)   ← 비밀 키(service_role)는 여기에서만 사용
   │  supabase-js
   ▼
Supabase PostgreSQL (guestbook_comments)  ← RLS 활성화, anon 직접 접근 차단
```

- 비밀 키를 브라우저에 노출하지 않기 위해 **서버 함수를 프록시(중간 다리)로** 사용합니다.
- DB에는 RLS를 켜고 정책을 만들지 않아, `service_role` 키를 가진 서버 함수만 접근할 수 있습니다.
- anon 키는 이 프로젝트에서 사용하지 않습니다.

---

## 🚀 배포 전 준비 (최초 1회)

### 1) Supabase 프로젝트 만들고 테이블 생성

1. [supabase.com](https://supabase.com) 에서 프로젝트 생성
2. 좌측 **SQL Editor** → [`supabase/schema.sql`](./supabase/schema.sql) 파일 전체를 붙여넣고 **Run**
3. `guestbook_comments` 테이블이 생성되었는지 확인 (Table Editor)

### 2) 환경변수 준비

필요한 값 2개: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
(Supabase 대시보드 → **Settings → API** 에서 확인)

> ⚠️ `service_role` 키는 DB를 자유롭게 조작할 수 있는 비밀 키입니다.
> 코드에 하드코딩하거나 git에 커밋하지 마세요. 이 값은 Vercel 환경변수 / 로컬 `.env.local`에만 넣습니다.

### 3) Vercel 배포

1. 이 폴더(`wedding_1104_comments`)를 GitHub 저장소에 올립니다.
2. [vercel.com](https://vercel.com) → **Add New → Project** → 해당 저장소 Import
   - Framework Preset: **Other** (빌드 명령 없음, 정적 파일 그대로 서빙 + `/api` 자동 인식)
3. **Settings → Environment Variables** 에 위 2개 변수를 Production/Preview에 등록
4. Deploy → 발급된 도메인(`https://프로젝트.vercel.app`)으로 접속해 댓글 작성/조회 테스트

### 4) 배포 후 필수 점검

- [ ] `index.html`의 `og:image` / `og:url`을 실제 Vercel 도메인(절대 경로)으로 교체
  (카카오톡 링크 미리보기용. 교체 후 재배포)
- [ ] 네이버 지도 API 콘솔에서 **새 도메인을 허용 목록(Referer)에 추가**했는지 확인
  (기존 GitHub Pages 도메인만 등록되어 있으면 Vercel 도메인에서 지도가 안 뜰 수 있습니다)
- [ ] 실제 댓글 1개 작성 → Supabase Table Editor에 쌓이는지 확인 → 삭제까지 테스트

---

## 💻 로컬에서 실행하기

댓글 API는 Vercel 함수라서, 그냥 정적 서버로는 댓글만 동작하지 않습니다.
Node.js LTS를 설치한 뒤 아래처럼 실행하세요.

```bash
# 1) 의존성 설치 (최초 1회)
npm install

# 2) 환경변수 파일 만들기 (.env.example 복사 후 실제 값으로 교체)
copy .env.example .env.local    # Windows
# cp .env.example .env.local    # macOS/Linux

# 3) Vercel 개발 서버 (정적 페이지 + /api 함수 동시 실행)
npx vercel dev
# → http://localhost:3000
```

> 참고: `python -m http.server` 같은 정적 서버로 열면 청첩장 본체·갤러리·카운트다운 등은
> 정상 동작하고, 댓글 영역만 "불러올 수 없음" 안내가 표시됩니다. (API가 없기 때문)

---

## 📁 폴더 구조

```
wedding_1104_comments/
├── index.html          # 메인 페이지 (댓글 섹션은 푸터 바로 위)
├── style.css           # 기존 청첩장 스타일 (원본과 동일)
├── comments.css        # 🆕 댓글 섹션 스타일
├── script.js           # 기존 인터랙션 (원본과 동일)
├── comments.js         # 🆕 댓글 목록/작성/삭제 (프론트엔드)
├── api/
│   └── comments.js     # 🆕 Vercel 서버리스 함수 (유일한 DB 접근 경로)
├── supabase/
│   └── schema.sql      # 🆕 테이블 + 제약 + RLS 스키마 (SQL Editor 실행용)
├── package.json        # 서버 함수용 의존성 (@supabase/supabase-js, ws)
├── .env.example        # 환경변수 예시 (실제 값은 .env.local / Vercel 설정에)
├── maybe.mp3           # 배경음악
├── pic/                # 웨딩 사진
├── README.md           # 이 문서 (프로젝트 설명 + 배포 가이드)
└── CODE_GUIDE.md       # 코드 해설서 (공부용)
```

---

## ✏️ 커스터마이징 가이드

| 바꾸고 싶은 것 | 위치 |
| --- | --- |
| 신랑·신부 이름, 예식 일시·장소 | `index.html` 상단 meta 태그, `#main-cover`, `#wedding-calendar` |
| 혼주 이름, 가족 관계 | `#intro-greeting`의 `.family-tree` |
| 지도 위치 / 길찾기 링크 | `#wedding-location`, `script.js`의 `VENUE` 상수 |
| 계좌 정보 | `#gift-accounts`의 `data-copy` 속성 |
| 갤러리 사진 | `pic/` 폴더 + `#gallery-section`의 img 경로 |
| 배경음악 | `maybe.mp3` 교체 |
| **댓글 글자 수 제한** | 아래 "꼭 함께 바꿔야 하는 곳" 참고 ⚠️ |
| **댓글 1페이지 개수** | `comments.js`의 `PAGE_SIZE`, `api/comments.js`의 `PAGE_DEFAULT`/`PAGE_MAX` |

> ⚠️ **댓글 제한(이름 20자 / 메시지 500자 / 비밀번호 4~20자)을 바꾸려면 4곳을 모두 맞춰야 합니다.**
> `index.html`(maxlength) · `comments.js` · `api/comments.js` · `supabase/schema.sql`(check 제약 후 SQL 재실행)

---

## 🔐 운영 팁

- **스팸/부적절한 댓글 숨기기**: Supabase 대시보드 → Table Editor → `guestbook_comments` → 해당 행의 `is_hidden`을 `true`로 변경. 목록에서 바로 제외됩니다.
- **댓글 전체 백업**: Table Editor에서 Export(CSV) 가능. 결혼 후에도 기념으로 남겨 두기 좋습니다.
- **비밀번호를 잊은 댓글**은 복구할 수 없습니다 (해시로만 저장되므로 신랑·신부도 원문을 볼 수 없습니다). 직접 삭제가 필요하면 Table Editor에서 행을 지우세요.

## ❓ 문제 해결 (FAQ)

| 증상 | 확인 사항 |
| --- | --- |
| 댓글 영역에 "아직 준비 중입니다" 표시 | 서버 환경변수(`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`)가 Vercel에 등록됐는지, 로컬이면 `.env.local` + `vercel dev`인지 확인 |
| "테이블이 없습니다" 500 오류 | 연결된 Supabase 프로젝트(연동으로 새로 만든 프로젝트일 수 있음)의 SQL Editor에서 `supabase/schema.sql`을 실행했는지 확인. Table Editor에 `guestbook_comments`가 보여야 합니다 |
| "키가 올바르지 않습니다" 500 오류 | `SUPABASE_SERVICE_ROLE_KEY`(또는 secret 키) 값이 그 프로젝트의 키인지 확인. URL의 프로젝트와 키의 프로젝트가 같아야 합니다 |
| 일반 500 오류 | Vercel 대시보드 → Logs에서 `[api/comments]` 줄의 오류 코드/메시지 확인 (키 값은 공유하지 마세요) |
| 로컬에서 댓글만 안 됨 | `python http.server`로는 `/api`가 없으므로 정상입니다. `npx vercel dev`로 실행하세요 |
| 지도가 안 뜸 | 네이버 지도 API 콘솔의 허용 도메인(Referer)에 새 Vercel 도메인 추가 |
| 카카오톡 미리보기 이미지가 없음 | `og:image`/`og:url`이 실제 배포 주소(절대 경로)인지, 배포 후 재배포했는지 확인 |
| "요청이 너무 많습니다" | IP당 분당 10회 제한에 걸린 것입니다. 잠시 후 다시 시도 (같은 와이파이의 하객이 많으면 걸릴 수 있어 제한을 완화하려면 `api/comments.js`의 `MAX_PER_WINDOW` 조정) |

---

## 📄 라이선스

개인 결혼식을 위한 프로젝트로, 별도 라이선스 없이 개인적인 용도로 제작되었습니다.

© 2026 Koo Jae Kwan & Lee Chae Hee. All rights reserved.
