/*
 * FCL vs LCL Calculator — shared by tools/fcl-vs-lcl-calculator.html and embed/fcl-vs-lcl.html.
 * Renders into <div id="fcl-lcl-app" data-mode="page|embed"></div>.
 * Pure maths lives in compute() so it can be tested in Node (module.exports at the bottom).
 */
(function (root) {
  'use strict';

  // ---- Config: edit these links when the Daily Logistics article and video are live ----
  var GUIDE_URL = ''; // e.g. 'https://dailylogistic.com/fcl-vs-lcl/' — button is hidden while empty
  var VIDEO_URL = 'https://www.youtube.com/watch?v=m3iIolF-yx0'; // button is hidden while empty
  var TOOL_URL = 'https://freightnerd.com/tools/fcl-vs-lcl-calculator';
  var RATES_LABEL = 'Example rates (illustrative, Dec 2026). Replace them with your own quotes.';

  // Typical practical loads. Real limits depend on carrier, route and road weight rules.
  var CONTAINERS = {
    '20': { label: "20ft", cap: 28, payloadKg: 21000, ocean: 1450, local: 520 },
    '40': { label: "40ft", cap: 58, payloadKg: 26000, ocean: 2300, local: 650 },
    '40hc': { label: "40ft HC", cap: 68, payloadKg: 26000, ocean: 2400, local: 650 }
  };

  // ---------------------------------------------------------------- maths
  function num(v, min) {
    var n = parseFloat(v);
    if (!isFinite(n)) n = 0;
    return Math.max(min == null ? 0 : min, n);
  }

  function lclCostAt(cbm, tonnes, q) {
    var wm = Math.max(cbm, tonnes);
    var chargeable = Math.max(wm, q.lclMin);
    return chargeable * (q.lclRate + q.lclLocal) + q.lclFixed;
  }

  function containersFor(cbm, kg, box) {
    return Math.max(1, Math.ceil(cbm / box.cap - 1e-9), Math.ceil(kg / box.payloadKg - 1e-9));
  }

  /**
   * @param {object} i  { cbm, kg, lclRate, lclLocal, lclFixed, lclMin, fclOcean, fclLocal, box:{cap,payloadKg} }
   */
  function compute(i) {
    var cbm = Math.max(0, i.cbm);
    var kg = Math.max(0, i.kg);
    var tonnes = kg / 1000;
    var wm = Math.max(cbm, tonnes);
    var chargeable = Math.max(wm, i.lclMin);
    var perWm = i.lclRate + i.lclLocal;

    var lcl = {
      chargeable: chargeable,
      ocean: chargeable * i.lclRate,
      local: chargeable * i.lclLocal,
      fixed: i.lclFixed,
      total: chargeable * perWm + i.lclFixed
    };

    var perBox = i.fclOcean + i.fclLocal;
    var containers = containersFor(cbm, kg, i.box);
    var fcl = {
      containers: containers,
      ocean: containers * i.fclOcean,
      local: containers * i.fclLocal,
      total: containers * perBox
    };

    // Density in tonnes per CBM; keep it constant when scaling volume up or down.
    var density = cbm > 0 ? tonnes / cbm : 0;
    var rtPerCbm = Math.max(1, density);
    // Largest volume of this cargo that fits one container (by space or by weight).
    var oneBoxCbm = i.box.cap;
    if (density > 0) oneBoxCbm = Math.min(oneBoxCbm, i.box.payloadKg / 1000 / density);
    var weightLimited = density > 0 && i.box.payloadKg / 1000 / density < i.box.cap;

    // Break-even: volume where LCL cost equals one full FCL container.
    var breakEven = { cbm: null, status: 'none' };
    var lclAtZero = i.lclMin * perWm + i.lclFixed;
    var lclAtFull = Math.max(oneBoxCbm * rtPerCbm, i.lclMin) * perWm + i.lclFixed;
    if (perWm <= 0 || perBox <= 0) {
      breakEven.status = 'invalid';
    } else if (lclAtZero >= perBox) {
      breakEven = { cbm: 0, status: 'fcl-always' };
    } else if (lclAtFull < perBox) {
      breakEven = { cbm: null, status: 'lcl-to-full' };
    } else {
      breakEven = { cbm: (perBox - i.lclFixed) / (perWm * rtPerCbm), status: 'ok' };
    }

    return {
      cbm: cbm, kg: kg, tonnes: tonnes, wm: wm, chargeable: chargeable,
      density: density, rtPerCbm: rtPerCbm, weightBound: tonnes > cbm,
      lcl: lcl, fcl: fcl, perBox: perBox,
      oneBoxCbm: oneBoxCbm, weightLimited: weightLimited,
      limitBy: kg / i.box.payloadKg > cbm / i.box.cap ? 'weight' : 'volume',
      fillPct: containers === 1 ? Math.max(cbm / i.box.cap, kg / i.box.payloadKg) * 100 : null,
      breakEven: breakEven,
      cheaper: lcl.total < fcl.total ? 'lcl' : (lcl.total > fcl.total ? 'fcl' : 'tie'),
      diff: Math.abs(lcl.total - fcl.total)
    };
  }

  /** Lean + reasons from costs and the risk answers. */
  function recommend(r, risk) {
    var reasons = [];
    var bigger = Math.max(r.lcl.total, r.fcl.total) || 1;
    var margin = r.diff / bigger;
    var fclFactors = (risk.fragile ? 1 : 0) + (risk.deadline ? 1 : 0);
    var lean, tone, headline;

    if (r.cheaper === 'fcl' || r.cheaper === 'tie') {
      lean = 'fcl'; tone = 'emerald';
      headline = r.cheaper === 'tie' ? 'Same cost, so we\'d lean FCL' : 'We\'d lean FCL';
      reasons.push({ k: 'cost', t: r.cheaper === 'tie'
        ? 'Both options cost the same, and FCL gives you the container to yourself.'
        : 'FCL is cheaper on your quotes, and you get the container to yourself: less handling, no waiting on other shippers.' });
      if (risk.noUnload) {
        reasons.push({ k: 'warn', t: 'You said unloading a full container quickly is hard. Check the free days at destination. Demurrage and detention can wipe out the saving.' });
        if (margin < 0.1) { lean = 'close'; tone = 'amber'; headline = 'Close call: FCL is slightly cheaper'; }
      }
    } else {
      lean = 'lcl'; tone = 'sky'; headline = 'We\'d lean LCL';
      reasons.push({ k: 'cost', t: 'LCL is cheaper on your quotes. You only pay for the space your cargo uses.' });
      if (fclFactors > 0 && margin < 0.2) {
        lean = 'close'; tone = 'amber'; headline = 'Close call: FCL may be worth the extra';
      } else if (fclFactors > 0) {
        headline = 'LCL, but protect your cargo';
      }
    }

    if (risk.fragile) {
      reasons.push({ k: lean === 'fcl' ? 'ok' : 'warn', t: 'Fragile or high-value cargo: LCL is unpacked and re-handled at consolidation warehouses (CFS) at both ends. ' +
        (lean === 'fcl' ? 'FCL avoids that.' : 'If you go LCL, palletise, wrap and insure it properly.') });
    }
    if (risk.deadline) {
      reasons.push({ k: lean === 'fcl' ? 'ok' : 'warn', t: 'Fixed arrival date: LCL often adds several days for consolidation and deconsolidation. If customs holds another shipper\'s goods in the same box, your cargo can wait too. ' +
        (lean === 'fcl' ? 'FCL removes that risk.' : 'Build in buffer time if you choose LCL.') });
    }
    if (risk.regular && r.breakEven.status === 'ok' && r.cheaper === 'lcl') {
      var doubled = r.cbm * 2;
      if (doubled >= r.breakEven.cbm) {
        reasons.push({ k: 'tip', t: 'You ship this lane regularly. Combining two orders (about ' + fmtNum(doubled, 1) + ' CBM) would pass the break-even point, so FCL could get cheaper per unit.' });
      } else {
        reasons.push({ k: 'tip', t: 'You ship this lane regularly. You\'d need about ' + fmtNum(r.breakEven.cbm, 1) + ' CBM per shipment before FCL pays off, so keep consolidating in LCL for now.' });
      }
    }
    if (risk.noUnload && lean !== 'fcl' && lean !== 'close') {
      reasons.push({ k: 'ok', t: 'No crew or forklift to unload a whole container fast? LCL suits that: you collect from the warehouse instead.' });
    }
    if (r.breakEven.status === 'ok' && r.cbm > 0 && Math.abs(r.cbm - r.breakEven.cbm) / r.breakEven.cbm <= 0.15) {
      reasons.push({ k: 'warn', t: 'You are close to break-even. A small change in rates can flip the answer, so get firm all-in quotes for both.' });
    }
    if (r.weightBound) {
      reasons.push({ k: 'info', t: 'Your cargo is heavy for its size (more than 1,000 kg per CBM), so LCL charges you on weight: ' + fmtNum(r.tonnes, 2) + ' revenue tons instead of ' + fmtNum(r.cbm, 2) + ' CBM.' });
    }
    if (r.fcl.containers > 1) {
      reasons.push({ k: 'info', t: 'Your cargo needs ' + r.fcl.containers + ' containers of this size (by ' + r.limitBy + '). Try a larger container type.' });
    }
    return { lean: lean, tone: tone, headline: headline, reasons: reasons, margin: margin };
  }

  // ---------------------------------------------------------------- formatting
  function fmtNum(n, d) {
    return Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  var currency = 'USD';
  function money(n) {
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency, maximumFractionDigits: 0 }).format(n);
    } catch (e) { return currency + ' ' + fmtNum(n, 0); }
  }

  // ---------------------------------------------------------------- UI
  var state = {
    input: 'cartons', dimUnit: 'cm', wUnit: 'kg', box: '20',
    fcl: {}
  };
  Object.keys(CONTAINERS).forEach(function (k) {
    state.fcl[k] = { ocean: CONTAINERS[k].ocean, local: CONTAINERS[k].local };
  });

  var INPUT = 'w-full px-4 py-3 border border-gray-200 rounded-2xl focus:outline-none focus:border-emerald-500 text-lg bg-white';
  var LABEL = 'block text-sm font-medium text-gray-600 mb-1';
  var SEG = 'flex-1 py-2.5 rounded-[14px] font-medium text-sm transition-all';

  function field(id, label, value, step, hint) {
    return '<div><label for="' + id + '" class="' + LABEL + '">' + label + '</label>' +
      '<input id="' + id + '" type="number" inputmode="decimal" min="0" step="' + (step || 'any') + '" value="' + value + '" class="' + INPUT + '">' +
      (hint ? '<p class="text-xs text-gray-400 mt-1">' + hint + '</p>' : '') + '</div>';
  }
  function seg(group, opts, active) {
    return '<div class="flex bg-gray-100 rounded-2xl p-1" role="group">' + opts.map(function (o) {
      return '<button type="button" data-seg="' + group + '" data-val="' + o[0] + '" aria-pressed="' + (o[0] === active) + '" class="' + SEG + (o[0] === active ? ' bg-white shadow-sm text-gray-900' : ' text-gray-500') + '">' + o[1] + '</button>';
    }).join('') + '</div>';
  }
  function check(id, label, sub) {
    return '<label class="flex items-start gap-3 bg-gray-50 rounded-2xl p-4 cursor-pointer hover:bg-emerald-50">' +
      '<input id="' + id + '" type="checkbox" class="mt-1 w-5 h-5 accent-emerald-600 shrink-0">' +
      '<span><span class="block font-medium text-gray-900">' + label + '</span><span class="block text-sm text-gray-500">' + sub + '</span></span></label>';
  }

  function renderForm(isEmbed) {
    var linkTarget = isEmbed ? ' target="_blank" rel="noopener"' : '';
    return '' +
    '<div class="grid lg:grid-cols-2 gap-8">' +
    '<div class="calculator-card bg-white rounded-3xl p-6 sm:p-8 border border-gray-100 print:hidden">' +
      '<div class="flex items-center gap-3 mb-6"><i aria-hidden="true" class="fas fa-scale-balanced text-4xl text-emerald-600"></i><div><h2 class="text-2xl sm:text-3xl font-semibold text-gray-900">Compare FCL vs LCL</h2><p class="text-gray-600">Your cargo, your quotes</p></div></div>' +
      '<div class="space-y-8">' +

      // 1. Cargo
      '<fieldset class="space-y-4"><legend class="font-semibold text-gray-800 mb-3"><span class="text-emerald-600">1.</span> Your cargo</legend>' +
        seg('input', [['cartons', 'Carton dimensions'], ['total', 'I know my total CBM']], state.input) +
        '<div id="fl-cartons" class="space-y-4">' +
          '<div class="grid grid-cols-3 gap-3">' + field('fl-l', 'Length', 50) + field('fl-w', 'Width', 40) + field('fl-h', 'Height', 40) + '</div>' +
          '<div class="grid grid-cols-2 gap-3"><div><span class="' + LABEL + '">Unit</span>' + seg('dimUnit', [['cm', 'cm'], ['in', 'inches']], state.dimUnit) + '</div>' + field('fl-qty', 'Number of cartons', 120, 1) + '</div>' +
        '</div>' +
        '<div id="fl-totalwrap" class="hidden">' + field('fl-cbm', 'Total volume (CBM)', 9.6) + '</div>' +
        '<div class="grid grid-cols-2 gap-3">' + field('fl-weight', 'Total gross weight', 1800) + '<div><span class="' + LABEL + '">Weight unit</span>' + seg('wUnit', [['kg', 'kg'], ['lb', 'lb']], state.wUnit) + '</div></div>' +
      '</fieldset>' +

      // 2. Quotes
      '<fieldset class="space-y-4"><legend class="font-semibold text-gray-800 mb-1"><span class="text-emerald-600">2.</span> Your quotes</legend>' +
        '<p class="text-xs bg-amber-50 text-amber-800 border border-amber-100 rounded-xl px-3 py-2"><i aria-hidden="true" class="fas fa-circle-info"></i> ' + RATES_LABEL + '</p>' +
        '<div class="grid grid-cols-2 gap-3"><div><label for="fl-cur" class="' + LABEL + '">Currency</label><select id="fl-cur" class="' + INPUT + '">' +
          ['USD', 'EUR', 'GBP', 'AUD', 'CAD', 'ZAR', 'INR', 'AED', 'CNY', 'LKR'].map(function (c) { return '<option>' + c + '</option>'; }).join('') +
        '</select></div></div>' +
        '<div class="rounded-2xl border border-sky-100 bg-sky-50/50 p-4 space-y-3"><p class="font-medium text-sky-800"><i aria-hidden="true" class="fas fa-boxes-stacked"></i> LCL quote</p>' +
          '<div class="grid grid-cols-2 gap-3">' +
            field('fl-lclrate', 'Ocean freight per W/M', 65, 'any', 'Per revenue ton') +
            field('fl-lcllocal', 'Local charges per W/M', 45, 'any', 'CFS, handling, both ends') +
            field('fl-lclfixed', 'Fixed fees per shipment', 180, 'any', 'Docs, B/L, customs') +
            field('fl-lclmin', 'Minimum charge (W/M)', 1, 'any', 'Usually 1') +
          '</div></div>' +
        '<div class="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4 space-y-3"><p class="font-medium text-emerald-800"><i aria-hidden="true" class="fas fa-ship"></i> FCL quote</p>' +
          seg('box', Object.keys(CONTAINERS).map(function (k) { return [k, CONTAINERS[k].label]; }), state.box) +
          '<div class="grid grid-cols-2 gap-3">' +
            field('fl-fclocean', 'Ocean freight per container', state.fcl[state.box].ocean) +
            field('fl-fcllocal', 'Local charges per container', state.fcl[state.box].local, 'any', 'THC, docs, both ends') +
          '</div>' +
          '<p id="fl-boxnote" class="text-xs text-gray-500"></p>' +
        '</div>' +
      '</fieldset>' +
      peek('fl-peek', 'lg:hidden w-full text-left rounded-2xl border border-gray-200 bg-gray-50 px-4 py-3 print:hidden') +

      // 3. Risk
      '<fieldset class="space-y-3"><legend class="font-semibold text-gray-800 mb-3"><span class="text-emerald-600">3.</span> Risk check</legend>' +
        check('fl-fragile', 'Fragile or high-value cargo', 'Glass, electronics, machinery parts, anything costly to damage') +
        check('fl-deadline', 'Needs to arrive by a fixed date', 'Product launch, season, production line waiting') +
        check('fl-regular', 'I ship this lane regularly', 'Monthly or more often to the same destination') +
        check('fl-nounload', 'Hard to unload a full container fast', 'No dock, forklift or crew at the destination') +
      '</fieldset>' +
      '</div>' +
    '</div>' +

    // Results
    '<div id="fl-result-card" class="calculator-card bg-white rounded-3xl p-6 sm:p-8 border border-gray-100 scroll-mt-4 print:shadow-none print:border-0 print:p-0" aria-live="polite">' +
      '<div class="flex items-center justify-between gap-3 mb-6"><h2 class="text-2xl font-semibold">Your result</h2>' +
        '<button type="button" id="fl-print" class="print:hidden text-sm font-medium bg-gray-100 hover:bg-emerald-50 rounded-2xl px-4 py-2"><i aria-hidden="true" class="fas fa-file-pdf"></i> Save PDF</button></div>' +
      '<div id="fl-results" class="space-y-6"></div>' +
      '<div class="mt-6 pt-6 border-t border-gray-100 flex flex-wrap gap-3 print:hidden">' +
        (GUIDE_URL ? '<a href="' + GUIDE_URL + '?utm_source=freightnerd&utm_medium=tool&utm_campaign=fcl-vs-lcl"' + (isEmbed ? ' target="_blank" rel="noopener"' : '') + ' class="bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl px-5 py-3 text-sm font-semibold"><i aria-hidden="true" class="fas fa-graduation-cap"></i> ' + (isEmbed ? 'Read the full guide' : 'Learn the full method') + '</a>' : '') +
        // Video button only on FreightNerd's own page (jumps to the player there). The embed has none:
        // the host article carries its own video, and we don't want to send readers off to YouTube.
        (VIDEO_URL && !isEmbed ? '<a href="#video" class="bg-red-600 hover:bg-red-700 text-white rounded-2xl px-5 py-3 text-sm font-semibold"><i aria-hidden="true" class="fab fa-youtube"></i> Watch the video explainer</a>' : '') +
        (isEmbed ? '<a href="' + TOOL_URL + '?utm_source=embed&utm_medium=referral"' + linkTarget + ' class="bg-white border rounded-2xl px-5 py-3 text-sm font-medium hover:bg-emerald-50">Open full tool ↗</a>' : '') +
      '</div>' +
    '</div>' +
    '</div>' +
    (isEmbed ? '' : peek('fl-bar', 'lg:hidden fixed bottom-3 inset-x-3 z-40 text-left rounded-2xl bg-gray-900 text-white px-4 py-3 shadow-2xl transition duration-200 translate-y-24 opacity-0 pointer-events-none print:hidden'));
  }

  // "See result" shortcut for phones, where the result card sits below the long form.
  function peek(id, cls) {
    return '<button type="button" id="' + id + '" data-peek class="' + cls + '">' +
      '<span class="flex items-center justify-between gap-3"><span class="min-w-0">' +
        '<span data-peek-lean class="block font-semibold truncate">See your result</span>' +
        '<span data-peek-costs class="block text-sm opacity-80"></span></span>' +
      '<span class="shrink-0 text-sm font-semibold whitespace-nowrap">See result <i aria-hidden="true" class="fas fa-arrow-down"></i></span></span></button>';
  }
  function setPeek(lean, costs) {
    document.querySelectorAll('[data-peek]').forEach(function (b) {
      b.querySelector('[data-peek-lean]').textContent = lean;
      b.querySelector('[data-peek-costs]').textContent = costs;
    });
  }

  function $(id) { return document.getElementById(id); }

  function readInputs() {
    var cbm, kg;
    if (state.input === 'cartons') {
      var f = state.dimUnit === 'cm' ? 0.01 : 0.0254;
      cbm = num($('fl-l').value) * f * num($('fl-w').value) * f * num($('fl-h').value) * f * num($('fl-qty').value);
    } else {
      cbm = num($('fl-cbm').value);
    }
    kg = num($('fl-weight').value) * (state.wUnit === 'kg' ? 1 : 0.45359237);
    return {
      cbm: cbm, kg: kg,
      lclRate: num($('fl-lclrate').value), lclLocal: num($('fl-lcllocal').value),
      lclFixed: num($('fl-lclfixed').value), lclMin: num($('fl-lclmin').value),
      fclOcean: num($('fl-fclocean').value), fclLocal: num($('fl-fcllocal').value),
      box: CONTAINERS[state.box]
    };
  }

  function row(label, value, strong) {
    return '<div class="flex justify-between gap-4"><span class="text-gray-600">' + label + '</span><span class="' + (strong ? 'font-semibold text-gray-900' : 'font-medium') + ' text-right">' + value + '</span></div>';
  }

  var TONES = {
    emerald: 'bg-emerald-50 border-emerald-200 text-emerald-800',
    sky: 'bg-sky-50 border-sky-200 text-sky-800',
    amber: 'bg-amber-50 border-amber-200 text-amber-800'
  };
  var ICONS = {
    cost: 'fa-coins text-emerald-600', ok: 'fa-circle-check text-emerald-600', warn: 'fa-triangle-exclamation text-amber-500',
    tip: 'fa-lightbulb text-sky-500', info: 'fa-circle-info text-gray-400'
  };

  function update() {
    var i = readInputs();
    var r = compute(i);
    var risk = { fragile: $('fl-fragile').checked, deadline: $('fl-deadline').checked, regular: $('fl-regular').checked, noUnload: $('fl-nounload').checked };
    var rec = recommend(r, risk);
    var box = CONTAINERS[state.box];

    $('fl-boxnote').textContent = box.label + ': planned for about ' + box.cap + ' CBM or ' + fmtNum(box.payloadKg, 0) + ' kg of cargo. Real limits vary by carrier and road rules.';

    if (r.cbm <= 0) {
      $('fl-results').innerHTML = '<p class="text-gray-500">Enter your cargo size to see the comparison.</p>';
      setPeek('Enter your cargo size', '');
      return;
    }

    var be = r.breakEven, beText;
    if (be.status === 'ok') beText = fmtNum(be.cbm, 1) + ' CBM';
    else if (be.status === 'lcl-to-full') beText = 'None: LCL stays cheaper up to a full ' + box.label;
    else if (be.status === 'fcl-always') beText = 'FCL is cheaper even at the LCL minimum';
    else beText = 'Enter both quotes';

    var saveLine = r.cheaper === 'tie' ? 'Both options cost the same.' :
      (r.cheaper === 'lcl' ? 'LCL' : 'FCL') + ' saves you <strong>' + money(r.diff) + '</strong> (' + fmtNum(rec.margin * 100, 0) + '%).';

    var html = '' +
      '<div class="rounded-2xl border p-5 ' + TONES[rec.tone] + '"><p class="text-xs font-semibold uppercase tracking-wide opacity-80">Our lean</p>' +
        '<p class="text-2xl font-bold mt-1">' + rec.headline + '</p><p class="mt-1 text-sm">' + saveLine + '</p></div>' +

      '<div class="grid grid-cols-2 gap-4">' +
        '<div class="rounded-2xl p-5 text-center ' + (r.cheaper === 'lcl' ? 'bg-sky-50 ring-2 ring-sky-300' : 'bg-gray-50') + '"><p class="text-sm font-medium text-sky-700">LCL all-in</p><p class="text-3xl sm:text-4xl font-semibold text-sky-700">' + money(r.lcl.total) + '</p><p class="text-xs text-gray-500">' + fmtNum(r.lcl.chargeable, 2) + ' W/M charged</p></div>' +
        '<div class="rounded-2xl p-5 text-center ' + (r.cheaper !== 'lcl' ? 'bg-emerald-50 ring-2 ring-emerald-300' : 'bg-gray-50') + '"><p class="text-sm font-medium text-emerald-700">FCL all-in</p><p class="text-3xl sm:text-4xl font-semibold text-emerald-700">' + money(r.fcl.total) + '</p><p class="text-xs text-gray-500">' + r.fcl.containers + ' × ' + box.label + (r.fillPct != null ? ', ' + fmtNum(Math.min(r.fillPct, 100), 0) + '% full' : '') + '</p></div>' +
      '</div>' +

      '<div class="rounded-2xl border border-gray-100 p-5 space-y-2 text-sm">' +
        row('Cargo volume', fmtNum(r.cbm, 2) + ' CBM') +
        row('Gross weight', fmtNum(r.kg, 0) + ' kg (' + fmtNum(r.tonnes, 2) + ' t)') +
        row('Revenue tons (W/M)', fmtNum(r.wm, 2) + ' ' + (r.weightBound ? '<span class="text-xs text-amber-600">by weight</span>' : '<span class="text-xs text-gray-400">by volume</span>')) +
        row('LCL chargeable', fmtNum(r.chargeable, 2) + ' W/M' + (r.chargeable > r.wm ? ' <span class="text-xs text-amber-600">minimum applies</span>' : ''), true) +
        row('Break-even volume', beText, true) +
      '</div>' +

      '<details class="rounded-2xl border border-gray-100 p-5 text-sm" open><summary class="font-medium cursor-pointer">Cost breakdown</summary><div class="mt-3 space-y-2">' +
        '<p class="text-xs font-semibold text-sky-700 uppercase">LCL</p>' +
        row('Ocean freight (' + fmtNum(r.chargeable, 2) + ' × ' + money(i.lclRate) + ')', money(r.lcl.ocean)) +
        row('Local charges (' + fmtNum(r.chargeable, 2) + ' × ' + money(i.lclLocal) + ')', money(r.lcl.local)) +
        row('Fixed fees', money(r.lcl.fixed)) +
        '<p class="text-xs font-semibold text-emerald-700 uppercase pt-2">FCL</p>' +
        row('Ocean freight (' + r.fcl.containers + ' × ' + money(i.fclOcean) + ')', money(r.fcl.ocean)) +
        row('Local charges (' + r.fcl.containers + ' × ' + money(i.fclLocal) + ')', money(r.fcl.local)) +
      '</div></details>' +

      '<div><p class="text-sm font-medium text-gray-700 mb-2">Cost as your volume grows</p>' + chart(i, r) + '</div>' +

      '<ul class="space-y-3 text-sm">' + rec.reasons.map(function (x) {
        return '<li class="flex gap-3"><i aria-hidden="true" class="fas ' + ICONS[x.k] + ' mt-0.5 w-4 shrink-0"></i><span class="text-gray-700">' + x.t + '</span></li>';
      }).join('') + '</ul>' +
      '<p class="text-xs text-gray-400">Planning estimate only. Final costs depend on your forwarder, route, surcharges, customs and the date you ship.</p>';

    $('fl-results').innerHTML = html;
    setPeek(rec.headline, 'LCL ' + money(r.lcl.total) + ' · FCL ' + money(r.fcl.total));
  }

  // ---------------------------------------------------------------- chart (plain SVG)
  function niceStep(max, n) {
    var raw = max / n, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
  }

  function chart(i, r) {
    var W = 520, H = 270, L = 48, R = 12, T = 20, B = 42;
    var xMax = Math.max(r.oneBoxCbm, r.cbm * 1.15, 1);
    var density = r.density;
    var N = 160, lclPts = [], fclPts = [], yMax = 0, k, x, kg, lc, fc;
    for (k = 0; k <= N; k++) {
      x = xMax * k / N; kg = x * density * 1000;
      lc = lclCostAt(x, kg / 1000, i);
      fc = containersFor(x, kg, i.box) * r.perBox;
      lclPts.push([x, lc]); fclPts.push([x, fc]);
      yMax = Math.max(yMax, lc, fc);
    }
    var yStep = niceStep(yMax, 4); yMax = Math.ceil(yMax / yStep) * yStep || 1;
    var xStep = niceStep(xMax, 6);
    function sx(v) { return L + (v / xMax) * (W - L - R); }
    function sy(v) { return T + (1 - v / yMax) * (H - T - B); }
    function path(pts) { return pts.map(function (p, j) { return (j ? 'L' : 'M') + sx(p[0]).toFixed(1) + ' ' + sy(p[1]).toFixed(1); }).join(' '); }

    var g = '';
    for (var y = 0; y <= yMax + 1e-9; y += yStep) {
      g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + sy(y) + '" y2="' + sy(y) + '" stroke="' + (y ? '#f3f4f6' : '#d1d5db') + '"/>' +
        '<text x="' + (L - 8) + '" y="' + (sy(y) + 4) + '" text-anchor="end" font-size="12" fill="#9ca3af">' + shortMoney(y) + '</text>';
    }
    for (var xv = 0; xv <= xMax + 1e-9; xv += xStep) {
      g += '<text x="' + sx(xv) + '" y="' + (H - B + 18) + '" text-anchor="middle" font-size="12" fill="#9ca3af">' + fmtNum(xv, xStep < 1 ? 1 : 0) + '</text>';
    }
    g += '<text x="' + ((L + W - R) / 2) + '" y="' + (H - 4) + '" text-anchor="middle" font-size="12" fill="#6b7280">Cargo volume (CBM), same density as yours</text>';

    var be = '';
    if (r.breakEven.status === 'ok' && r.breakEven.cbm <= xMax) {
      var bx = sx(r.breakEven.cbm), by = sy(r.perBox);
      var right = bx < W * 0.6;
      be = '<circle cx="' + bx + '" cy="' + by + '" r="5" fill="#111827"/>' +
        '<text x="' + (bx + (right ? 10 : -10)) + '" y="' + (by + 20) + '" text-anchor="' + (right ? 'start' : 'end') + '" font-size="12" font-weight="600" fill="#111827" stroke="#ffffff" stroke-width="4" paint-order="stroke">Break-even ' + fmtNum(r.breakEven.cbm, 1) + ' CBM</text>';
    }
    var ux = sx(Math.min(r.cbm, xMax));
    var you = '<line x1="' + ux + '" x2="' + ux + '" y1="' + T + '" y2="' + (H - B) + '" stroke="#6b7280" stroke-dasharray="4 4"/>' +
      '<text x="' + (ux + (ux > W * 0.75 ? -6 : 6)) + '" y="' + (T + 12) + '" text-anchor="' + (ux > W * 0.75 ? 'end' : 'start') + '" font-size="12" font-weight="600" fill="#374151" stroke="#ffffff" stroke-width="4" paint-order="stroke">You are here</text>';

    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="w-full h-auto" role="img" aria-label="Line chart of LCL and FCL cost as cargo volume grows">' + g +
      '<path d="' + path(fclPts) + '" fill="none" stroke="#059669" stroke-width="2.5"/>' +
      '<path d="' + path(lclPts) + '" fill="none" stroke="#0284c7" stroke-width="2.5"/>' +
      you + be + '</svg>' +
      '<div class="flex gap-5 text-xs text-gray-600 mt-1"><span><span class="inline-block w-3 h-0.5 bg-sky-600 align-middle mr-1"></span>LCL</span><span><span class="inline-block w-3 h-0.5 bg-emerald-600 align-middle mr-1"></span>FCL (' + CONTAINERS[state.box].label + ')</span></div>';
  }
  function shortMoney(v) {
    if (v >= 1000) return fmtNum(v / 1000, v % 1000 ? 1 : 0) + 'k';
    return fmtNum(v, 0);
  }

  // ---------------------------------------------------------------- wiring
  function setSeg(group, val) {
    document.querySelectorAll('[data-seg="' + group + '"]').forEach(function (b) {
      var on = b.getAttribute('data-val') === val;
      b.setAttribute('aria-pressed', on);
      b.classList.toggle('bg-white', on); b.classList.toggle('shadow-sm', on);
      b.classList.toggle('text-gray-900', on); b.classList.toggle('text-gray-500', !on);
    });
  }

  function track(name) {
    if (typeof root.gtag === 'function') root.gtag('event', name, { tool: 'fcl_vs_lcl' });
  }

  // Show the bottom bar only while the form is on screen and the result card is not.
  function watchBar(app) {
    var bar = $('fl-bar');
    if (!bar || !('IntersectionObserver' in root)) return;
    var formSeen = false, resultSeen = false;
    function apply() {
      var show = formSeen && !resultSeen;
      bar.classList.toggle('translate-y-24', !show);
      bar.classList.toggle('opacity-0', !show);
      bar.classList.toggle('pointer-events-none', !show);
      bar.setAttribute('aria-hidden', show ? 'false' : 'true');
      bar.tabIndex = show ? 0 : -1;
    }
    new IntersectionObserver(function (e) { formSeen = e[0].isIntersecting; apply(); }, { rootMargin: '-120px 0px 0px 0px' })
      .observe(app.querySelector('.calculator-card'));
    new IntersectionObserver(function (e) { resultSeen = e[0].isIntersecting; apply(); }, { threshold: 0.05 })
      .observe($('fl-result-card'));
  }

  function mount() {
    var el = document.getElementById('fcl-lcl-app');
    if (!el) return;
    var isEmbed = el.getAttribute('data-mode') === 'embed';
    el.innerHTML = renderForm(isEmbed);

    el.addEventListener('click', function (e) {
      if (e.target.closest('[data-peek]')) {
        track('fcl_lcl_see_result');
        $('fl-result-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      var b = e.target.closest('[data-seg]');
      if (!b) return;
      var group = b.getAttribute('data-seg'), val = b.getAttribute('data-val');
      var cartonCbm = (group === 'input' && val === 'total' && state.input === 'cartons') ? readInputs().cbm : 0;
      if (group === 'box') {
        state.fcl[state.box] = { ocean: num($('fl-fclocean').value), local: num($('fl-fcllocal').value) };
        $('fl-fclocean').value = state.fcl[val].ocean;
        $('fl-fcllocal').value = state.fcl[val].local;
      }
      state[group] = val;
      setSeg(group, val);
      if (group === 'input') {
        $('fl-cartons').classList.toggle('hidden', val !== 'cartons');
        $('fl-totalwrap').classList.toggle('hidden', val !== 'total');
        // Carry the carton total over as a starting point.
        if (cartonCbm > 0) $('fl-cbm').value = Math.round(cartonCbm * 1000) / 1000;
      }
      update();
    });
    var touched = false;
    el.addEventListener('input', function () { if (!touched) { touched = true; track('fcl_lcl_interact'); } update(); });
    el.addEventListener('change', function (e) {
      if (e.target.id === 'fl-cur') currency = e.target.value;
      update();
    });
    $('fl-print').addEventListener('click', function () { track('fcl_lcl_print'); root.print(); });
    if (!isEmbed) watchBar(el);
    update();
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { compute: compute, recommend: recommend, CONTAINERS: CONTAINERS };
  } else {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
    else mount();
  }
})(typeof window !== 'undefined' ? window : this);
