-- ==========================================================================
-- 하객 축하 댓글 (guestbook_comments) 테이블
-- Supabase 대시보드 → SQL Editor 에 이 파일 전체를 붙여넣고 Run 하세요.
--
-- 설계 요약 (자세한 해설은 CODE_GUIDE.md 참고):
--   · 브라우저는 DB에 직접 접속하지 않습니다.
--   · Vercel 서버리스 함수(/api/comments.js)가 service_role 키로만 접속합니다.
--   · RLS를 켜고 정책을 만들지 않으므로 anon/authenticated 역할은 모두 차단되고,
--     RLS를 우회하는 service_role만 읽고/쓰고/지울 수 있습니다.
-- ==========================================================================

create table if not exists public.guestbook_comments (
  -- 댓글 고유 ID (UUID 자동 생성)
  id            uuid primary key default gen_random_uuid(),

  -- 작성자 이름: 공백 제거 후 1~20자
  author_name   text not null
                check (char_length(btrim(author_name)) between 1 and 20),

  -- 축하 메시지: 공백 제거 후 1~500자 (api/comments.js, comments.js 와 동일 기준)
  message       text not null
                check (char_length(btrim(message)) between 1 and 500),

  -- 삭제용 비밀번호 해시. 형식: "<salt>:<scrypt 해시>" (평문은 절대 저장하지 않음)
  -- 비밀번호를 설정하지 않은 댓글은 null 이며, 삭제할 수 없습니다.
  password_hash text,

  -- 운영자(신랑·신부)가 부적절한 댓글을 숨길 때 사용합니다.
  -- Supabase 대시보드 Table Editor에서 true 로 바꾸면 목록에서 제외됩니다.
  is_hidden     boolean not null default false,

  -- 작성 시각 (DB 서버 시간, timestamptz)
  created_at    timestamptz not null default now()
);

-- 최신 댓글부터 보여주는 목록 조회(ORDER BY created_at DESC)를 빠르게 합니다.
create index if not exists guestbook_comments_created_at_idx
  on public.guestbook_comments (created_at desc);

-- RLS 활성화 + 정책 없음 = anon/authenticated 전면 차단 (service_role만 허용)
alter table public.guestbook_comments enable row level security;

-- (선택) 테스트용 댓글은 SQL Editor에서 아래처럼 직접 넣어 확인할 수 있습니다.
-- insert into public.guestbook_comments (author_name, message)
-- values ('테스트', '결혼을 축하합니다!');
