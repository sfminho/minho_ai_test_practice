/* ═══════════════════════════════════════════════════════════
   AI 통합문제 684선 — CBT
   상태는 전부 localStorage. 서버·로그인 없음.
   ═══════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  // ── 설정 ────────────────────────────────────────────────
  var BANK = (typeof QUESTIONS !== 'undefined' && Array.isArray(QUESTIONS)) ? QUESTIONS : [];
  if (!BANK.length) {
    var startButton = document.getElementById('btnStart');
    var startNote = document.getElementById('startNote');
    if (startButton) startButton.disabled = true;
    if (startNote) startNote.textContent = '문항 데이터를 불러오지 못했습니다. questions.js 파일을 확인한 뒤 새로고침해 주세요.';
    console.error('CBT 문항 데이터를 불러오지 못했습니다.');
    return;
  }

  // 내용이 사실상 동일한 문항 묶음 — 한 세션에는 그룹당 하나만 출제한다.
  // questions.js가 DUPLICATE_GROUPS를 함께 내보내면 그것을 사용한다.
  var DUP = (typeof DUPLICATE_GROUPS !== 'undefined' && DUPLICATE_GROUPS) || [];

  var KEY = { session: 'cbt.session', wrong: 'cbt.wrong', theme: 'cbt.theme' };

  var MODES = [
    { id: 'all',   name: '전체 문제',     count: 0 },
    { id: 'r20',   name: '랜덤 20문제',  count: 20 },
    { id: 'r50',   name: '랜덤 50문제',  count: 50 },
    { id: 'r100',  name: '랜덤 100문제', count: 100 },
    { id: 'r200',  name: '랜덤 200문제', count: 200 },
    { id: 'wrong', name: '오답 다시 풀기', count: 0 }
  ];

  var HINTS = {
    multi: '정답을 모두 고르세요',
    order: '순서대로 눌러 주세요',
    short: '답을 직접 입력하세요',
    essay: '서술형 · 스스로 채점'
  };

  // ── 저장소 ──────────────────────────────────────────────
  function load(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }
  function drop(key) {
    try { localStorage.removeItem(key); } catch (e) {}
  }

  // ── 유틸 ────────────────────────────────────────────────
  var byId = {};
  BANK.forEach(function (q) { byId[q.id] = q; });

  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* 중복 그룹에서 무작위로 하나만 남긴다. */
  function dropDuplicates(ids) {
    var banned = {};
    DUP.forEach(function (group) {
      var present = group.filter(function (id) { return ids.indexOf(id) !== -1; });
      if (present.length < 2) return;
      var keep = present[Math.floor(Math.random() * present.length)];
      present.forEach(function (id) { if (id !== keep) banned[id] = true; });
    });
    return ids.filter(function (id) { return !banned[id]; });
  }

  function normalizeText(s) {
    return String(s)
      .toLowerCase()
      .replace(/\s+/g, '')
      .replace(/[`'"()[\]{}.,·]/g, '');
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /* 마크다운 코드 표기만 최소 변환. 그 외 텍스트는 그대로 이스케이프한다. */
  function renderText(s) {
    var out = escapeHtml(s);
    out = out.replace(/```[a-z]*\n([\s\S]*?)```/g, function (_, code) {
      return '<pre><code>' + code.replace(/\n$/, '') + '</code></pre>';
    });
    out = out.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    return out;
  }

  function sameSet(a, b) {
    if (a.length !== b.length) return false;
    var x = a.slice().sort(), y = b.slice().sort();
    return x.every(function (v, i) { return v === y[i]; });
  }
  function sameOrder(a, b) {
    return a.length === b.length && a.every(function (v, i) { return v === b[i]; });
  }

  // ── DOM ─────────────────────────────────────────────────
  var $ = function (id) { return document.getElementById(id); };
  var el = {
    body: document.body, root: document.documentElement,
    barTitle: $('barTitle'), btnExit: $('btnExit'), btnTheme: $('btnTheme'),
    screenStart: $('screenStart'), screenQuiz: $('screenQuiz'), screenDone: $('screenDone'),
    modes: $('modes'), btnStart: $('btnStart'), startNote: $('startNote'),
    btnResume: $('btnResume'), resumeMeta: $('resumeMeta'),
    progCount: $('progCount'), progScore: $('progScore'), progFill: $('progFill'),
    qHint: $('qHint'), qBody: $('qBody'), qChoices: $('qChoices'),
    verdict: $('verdict'), verdictHead: $('verdictHead'),
    verdictAnswer: $('verdictAnswer'), verdictExp: $('verdictExp'), expBlock: $('expBlock'),
    verdictKp: $('verdictKp'), kpBlock: $('kpBlock'),
    selfGrade: $('selfGrade'), selfGradeAsk: $('selfGradeAsk'),
    btnSelfOk: $('btnSelfOk'), btnSelfNo: $('btnSelfNo'),
    btnCheck: $('btnCheck'), btnPrev: $('btnPrev'), btnNext: $('btnNext'),
    doneMode: $('doneMode'), doneRight: $('doneRight'), doneTotal: $('doneTotal'),
    doneLine: $('doneLine'), btnRetryWrong: $('btnRetryWrong'), btnHome: $('btnHome')
  };

  // ── 상태 ────────────────────────────────────────────────
  function validIds(value) {
    if (!Array.isArray(value)) return [];
    var seen = {};
    return value.filter(function (id) {
      if (!byId[id] || seen[id]) return false;
      seen[id] = true;
      return true;
    });
  }

  function validSession(value) {
    if (!value || typeof value !== 'object' || !Array.isArray(value.ids)) return null;
    var oldIndex = Number.isInteger(value.idx) ? value.idx : 0;
    var oldCurrent = value.ids[oldIndex];
    var ids = validIds(value.ids);
    if (!ids.length) return null;
    var currentIndex = ids.indexOf(oldCurrent);
    var idx = currentIndex === -1 ? Math.min(Math.max(oldIndex, 0), ids.length - 1) : currentIndex;
    var results = {};
    var oldResults = value.results && typeof value.results === 'object' ? value.results : {};
    ids.forEach(function (id) { if (oldResults[id]) results[id] = oldResults[id]; });
    return { mode: modeName(value.mode) === '문제 풀이' ? 'all' : value.mode, ids: ids, idx: idx, results: results };
  }

  var wrongIds = validIds(load(KEY.wrong, []));
  var session = validSession(load(KEY.session, null));
  save(KEY.wrong, wrongIds);
  if (session) save(KEY.session, session); else drop(KEY.session);
  var pickedMode = 'r20';
  var draft = null; // 현재 문제에서 아직 확정하지 않은 선택

  // ── 테마 ────────────────────────────────────────────────
  function applyTheme(theme) {
    el.root.setAttribute('data-theme', theme);
    el.btnTheme.setAttribute('aria-label', theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#12141a' : '#f7f8fa');
    save(KEY.theme, theme);
  }
  applyTheme(load(KEY.theme, null) ||
    (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));

  el.btnTheme.addEventListener('click', function () {
    applyTheme(el.root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });

  // ── 화면 전환 ───────────────────────────────────────────
  function show(name) {
    [el.screenStart, el.screenQuiz, el.screenDone].forEach(function (s) {
      s.hidden = true; s.classList.remove('is-on');
    });
    var target = name === 'quiz' ? el.screenQuiz : name === 'done' ? el.screenDone : el.screenStart;
    target.hidden = false;
    void target.offsetWidth;
    target.classList.add('is-on');
    el.btnExit.hidden = (name === 'start');
    el.barTitle.textContent = name === 'start' ? 'AI 통합문제 684선'
      : name === 'done' ? '학습 완료' : modeName(session && session.mode);
    window.scrollTo(0, 0);
  }

  function modeName(id) {
    var m = MODES.filter(function (x) { return x.id === id; })[0];
    return m ? m.name : '문제 풀이';
  }

  // ═══ 시작 화면 ═══════════════════════════════════════════
  function renderModes() {
    el.modes.innerHTML = '';
    MODES.forEach(function (m) {
      var disabled = (m.id === 'wrong' && wrongIds.length === 0);
      if (disabled && pickedMode === 'wrong') pickedMode = 'r20';

      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'mode';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(pickedMode === m.id));
      b.disabled = disabled;

      var tag = '';
      if (m.id === 'wrong') tag = wrongIds.length ? wrongIds.length + '문제' : '없음';
      else if (m.id === 'all') tag = BANK.length + '문제';

      b.innerHTML =
        '<span class="mode__radio"></span>' +
        '<span class="mode__name">' + escapeHtml(m.name) + '</span>' +
        '<span class="mode__tag">' + escapeHtml(tag) + '</span>';

      b.addEventListener('click', function () {
        pickedMode = m.id;
        renderModes();
      });
      el.modes.appendChild(b);
    });

    el.startNote.textContent = pickedMode === 'wrong'
      ? '틀렸던 문제만 모아서 풀어 봅니다.'
      : pickedMode === 'all'
        ? '처음부터 순서대로 풀어 봅니다.'
        : '문제 순서는 매번 새로 섞입니다.';
  }

  function renderResume() {
    if (!session || session.idx >= session.ids.length) {
      el.btnResume.hidden = true;
      return;
    }
    el.btnResume.hidden = false;
    el.resumeMeta.textContent =
      modeName(session.mode) + ' · ' + (session.idx + 1) + ' / ' + session.ids.length + '문제째';
  }

  function buildIds(mode) {
    if (mode === 'wrong') {
      return dropDuplicates(shuffle(wrongIds.filter(function (id) { return byId[id]; })));
    }
    var all = BANK.map(function (q) { return q.id; });
    if (mode === 'all') return dropDuplicates(all);

    var n = MODES.filter(function (m) { return m.id === mode; })[0].count;
    return dropDuplicates(shuffle(all)).slice(0, n);
  }

  function startSession(mode) {
    var ids = buildIds(mode);
    if (!ids.length) return;
    session = { mode: mode, ids: ids, idx: 0, results: {} };
    save(KEY.session, session);
    draft = null;
    show('quiz');
    renderQuestion();
  }

  el.btnStart.addEventListener('click', function () { startSession(pickedMode); });
  el.btnResume.addEventListener('click', function () {
    draft = null;
    show('quiz');
    renderQuestion();
  });

  el.btnExit.addEventListener('click', function () {
    if (session) save(KEY.session, session);
    draft = null;
    renderModes();
    renderResume();
    show('start');
  });

  // ═══ 문제 풀이 ═══════════════════════════════════════════
  function current() { return byId[session.ids[session.idx]]; }
  function result() { return session.results[current().id] || null; }

  function renderQuestion() {
    var q = current();
    var res = result();
    var total = session.ids.length;

    // 진행률
    el.progCount.textContent = '문제 ' + (session.idx + 1) + ' / ' + total;
    el.progFill.style.width = ((session.idx + 1) / total * 100) + '%';
    var done = Object.keys(session.results).length;
    var right = countRight();
    el.progScore.textContent = done ? ('맞은 문제 ' + right + '개') : '';

    // 유형 안내
    if (HINTS[q.type]) { el.qHint.textContent = HINTS[q.type]; el.qHint.hidden = false; }
    else { el.qHint.hidden = true; }

    el.qBody.innerHTML = renderText(q.question);

    draft = res ? res.picked : (q.type === 'short' ? '' : []);
    renderInput(q, res);

    if (res) showVerdict(q, res); else hideVerdict();

    el.btnPrev.disabled = (session.idx === 0);
    updateActions(q, res);
  }

  function renderInput(q, res) {
    el.qChoices.innerHTML = '';

    if (q.type === 'essay') {
      var note = document.createElement('div');
      note.className = 'essaynote';
      note.textContent = res
        ? '모범답안을 확인했습니다.'
        : '머릿속으로 답을 정리한 뒤 아래 "정답 확인"을 눌러 모범답안과 비교해 보세요.';
      el.qChoices.appendChild(note);
      return;
    }

    if (q.type === 'short') {
      var input = document.createElement('input');
      input.type = 'text';
      input.className = 'shortin';
      input.placeholder = '답을 입력하세요';
      input.autocomplete = 'off';
      input.value = res ? res.picked : '';
      input.disabled = !!res;
      input.addEventListener('input', function () {
        draft = input.value;
        updateActions(q, result());
      });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !result() && input.value.trim()) check();
      });
      el.qChoices.appendChild(input);
      return;
    }

    q.choices.forEach(function (text, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'choice';
      b.disabled = !!res;

      var picked = res ? res.picked : draft;
      var pos = picked.indexOf(i);

      // 번호 배지: order 유형은 누른 순서를 표시한다.
      var label = (q.type === 'order' && pos !== -1) ? String(pos + 1) : String(i + 1);
      b.innerHTML =
        '<span class="choice__num">' + label + '</span>' +
        '<span class="choice__text">' + renderText(text) + '</span>';

      if (!res && pos !== -1) b.classList.add('is-picked');

      if (res) markChoice(b, q, i, res);
      else b.addEventListener('click', function () { pickChoice(q, i); });

      el.qChoices.appendChild(b);
    });
  }

  /* 채점 표시 — 정답 보기에는 왼쪽 세로 획, 배지는 ✓ / ✗ 로 바뀐다. */
  function markChoice(node, q, i, res) {
    var isAnswer = q.answer.indexOf(i) !== -1;
    var wasPicked = res.picked.indexOf(i) !== -1;
    var num = node.querySelector('.choice__num');

    if (q.type === 'order') {
      var correctPos = q.answer.indexOf(i);
      var pickedPos = res.picked.indexOf(i);
      node.classList.add(correctPos === pickedPos ? 'is-correct' : 'is-wrong');
      num.textContent = String(correctPos + 1);
      return;
    }

    if (isAnswer && wasPicked) {
      node.classList.add('is-correct');
      num.innerHTML = '<svg viewBox="0 0 20 20"><path d="m4.5 10.5 3.5 3.5 7.5-8"/></svg>';
    } else if (isAnswer) {
      node.classList.add('is-missed');
    } else if (wasPicked) {
      node.classList.add('is-wrong');
      num.innerHTML = '<svg viewBox="0 0 20 20"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/></svg>';
    }
  }

  function pickChoice(q, i) {
    if (q.type === 'single') {
      draft = [i];
    } else if (q.type === 'multi') {
      var at = draft.indexOf(i);
      if (at === -1) draft.push(i); else draft.splice(at, 1);
    } else if (q.type === 'order') {
      var pos = draft.indexOf(i);
      if (pos === -1) draft.push(i); else draft.splice(pos, 1);
    }
    renderInput(q, null);
    updateActions(q, null);
  }

  function hasInput(q) {
    if (q.type === 'essay') return true;
    if (q.type === 'short') return String(draft || '').trim().length > 0;
    if (q.type === 'order') return draft.length === q.choices.length;
    return draft.length > 0;
  }

  function updateActions(q, res) {
    var last = (session.idx === session.ids.length - 1);
    if (res) {
      el.btnCheck.hidden = true;
      el.btnNext.disabled = false;
      el.btnNext.querySelector('span').textContent = last ? '결과 보기' : '다음 문제';
    } else {
      el.btnCheck.hidden = false;
      el.btnCheck.disabled = !hasInput(q);
      el.btnNext.disabled = true;
      el.btnNext.querySelector('span').textContent = last ? '결과 보기' : '다음 문제';
    }
  }

  // ── 채점 ────────────────────────────────────────────────
  function grade(q, picked) {
    if (q.type === 'single' || q.type === 'multi') return sameSet(picked, q.answer);
    if (q.type === 'order') return sameOrder(picked, q.answer);
    if (q.type === 'short') return normalizeText(picked) === normalizeText(q.answer[0]);
    return null; // essay — 자가채점
  }

  function check() {
    var q = current();
    var picked = (q.type === 'short') ? String(draft || '').trim() : draft.slice();
    var ok = grade(q, picked);

    var res = { picked: picked, correct: ok, self: (ok === null) };
    session.results[q.id] = res;

    if (ok === true) removeWrong(q.id);
    if (ok === false) addWrong(q.id);

    save(KEY.session, session);
    renderInput(q, res);
    showVerdict(q, res);
    updateActions(q, res);
    renderQuestionMetaOnly();
  }

  function answerText(q) {
    if (q.type === 'short' || q.type === 'essay') return q.answer[0];
    if (q.type === 'order') {
      return q.answer.map(function (i, n) { return (n + 1) + '. ' + q.choices[i]; }).join('\n');
    }
    return q.answer.map(function (i) { return (i + 1) + '. ' + q.choices[i]; }).join('\n');
  }

  function showVerdict(q, res) {
    el.verdict.hidden = false;

    if (res.correct === true) {
      el.verdictHead.textContent = '정답입니다';
      el.verdictHead.className = 'verdict__head is-ok';
    } else if (res.correct === false) {
      el.verdictHead.textContent = '오답입니다';
      el.verdictHead.className = 'verdict__head is-no';
    } else {
      el.verdictHead.textContent = '모범답안을 확인하세요';
      el.verdictHead.className = 'verdict__head';
    }

    el.verdictAnswer.innerHTML = renderText(answerText(q));

    if (q.explanation) {
      el.verdictExp.innerHTML = renderText(q.explanation);
      el.expBlock.hidden = false;
    } else { el.expBlock.hidden = true; }

    if (q.keyPoint) {
      el.verdictKp.textContent = q.keyPoint;
      el.kpBlock.hidden = false;
    } else { el.kpBlock.hidden = true; }

    // 자가채점: 서술형은 항상, 단답은 오답 판정일 때 구제 수단으로 제공한다.
    if (q.type === 'essay' && res.self) {
      el.selfGradeAsk.textContent = '모범답안과 비교했을 때 어떤가요?';
      el.btnSelfOk.textContent = '맞음';
      el.selfGrade.hidden = false;
    } else if (q.type === 'short' && res.correct === false) {
      el.selfGradeAsk.textContent = '표현만 다를 뿐 맞았다면 직접 정정할 수 있습니다.';
      el.btnSelfOk.textContent = '그래도 맞음';
      el.selfGrade.hidden = false;
    } else {
      el.selfGrade.hidden = true;
    }
  }

  function hideVerdict() { el.verdict.hidden = true; el.selfGrade.hidden = true; }

  function selfGrade(ok) {
    var q = current();
    var res = session.results[q.id];
    if (!res) return;
    res.correct = ok;
    res.self = false;
    if (ok) removeWrong(q.id); else addWrong(q.id);
    save(KEY.session, session);
    showVerdict(q, res);
    renderQuestionMetaOnly();
  }

  function renderQuestionMetaOnly() {
    var done = Object.keys(session.results).length;
    el.progScore.textContent = done ? ('맞은 문제 ' + countRight() + '개') : '';
  }

  el.btnSelfOk.addEventListener('click', function () { selfGrade(true); });
  el.btnSelfNo.addEventListener('click', function () { selfGrade(false); });

  // ── 오답 목록 ───────────────────────────────────────────
  function addWrong(id) {
    if (wrongIds.indexOf(id) === -1) { wrongIds.push(id); save(KEY.wrong, wrongIds); }
  }
  function removeWrong(id) {
    var at = wrongIds.indexOf(id);
    if (at !== -1) { wrongIds.splice(at, 1); save(KEY.wrong, wrongIds); }
  }
  function countRight() {
    return Object.keys(session.results).filter(function (k) {
      return session.results[k].correct === true;
    }).length;
  }

  // ── 이동 ────────────────────────────────────────────────
  el.btnCheck.addEventListener('click', check);

  el.btnPrev.addEventListener('click', function () {
    if (session.idx === 0) return;
    session.idx--;
    save(KEY.session, session);
    renderQuestion();
  });

  el.btnNext.addEventListener('click', function () {
    if (session.idx === session.ids.length - 1) { finish(); return; }
    session.idx++;
    save(KEY.session, session);
    renderQuestion();
  });

  document.addEventListener('keydown', function (e) {
    if (el.screenQuiz.hidden) return;
    if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key === 'ArrowLeft' && !el.btnPrev.disabled) el.btnPrev.click();
    if (e.key === 'ArrowRight' && !el.btnNext.disabled) el.btnNext.click();
    if (e.key === 'Enter' && !el.btnCheck.hidden && !el.btnCheck.disabled) el.btnCheck.click();
  });

  // ── 완료 ────────────────────────────────────────────────
  function finish() {
    var total = session.ids.length;
    var right = countRight();
    var missed = session.ids.filter(function (id) {
      var r = session.results[id];
      return r && r.correct === false;
    });

    el.doneMode.textContent = modeName(session.mode);
    el.doneRight.textContent = String(right);
    el.doneTotal.textContent = ' / ' + total;

    if (right === total) {
      el.doneLine.textContent = '전부 맞혔습니다. 다음 범위로 넘어가도 좋겠습니다.';
    } else {
      el.doneLine.textContent = '틀린 ' + missed.length + '문제는 오답으로 저장했습니다.';
    }
    el.btnRetryWrong.hidden = (wrongIds.length === 0);

    drop(KEY.session);
    session = null;
    renderModes();
    renderResume();
    show('done');
  }

  el.btnRetryWrong.addEventListener('click', function () { startSession('wrong'); });
  el.btnHome.addEventListener('click', function () { show('start'); });

  // ── 초기화 ──────────────────────────────────────────────
  renderModes();
  renderResume();
  show('start');
})();
