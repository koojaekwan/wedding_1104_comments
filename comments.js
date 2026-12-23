/* ==========================================================================
   구재관 ♥ 이채희  |  2026.11.14
   Guestbook — 하객 축하 댓글 (목록 / 작성 / 삭제 / 더보기)
   --------------------------------------------------------------------------
   · DB에 직접 접속하지 않고, Vercel 함수 /api/comments 만 호출합니다.
   · 서버가 없을 때(python http.server 등)도 청첩장 본체는 정상 동작하고,
     댓글 영역만 "불러올 수 없음" 안내가 표시됩니다.
   · 사용자가 입력한 이름/메시지는 innerHTML이 아닌 textContent로 렌더링해
     XSS(스크립트 주입)를 원천 차단합니다. (CODE_GUIDE.md 참고)
   ========================================================================== */
(function () {
  'use strict';

  /* ---- api/comments.js, supabase/schema.sql 과 같은 기준을 유지하세요 ---- */
  var PAGE_SIZE = 20;
  var MESSAGE_MAX = 500;
  var API_URL = '/api/comments';

  var form = document.getElementById('guestbook-form');
  if (!form) { return; } // 댓글 섹션이 없는 페이지에서는 아무 것도 하지 않음

  var authorInput = document.getElementById('guestbook-author');
  var messageInput = document.getElementById('guestbook-message');
  var passwordInput = document.getElementById('guestbook-password');
  var honeypotInput = document.getElementById('guestbook-website');
  var submitBtn = document.getElementById('guestbook-submit');
  var countEl = document.getElementById('guestbook-count');
  var formStatusEl = document.getElementById('guestbook-form-status');
  var listEl = document.getElementById('guestbook-list');
  var emptyEl = document.getElementById('guestbook-empty');
  var statusEl = document.getElementById('guestbook-status');
  var moreBtn = document.getElementById('guestbook-more-btn');

  /* 목록 페이지네이션 상태.
     offset = 지금까지 화면에 올려 둔 댓글 수.
     새 댓글을 맨 앞에 추가하면 offset도 1 늘려 "더보기" 위치가 어긋나지 않게 합니다. */
  var loadedCount = 0;
  var isLoading = false;

  /* ------------------------------------------------------------------------
     날짜 표시: 2026. 11. 14. 오후 5:50
     ------------------------------------------------------------------------ */
  function formatDate(isoString) {
    var date = new Date(isoString);
    if (isNaN(date.getTime())) { return ''; }
    return new Intl.DateTimeFormat('ko-KR', {
      year: 'numeric', month: 'short', day: 'numeric',
      hour: 'numeric', minute: '2-digit'
    }).format(date);
  }

  function setListStatus(message) {
    if (!statusEl) { return; }
    statusEl.textContent = message || '';
    statusEl.hidden = !message;
  }

  function setFormStatus(message) {
    if (!formStatusEl) { return; }
    formStatusEl.textContent = message || '';
  }

  function setFormEnabled(enabled) {
    [authorInput, messageInput, passwordInput, submitBtn].forEach(function (el) {
      if (el) { el.disabled = !enabled; }
    });
  }

  function updateEmptyState() {
    if (emptyEl) { emptyEl.hidden = listEl.children.length > 0; }
  }

  function updateCount() {
    if (countEl) { countEl.textContent = messageInput.value.length + ' / ' + MESSAGE_MAX; }
  }

  /* ------------------------------------------------------------------------
     댓글 1건을 DOM으로 만든다.
     ⚠ 이름/메시지를 innerHTML 문자열에 끼워 넣지 않습니다.
        createElement + textContent 로만 넣어야 <script> 태그를 입력해도
        그대로 텍스트로 표시되어 실행되지 않습니다.
     ------------------------------------------------------------------------ */
  function createCommentElement(comment) {
    var item = document.createElement('li');
    item.className = 'guestbook-item';
    item.dataset.id = comment.id;

    /* --- 머리말: 이름 + 날짜 --- */
    var header = document.createElement('div');
    header.className = 'guestbook-item-head';

    var name = document.createElement('span');
    name.className = 'guestbook-item-author';
    name.textContent = comment.author_name;

    var date = document.createElement('span');
    date.className = 'guestbook-item-date';
    date.textContent = formatDate(comment.created_at);

    header.appendChild(name);
    header.appendChild(date);

    /* --- 본문 --- */
    var message = document.createElement('p');
    message.className = 'guestbook-item-message';
    message.textContent = comment.message;

    item.appendChild(header);
    item.appendChild(message);

    /* --- 삭제 (비밀번호를 설정한 댓글만 버튼 노출) --- */
    if (comment.has_password) {
      item.appendChild(createDeleteArea(comment.id, item));
    }

    return item;
  }

  /* 삭제 버튼 → 비밀번호 입력 폼으로 바뀌고, 확인 시 DELETE /api/comments 호출 */
  function createDeleteArea(commentId, itemEl) {
    var wrap = document.createElement('div');
    wrap.className = 'guestbook-delete-area';

    var toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'guestbook-delete-btn';
    toggleBtn.textContent = '삭제';

    var deleteForm = document.createElement('div');
    deleteForm.className = 'guestbook-delete-form';
    deleteForm.hidden = true;

    var pwInput = document.createElement('input');
    pwInput.type = 'password';
    pwInput.className = 'guestbook-delete-input';
    pwInput.maxLength = 20;
    pwInput.placeholder = '비밀번호';
    pwInput.autocomplete = 'current-password';
    pwInput.setAttribute('aria-label', '댓글 삭제 비밀번호');

    var confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'guestbook-delete-confirm';
    confirmBtn.textContent = '삭제 확인';

    var cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'guestbook-delete-cancel';
    cancelBtn.textContent = '취소';

    var deleteStatus = document.createElement('span');
    deleteStatus.className = 'guestbook-delete-status';
    deleteStatus.setAttribute('role', 'status');

    deleteForm.appendChild(pwInput);
    deleteForm.appendChild(confirmBtn);
    deleteForm.appendChild(cancelBtn);
    deleteForm.appendChild(deleteStatus);

    toggleBtn.addEventListener('click', function () {
      deleteForm.hidden = false;
      toggleBtn.hidden = true;
      pwInput.focus();
    });

    cancelBtn.addEventListener('click', function () {
      deleteForm.hidden = true;
      toggleBtn.hidden = false;
      pwInput.value = '';
      deleteStatus.textContent = '';
    });

    pwInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); confirmBtn.click(); }
    });

    confirmBtn.addEventListener('click', function () {
      var password = pwInput.value;
      if (!password) {
        deleteStatus.textContent = '비밀번호를 입력해 주세요.';
        return;
      }
      confirmBtn.disabled = true;
      deleteStatus.textContent = '삭제 중…';

      fetch(API_URL, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: commentId, password: password })
      })
        .then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            if (!res.ok) { throw new Error(data.error || '삭제에 실패했습니다.'); }
            return data;
          });
        })
        .then(function () {
          itemEl.remove();
          loadedCount = Math.max(0, loadedCount - 1); // "더보기" offset 보정
          updateEmptyState();
        })
        .catch(function (error) {
          deleteStatus.textContent = error.message;
          confirmBtn.disabled = false;
        });
    });

    wrap.appendChild(toggleBtn);
    wrap.appendChild(deleteForm);
    return wrap;
  }

  /* ------------------------------------------------------------------------
     목록 불러오기 (최신순, PAGE_SIZE 개씩)
     ------------------------------------------------------------------------ */
  function loadComments() {
    if (isLoading) { return Promise.resolve(); }
    isLoading = true;
    if (loadedCount === 0) { setListStatus('축하 댓글을 불러오는 중입니다…'); }

    return fetch(API_URL + '?limit=' + PAGE_SIZE + '&offset=' + loadedCount)
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) {
            throw new Error(data.error || '축하 댓글을 불러올 수 없습니다.');
          }
          return data;
        });
      })
      .then(function (comments) {
        var list = Array.isArray(comments) ? comments : [];
        list.forEach(function (comment) {
          listEl.appendChild(createCommentElement(comment));
        });
        loadedCount += list.length;
        setListStatus('');
        updateEmptyState();
        /* 받아 온 개수가 PAGE_SIZE보다 적으면 마지막 페이지 */
        if (moreBtn) { moreBtn.hidden = list.length < PAGE_SIZE; }
      })
      .catch(function (error) {
        /* 로컬에서 python http.server 로만 열었거나, 서버 환경변수가 없을 때 등.
           본문 청첩장은 그대로 보이고 댓글 영역만 안내한다. */
        setListStatus(error.message + ' (로컬에서는 vercel dev 로 실행해 주세요. README 참고)');
        setFormEnabled(false);
        if (moreBtn) { moreBtn.hidden = true; }
      })
      .then(function () { isLoading = false; });
  }

  /* ------------------------------------------------------------------------
     작성 폼 제출
     ------------------------------------------------------------------------ */
  form.addEventListener('submit', function (e) {
    e.preventDefault();

    var authorName = authorInput.value.trim();
    var message = messageInput.value.trim();
    var password = passwordInput.value.trim();

    if (!authorName) { setFormStatus('이름을 입력해 주세요.'); authorInput.focus(); return; }
    if (!message) { setFormStatus('축하 메시지를 입력해 주세요.'); messageInput.focus(); return; }
    if (password && password.length < 4) {
      setFormStatus('비밀번호는 4자 이상 입력해 주세요. (사용하지 않으려면 비워 두세요)');
      passwordInput.focus();
      return;
    }

    submitBtn.disabled = true;
    setFormStatus('축하 글을 남기는 중입니다…');

    fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        author_name: authorName,
        message: message,
        password: password,
        website: honeypotInput ? honeypotInput.value : '' // 허니팟 (봇 확인용)
      })
    })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) { throw new Error(data.error || '등록에 실패했습니다.'); }
          return data;
        });
      })
      .then(function (created) {
        /* 허니팟에 걸린 봇 응답({ ok: true })에는 id가 없으므로 목록에 넣지 않는다 */
        if (created && created.id) {
          listEl.insertBefore(createCommentElement(created), listEl.firstChild);
          loadedCount += 1; // "더보기" offset 보정
          updateEmptyState();
        }
        messageInput.value = '';
        passwordInput.value = '';
        updateCount();
        setFormStatus('축하 글이 등록되었습니다. 감사합니다.');
        setListStatus('');
      })
      .catch(function (error) {
        setFormStatus(error.message);
      })
      .then(function () { submitBtn.disabled = false; });
  });

  messageInput.addEventListener('input', updateCount);

  if (moreBtn) {
    moreBtn.addEventListener('click', function () {
      moreBtn.disabled = true;
      loadComments().then(function () { moreBtn.disabled = false; });
    });
  }

  updateCount();
  updateEmptyState();
  loadComments();
})();
