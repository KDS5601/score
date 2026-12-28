'use strict';

window.i18n = (() => {
  const messages = {
    ko: {
      start: 'START', pause: 'PAUSE', resume: 'RESUME', stop: 'STOP', restore: '직전 경기 불러오기',
      elapsed: '경과 시간', started: '시작 시각', mini: '미니', regular: '정규', ranking: '랭킹', rankingLong: '랭킹',
      modeLabel: '경기 방식', camera: '과녁 카메라', menu: '경기 시작', summary: '경기 요약',
      totalScore: 'TOTAL SCORE', average: '평균', current: '현재 엔드', scorecard: '점수표',
      end: '엔드', total: '합계', endTotal: '계', footer: '합계', setTotal: '세트 계', set: '{n}세트', confirm: '확인',
      language: '언어 / Language', count: '{n}회', scoreLabel: '{end}엔드 {shot}발 점수', editEnd: '{end}엔드 점수 수정',
      scoreHint: '0~10의 정수 또는 X를 입력하세요. 빈칸은 0점입니다.', scoreWarning: '0~10의 정수 또는 X만 입력하세요.',
      cameraConnecting: '카메라 연결 중', cameraPermission: '카메라 사용 권한이 필요합니다', cameraUnavailable: '카메라를 연결할 수 없습니다',
      storageWarning: '브라우저 저장이 차단되어 이 탭에서만 불러올 수 있습니다.',
      cameraPreview: '과녁 카메라 미리보기', advertisement: '매장 광고', adPlaceholder: '지금 이 자리 광고주 모집'
    },
    en: {
      start: 'START', pause: 'PAUSE', resume: 'RESUME', stop: 'STOP', restore: 'LOAD LAST GAME',
      elapsed: 'Elapsed', started: 'Started', mini: 'MINI', regular: 'REGULAR', ranking: 'RANKING', rankingLong: 'RANKING',
      modeLabel: 'Game mode', camera: 'Target camera', menu: 'Start game', summary: 'Match summary',
      totalScore: 'TOTAL SCORE', average: 'Average', current: 'CURRENT END', scorecard: 'SCORECARD',
      end: 'END', total: 'TOTAL', endTotal: 'TOTAL', footer: 'SUM', setTotal: 'SET TOTAL', set: 'SET {n}', confirm: 'CONFIRM',
      language: 'Language', count: '{n}', scoreLabel: 'End {end}, arrow {shot} score', editEnd: 'Edit end {end}',
      scoreHint: 'Enter an integer from 0 to 10 or X. A blank counts as 0.', scoreWarning: 'Enter a whole number from 0 to 10 or X.',
      cameraConnecting: 'Connecting camera', cameraPermission: 'Camera permission is required', cameraUnavailable: 'Unable to connect the camera',
      storageWarning: 'Browser storage is blocked. This game can only be restored in this tab.',
      cameraPreview: 'Preview target camera', advertisement: 'Store advertisement', adPlaceholder: 'Advertise here'
    },
    zh: {
      start: '开始', pause: '暂停', resume: '继续', stop: '结束', restore: '载入上一场',
      elapsed: '用时', started: '开始时间', mini: '迷你', regular: '标准', ranking: '排名', rankingLong: '排名',
      modeLabel: '比赛模式', camera: '靶面摄像头', menu: '开始比赛', summary: '比赛概要',
      totalScore: '总分', average: '平均', current: '当前轮次', scorecard: '计分表',
      end: '轮次', total: '合计', endTotal: '合计', footer: '合计', setTotal: '组总分', set: '第{n}组', confirm: '确认',
      language: '语言 / Language', count: '{n}次', scoreLabel: '第{end}轮第{shot}箭得分', editEnd: '修改第{end}轮得分',
      scoreHint: '请输入 0 到 10 的整数或 X。空白按 0 分计算。', scoreWarning: '请输入 0 到 10 的整数或 X。',
      cameraConnecting: '正在连接摄像头', cameraPermission: '需要摄像头使用权限', cameraUnavailable: '无法连接摄像头',
      storageWarning: '浏览器存储被禁用，仅可在此标签页恢复比赛。',
      cameraPreview: '预览靶面摄像头', advertisement: '店内广告', adPlaceholder: '广告位招租'
    },
    ja: {
      start: 'スタート', pause: '一時停止', resume: '再開', stop: '終了', restore: '前回の記録を読込',
      elapsed: '経過時間', started: '開始時刻', mini: 'ミニ', regular: '通常', ranking: 'ランク', rankingLong: 'ランキング',
      modeLabel: 'ゲームモード', camera: '的のカメラ', menu: 'ゲーム開始', summary: '試合概要',
      totalScore: '総得点', average: '平均', current: '現在のエンド', scorecard: 'スコア表',
      end: 'エンド', total: '合計', endTotal: '合計', footer: '合計', setTotal: 'セット計', set: '第{n}セット', confirm: '確認',
      language: '言語 / Language', count: '{n}回', scoreLabel: '第{end}エンド {shot}射目の得点', editEnd: '第{end}エンドを編集',
      scoreHint: '0～10の整数またはXを入力してください。空欄は0点です。', scoreWarning: '0～10の整数またはXを入力してください。',
      cameraConnecting: 'カメラに接続中', cameraPermission: 'カメラの使用許可が必要です', cameraUnavailable: 'カメラに接続できません',
      storageWarning: 'ブラウザの保存が無効です。このタブ内でのみ復元できます。',
      cameraPreview: '的のカメラをプレビュー', advertisement: '店内広告', adPlaceholder: '広告募集中'
    }
  };
  let locale = 'ko';
  try {
    const saved = localStorage.getItem('robin-hood.language');
    if (Object.hasOwn(messages, saved)) locale = saved;
  } catch { /* Language selection still works when storage is unavailable. */ }

  function t(key, values = {}) {
    return (messages[locale][key] ?? messages.ko[key] ?? key)
      .replace(/\{(\w+)\}/g, (_, name) => values[name] ?? '');
  }

  // Keep the staff controls and the start screen's mode names in Korean.
  const staffText = key => messages.ko[key];
  const label = (element, key) => element.closest('.controls, .menu-modes') ? staffText(key) : t(key);

  function apply() {
    document.documentElement.lang = locale === 'zh' ? 'zh-Hans' : locale;
    document.querySelectorAll('[data-i18n]').forEach(element => {
      element.textContent = label(element, element.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-aria]').forEach(element => {
      element.setAttribute('aria-label', label(element, element.dataset.i18nAria));
    });
    document.querySelectorAll('[data-language]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.language === locale));
    });
    document.getElementById('quick-language').value = locale;
    const ad = document.querySelector('#slides img');
    if (ad) ad.alt = t('advertisement');
  }

  function setLocale(value) {
    if (!Object.hasOwn(messages, value) || value === locale) return;
    locale = value;
    try { localStorage.setItem('robin-hood.language', locale); } catch { /* Optional preference. */ }
    apply();
    window.dispatchEvent(new Event('languagechange'));
  }

  document.querySelectorAll('[data-language]').forEach(button => {
    button.addEventListener('click', () => setLocale(button.dataset.language));
  });
  document.getElementById('quick-language').addEventListener('change', event => setLocale(event.target.value));
  apply();
  return { t, staffText, setLocale, get locale() { return locale; } };
})();
