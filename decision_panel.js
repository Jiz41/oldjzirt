// decision_panel.js — 「買い/見」ティア・買い目8点・確率・配分電卓・上を切る線のUI描画。
// keirin_logic.js のスコア計算・買い目生成ロジックには触れない。読み取り専用（app.lastCalcResult / CalculationSnapshot / DOM入力値）。
// 依存: decision_core.js（先に読み込まれていること）
(function () {
  'use strict';

  var PANEL_ID = 'decision-panel';
  var BUDGET_INPUT_ID = 'decision-budget';
  var ALLOC_MODE_NAME = 'decision-alloc-mode';
  var CUT_SWITCH_ID = 'decision-cut-switch';
  var CUT_FETCH_BTN_ID = 'decision-cut-fetch-btn';
  var CUT_STATUS_ID = 'decision-cut-status';

  // --- 上を切る線（段3）: 10分前オッズで三連単100倍以上・二車単50倍以上の券を切る ---
  var UPPER_CUT = { sanrentan_min: 100, nisyatan_min: 50 };
  var ODDS_ENDPOINT = 'https://keirin-t10.matchmaker-worker.workers.dev/odds';
  var CUT_SWITCH_STORAGE_KEY = 'upperCutLineOn';

  // 10分前オッズ・切りの状態（レースが変わったらリセット）。render()外から参照するため関数スコープ外に置く。
  var cutState = { raceId: null, oddsMap: {}, fetched: false, fetchedAt: null, status: null };

  function cutStatusText() {
    if (cutState.status === 'ok') return cutState.fetchedAt ? ('取得時刻: ' + cutState.fetchedAt) : '取り込みました';
    if (cutState.status === 'not_fetched') return '10分前オッズはまだありません（8点のまま）';
    if (cutState.status === 'failed') return '取り込めませんでした（8点のまま）';
    return '';
  }

  function readCutSwitchPref() {
    try {
      var v = window.localStorage.getItem(CUT_SWITCH_STORAGE_KEY);
      if (v === null) return true; // 既定ON
      return v === '1';
    } catch (e) {
      return true;
    }
  }

  function writeCutSwitchPref(on) {
    try {
      window.localStorage.setItem(CUT_SWITCH_STORAGE_KEY, on ? '1' : '0');
    } catch (e) {
      // localStorage不可でも動作は継続
    }
  }

  function ticketKey(t) {
    return (t.type === 'nisyatan' ? 'n' : 's') + ':' + t.cars.join('-');
  }

  // 券1枚を切るか判定する。オッズが有限数でない場合は切らない。
  function classifyCut(ticket, odds) {
    if (typeof odds !== 'number' || !isFinite(odds)) return false;
    if (ticket.type === 'nisyatan') return odds >= UPPER_CUT.nisyatan_min;
    return odds >= UPPER_CUT.sanrentan_min;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function ensurePanelContainer() {
    var existing = document.getElementById(PANEL_ID);
    if (existing) return existing;
    var container = document.getElementById('results-container');
    if (!container) return null;
    var el = document.createElement('div');
    el.id = PANEL_ID;
    // 「予想結果・推奨買い目」の結果欄（.result-section）の先頭に入れ込む。見つからなければ従来どおりコンテナ先頭。
    var section = container.querySelector('.result-section');
    if (section) {
      section.insertBefore(el, section.firstChild);
    } else {
      el.className = 'result-section';
      container.insertBefore(el, container.firstChild);
    }
    return el;
  }

  var TIER_COLORS = {
    'A': 'var(--gold, #ffb62e)',
    'B': 'var(--neon-a, #39ffb0)',
    'C': 'var(--muted, #979aa6)',
  };

  function renderHistoryTable(letter) {
    var hist = DecisionCore.TIER_HISTORY[letter];
    if (!hist) return '';
    var rows = hist.rows.map(function (r) {
      if (r.note) {
        return '<tr><td>' + escapeHtml(r.period) + '</td><td colspan="2">' + escapeHtml(r.note) + '</td></tr>';
      }
      return '<tr><td>' + escapeHtml(r.period) + '</td><td>n=' + r.n + '</td><td>回収率 ' + r.roi + '%</td></tr>';
    }).join('');
    return '<h4 style="margin-top:12px; font-size:0.85em; color:#ccc;">過去実績（' + escapeHtml(letter) + '）</h4>' +
      '<table style="width:100%; font-size:0.78em; color:#aaa; border-collapse:collapse; margin-top:6px;">' + rows + '</table>' +
      '<p style="font-size:0.72em; color:#777; margin:4px 0 0;">※この実績は旧の買い目構成（2026-10-18まで）での値です。現在の買い目（Aが頭の三連単6点＋二車単B-A,B-C）は台帳で検証中で、この表は当てはまりません。</p>';
  }

  // perTicket: DecisionCore.computeProbabilities().perTicket
  // amounts: 配分額の配列（perTicketと同順）、null可
  // lineOn: 上を切る線スイッチの状態
  // oddsMap/fetched: cutState由来（10分前オッズ・取り込み済みか）
  function renderTicketsTable(perTicket, amounts, lineOn, oddsMap, fetched) {
    var rows = perTicket.map(function (t, idx) {
      var kind = t.type === 'nisyatan' ? '二車単' : '三連単';
      var combo = t.cars.join('-');
      var probPct = (t.prob * 100).toFixed(2) + '%';
      var key = ticketKey(t);
      var odds = Object.prototype.hasOwnProperty.call(oddsMap, key) ? oddsMap[key] : null;
      var oddsDisplay = (typeof odds === 'number' && isFinite(odds)) ? odds.toFixed(1) + '倍' : '未取得';
      var isCut = lineOn && classifyCut(t, odds);
      var isUnknown = lineOn && fetched && (typeof odds !== 'number' || !isFinite(odds));

      var amount;
      if (isCut) {
        amount = '0円（切り）';
      } else if (amounts) {
        amount = amounts[idx] > 0 ? (amounts[idx] + '円') : '0円（配分なし）';
      } else {
        amount = '';
      }

      var rowStyle = isCut ? ' style="opacity:0.45; text-decoration:line-through;"' : '';
      var noteHtml = '';
      if (isCut) {
        var minVal = t.type === 'nisyatan' ? UPPER_CUT.nisyatan_min : UPPER_CUT.sanrentan_min;
        noteHtml = '<div style="text-decoration:none; font-size:0.72em; color:#c99;">切り: 10分前 ' + odds.toFixed(1) + '倍（線' + minVal + '倍以上）</div>';
      } else if (isUnknown) {
        noteHtml = '<div style="font-size:0.72em; color:#999;">未取得（切っていません）</div>';
      }

      return '<tr' + rowStyle + '>' +
        '<td style="padding:4px 6px;">' + escapeHtml(kind) + '</td>' +
        '<td style="padding:4px 6px; font-weight:bold;">' + escapeHtml(combo) + noteHtml + '</td>' +
        '<td style="padding:4px 6px; color:#bba060;">' + probPct + '</td>' +
        '<td style="padding:4px 6px; color:#8fdde6; font-weight:bold;">' + escapeHtml(oddsDisplay) + '</td>' +
        (amounts ? '<td style="padding:4px 6px;">' + amount + '</td>' : '') +
        '</tr>';
    }).join('');
    var header = '<tr style="color:#888; font-size:0.78em;"><th style="text-align:left; padding:4px 6px;">券種</th><th style="text-align:left; padding:4px 6px;">買い目</th><th style="text-align:left; padding:4px 6px;">的中確率</th><th style="text-align:left; padding:4px 6px;">10分前オッズ</th>' +
      (amounts ? '<th style="text-align:left; padding:4px 6px;">配分</th>' : '') + '</tr>';
    return '<table style="width:100%; border-collapse:collapse; font-size:0.85em;">' + header + rows + '</table>' +
      '<p style="font-size:0.72em; color:#777; margin:4px 0 0;">※上を切る線: 10分前オッズが三連単100倍以上・二車単50倍以上の券は切ります（切った分の金額は他の券へ配分しません）。</p>';
  }

  function computeDecisionData() {
    if (typeof App === 'undefined' || !App.lastCalcResult || !App.lastCalcResult.relations) return null;
    // CalculationSnapshot は keirin_logic.js の即時実行関数内の変数で外から見えない。公開APIの写しを使う。
    if (typeof App.getCurrentCoefficients !== 'function') return null;
    var snap = App.getCurrentCoefficients() || {};

    var relations = App.lastCalcResult.relations;
    var base = (snap.scores && snap.scores.base) || [];
    var seitenScores = (snap.scores && snap.scores.final && snap.scores.final.seiten) || {};
    var lines = snap.lines || [];

    if (base.length === 0 || Object.keys(seitenScores).length === 0) return null;

    var activePlayerIds = base.map(function (p) { return p.id; });

    var seitenR = relations.seiten || {};
    var top3CarIds = [seitenR.r0, seitenR.r1, seitenR.r2]
      .filter(Boolean)
      .map(function (p) { return p.id; });
    var lObj = relations.kouten ? relations.kouten.L : null;
    var lCarId = lObj ? lObj.id : null;

    var labelToCar = DecisionCore.deriveLabels({
      activePlayerIds: activePlayerIds,
      seitenScores: seitenScores,
      top3CarIds: top3CarIds,
      lCarId: lCarId,
    });

    var tickets = DecisionCore.buildTickets(labelToCar, lines);

    var raceTypeEl = document.getElementById('race-type');
    var windSpeedEl = document.getElementById('wind-speed');
    var grade = raceTypeEl ? raceTypeEl.value : 'a-kyu';
    var windSpeed = windSpeedEl ? (parseFloat(windSpeedEl.value) || 0) : 0;
    var beta = (snap && snap.bank && snap.bank.beta) ? snap.bank.beta : 1.0;
    var effWindSpeed = windSpeed * beta;

    var s1Player = base.find(function (p) { return p.id === labelToCar.s1; });
    var s1Style = s1Player ? s1Player.style : null;

    var lLine = lines.find(function (line) { return line.indexOf(labelToCar.L) !== -1; });
    var lIsSingle = labelToCar.L === null ? true : (lLine ? lLine.length === 1 : true);

    var numLines = lines.filter(function (line) { return line.length > 0; }).length;

    var tierResult = DecisionCore.judgeTier({
      s1Style: s1Style,
      lIsSingle: lIsSingle,
      grade: grade,
      numLines: numLines,
      windSpeed: effWindSpeed,
    });

    var probResult = DecisionCore.computeProbabilities(seitenScores, grade, tickets);

    return {
      labelToCar: labelToCar,
      tickets: tickets,
      tierResult: tierResult,
      probResult: probResult,
      grade: grade,
      windSpeed: windSpeed,
      effWindSpeed: effWindSpeed,
      numLines: numLines,
      raceId: (snap && snap.race_id) || '',
    };
  }

  function render() {
    var panel = ensurePanelContainer();
    if (!panel) return;
    var data = computeDecisionData();
    if (!data) {
      panel.innerHTML = '<h3>🎯 買い/見 判定・配分電卓</h3><p style="color:#999; font-size:0.85em;">計算結果がまだありません。「予想を計算」を実行してください。</p>';
      return;
    }

    // レースが変わったら取り込み済みの10分前オッズを破棄する。
    if (cutState.raceId !== data.raceId) {
      cutState.raceId = data.raceId;
      cutState.oddsMap = {};
      cutState.fetched = false;
      cutState.fetchedAt = null;
      cutState.status = null;
    }

    var tier = data.tierResult.tier;
    var letter = data.tierResult.letter;
    var subLabel = data.tierResult.subLabel;
    var cautions = data.tierResult.cautions || [];
    var color = TIER_COLORS[letter] || '#aaa';

    var headerHtml = '<h3 style="margin-bottom:4px;">🎯 買い/見 判定・配分電卓</h3>' +
      '<div style="display:flex; align-items:center; gap:10px; margin:8px 0;">' +
      '<span style="font-size:3.6em; font-weight:800; line-height:1; color:' + color + '; font-family:monospace;">' + escapeHtml(letter) + '</span>' +
      '<div><span style="font-size:1em; color:' + color + ';">' + escapeHtml(subLabel) + '</span></div>' +
      '</div>';

    cautions.forEach(function (c) {
      headerHtml += '<p style="font-size:0.78em; color:var(--gold, #ffb62e);">⚠ ' + escapeHtml(c) + '</p>';
    });

    if (letter === 'C') {
      headerHtml += '<p style="font-size:0.78em; color:#999;">理由: ' + data.tierResult.reasons.map(escapeHtml).join(' / ') + '</p>';
    }

    headerHtml += renderHistoryTable(letter);

    var perTicket = data.probResult.perTicket;
    var totalProb = data.probResult.totalProb;

    var budgetInput = '<div style="margin-top:14px;">' +
      '<label style="font-size:0.85em; color:#ccc;">このレースの予算（円）</label>' +
      '<input type="number" inputmode="numeric" min="0" step="100" id="' + BUDGET_INPUT_ID + '" placeholder="例: 3000" style="width:100%; padding:6px; box-sizing:border-box; margin-top:4px; background:var(--panel-2, #1d2029); color:var(--text, #eceae2); border:1px solid var(--border, #2e3140);">' +
      '</div>';

    var allocModeInput = '<div style="margin-top:10px; font-size:0.8em; color:#ccc;">' +
      '<label style="display:block; margin-bottom:4px;"><input type="radio" name="' + ALLOC_MODE_NAME + '" value="even" checked> 均等（既定）</label>' +
      '<label style="display:block;"><input type="radio" name="' + ALLOC_MODE_NAME + '" value="sqrt"> 確率に応じて傾斜（弱め）</label>' +
      '<p style="font-size:0.72em; color:#777; margin:4px 0 0;">均等が既定。傾斜は目安（この8点構成では傾斜の効果は未検証）。</p>' +
      '</div>';

    var ticketsHeader = '<h4 style="margin-top:16px;">買い目8点（三連単6点＋二車単2点）・的中確率（合計 ' + (totalProb * 100).toFixed(2) + '%）</h4>';
    if (perTicket.length < 8) {
      ticketsHeader += '<p style="font-size:0.75em; color:#c99;">成立: ' + perTicket.length + '/8点（ラベル未解決または車番重複により一部除外）</p>';
    }

    var lc = data.labelToCar || {};
    function carText(l) { return (lc[l] === null || lc[l] === undefined) ? '―' : lc[l] + '番'; }
    var labelLegend = '<p style="font-size:0.85em; color:#ccc; margin:6px 0;">' +
      's1(A)＝' + carText('s1') + ' ／ s2(B)＝' + carText('s2') + ' ／ s3(C)＝' + carText('s3') + ' ／ L＝' + carText('L') + '</p>';

    var lineOn = readCutSwitchPref();
    var raceIdKnown = !!data.raceId;
    var cutSwitchHtml = '<div style="margin:10px 0; font-size:0.85em; color:#ccc;">' +
      '<label><input type="checkbox" id="' + CUT_SWITCH_ID + '"' + (lineOn ? ' checked' : '') + '> 上を切る線を使う</label>' +
      ' <button type="button" id="' + CUT_FETCH_BTN_ID + '"' + (raceIdKnown ? '' : ' disabled') + ' style="margin-left:10px;">10分前オッズを取り込む</button>' +
      '</div>';
    if (!raceIdKnown) {
      cutSwitchHtml += '<p style="font-size:0.75em; color:#c99;">レースIDが未設定</p>';
    }
    var cutStatusHtml = '<div id="' + CUT_STATUS_ID + '" style="font-size:0.75em; color:#999; margin:2px 0 8px;"></div>';
    var allCutBannerHtml = '<div id="decision-allcut-banner"></div>';

    var ticketsTableContainer = '<div id="decision-tickets-table">' + renderTicketsTable(perTicket, null, lineOn, cutState.oddsMap, cutState.fetched) + '</div>';
    var probCaveat = '<p style="font-size:0.72em; color:#777;">的中確率は晴天令スコアからの推定です。過去実績は表示より高めに出る傾向があります（全体: 表示15%に対し実績18%、条件C: 表示14%に対し実績19%）。</p>';
    var summaryEl = '<div id="decision-summary" style="margin-top:8px; font-size:0.85em; color:#bba060;"></div>';

    panel.innerHTML = headerHtml + budgetInput + allocModeInput + ticketsHeader + labelLegend + cutSwitchHtml + cutStatusHtml + allCutBannerHtml + ticketsTableContainer + probCaveat + summaryEl;

    var tierText = letter + '（' + subLabel + '）';
    var statusElInit = document.getElementById(CUT_STATUS_ID);
    if (statusElInit) statusElInit.textContent = cutStatusText();
    updateDecisionPanelState(data, perTicket, tier, letter, tierText, lineOn);

    bindCalcHandlers(data);
  }

  // window.DecisionPanelState を現在の切り状態に合わせて更新する。
  function updateDecisionPanelState(data, perTicket, tier, letter, tierText, lineOn) {
    function ticketText(t) {
      var kind = t.type === 'nisyatan' ? '二車単' : '三連単';
      return kind + ' ' + t.cars.join('-');
    }
    var kept = [];
    var cut = [];
    perTicket.forEach(function (t) {
      var odds = cutState.oddsMap[ticketKey(t)];
      if (lineOn && classifyCut(t, typeof odds === 'number' ? odds : null)) {
        cut.push(t);
      } else {
        kept.push(t);
      }
    });
    var allCut = cut.length > 0 && kept.length === 0;

    window.DecisionPanelState = {
      tier: tier,
      letter: letter,
      tierText: tierText,
      tickets: perTicket.map(ticketText),
    };

    var banner = document.getElementById('decision-allcut-banner');
    if (banner) {
      banner.innerHTML = allCut
        ? '<p style="font-size:0.9em; font-weight:bold; color:#ff8080; margin:6px 0;">見送り（8点すべて線以上）</p>'
        : '';
    }
  }

  function fetchT10Odds(raceId, perTicket) {
    var tParam = perTicket.map(ticketKey).join(',');
    var url = ODDS_ENDPOINT + '?race=' + encodeURIComponent(raceId) + '&t=' + encodeURIComponent(tParam);
    var controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timeoutId = controller ? setTimeout(function () { controller.abort(); }, 8000) : null;
    var opts = controller ? { signal: controller.signal } : {};
    return fetch(url, opts).then(function (res) {
      if (timeoutId) clearTimeout(timeoutId);
      return res.json();
    }).catch(function () {
      if (timeoutId) clearTimeout(timeoutId);
      return { ok: false, reason: 'network' };
    });
  }

  function bindCalcHandlers(data) {
    var budgetEl = document.getElementById(BUDGET_INPUT_ID);
    var modeEls = document.getElementsByName(ALLOC_MODE_NAME);
    var tablesContainer = document.getElementById('decision-tickets-table');
    var summaryEl = document.getElementById('decision-summary');
    var cutSwitchEl = document.getElementById(CUT_SWITCH_ID);
    var cutFetchBtn = document.getElementById(CUT_FETCH_BTN_ID);
    var cutStatusEl = document.getElementById(CUT_STATUS_ID);

    var perTicket = data.probResult.perTicket;

    function getSelectedMode() {
      for (var i = 0; i < modeEls.length; i++) {
        if (modeEls[i].checked) return modeEls[i].value;
      }
      return 'even';
    }

    function renderAllocation() {
      var lineOn = cutSwitchEl ? cutSwitchEl.checked : readCutSwitchPref();
      var budget = budgetEl ? parseFloat(budgetEl.value) : NaN;

      if (!(budget > 0)) {
        tablesContainer.innerHTML = renderTicketsTable(perTicket, null, lineOn, cutState.oddsMap, cutState.fetched);
        if (summaryEl) summaryEl.textContent = '';
        updateDecisionPanelState(data, perTicket, data.tierResult.tier, data.tierResult.letter, data.tierResult.letter + '（' + data.tierResult.subLabel + '）', lineOn);
        return;
      }
      var mode = getSelectedMode();
      var alloc = DecisionCore.allocateBudget(budget, perTicket, mode);
      tablesContainer.innerHTML = renderTicketsTable(perTicket, alloc.amounts, lineOn, cutState.oddsMap, cutState.fetched);

      var cutYen = 0;
      var hasCut = false;
      perTicket.forEach(function (t, idx) {
        var odds = cutState.oddsMap[ticketKey(t)];
        if (lineOn && classifyCut(t, typeof odds === 'number' ? odds : null)) {
          hasCut = true;
          cutYen += alloc.amounts[idx];
        }
      });

      if (summaryEl) {
        if (hasCut) {
          var remainingYen = alloc.total - cutYen;
          summaryEl.textContent = '合計: ' + remainingYen + '円（切った分 ' + cutYen + '円は配分しない）';
        } else {
          var diffText = (alloc.diff >= 0 ? '+' : '') + alloc.diff;
          summaryEl.textContent = '合計: ' + alloc.total + '円（入力値との差: ' + diffText + '円）';
        }
      }
      updateDecisionPanelState(data, perTicket, data.tierResult.tier, data.tierResult.letter, data.tierResult.letter + '（' + data.tierResult.subLabel + '）', lineOn);
    }

    if (budgetEl) budgetEl.addEventListener('input', renderAllocation);
    for (var i = 0; i < modeEls.length; i++) {
      modeEls[i].addEventListener('change', renderAllocation);
    }

    if (cutSwitchEl) {
      cutSwitchEl.addEventListener('change', function () {
        writeCutSwitchPref(cutSwitchEl.checked);
        renderAllocation();
      });
    }

    if (cutFetchBtn) {
      cutFetchBtn.addEventListener('click', function () {
        var raceId = data.raceId;
        if (!raceId) return;
        cutFetchBtn.disabled = true;
        if (cutStatusEl) cutStatusEl.textContent = '取り込み中…';
        fetchT10Odds(raceId, perTicket).then(function (json) {
          cutFetchBtn.disabled = false;
          if (cutState.raceId !== raceId) return; // 取得完了までにレースが変わっていたら捨てる
          if (json && json.ok === true && json.odds) {
            cutState.oddsMap = json.odds;
            cutState.fetched = true;
            cutState.fetchedAt = json.fetched_at_jst || null;
            cutState.status = 'ok';
            if (cutStatusEl) {
              cutStatusEl.textContent = cutState.fetchedAt
                ? ('取得時刻: ' + cutState.fetchedAt)
                : '取り込みました';
            }
          } else if (json && json.ok === true && json.reason === 'not_fetched') {
            cutState.status = 'not_fetched';
            if (cutStatusEl) cutStatusEl.textContent = '10分前オッズはまだありません（8点のまま）';
          } else {
            cutState.status = 'failed';
            if (cutStatusEl) cutStatusEl.textContent = '取り込めませんでした（8点のまま）';
          }
          renderAllocation();
        });
      });
    }

    renderAllocation();
  }

  function wrapCalculatePrediction() {
    if (typeof window.calculatePrediction !== 'function') {
      setTimeout(wrapCalculatePrediction, 50);
      return;
    }
    if (window.calculatePrediction.__decisionPanelWrapped) return;
    var _original = window.calculatePrediction;
    var wrapped = function () {
      var result = _original.apply(this, arguments);
      if (result && typeof result.then === 'function') {
        result.then(function () { render(); });
      } else {
        render();
      }
      return result;
    };
    wrapped.__decisionPanelWrapped = true;
    window.calculatePrediction = wrapped;
  }

  wrapCalculatePrediction();
})();
