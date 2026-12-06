/* plugthis-error-reporter v1 — reports errors to PlugThis only while this extension is loaded unpacked. */
;(function () {
  try {
    var G = typeof self !== 'undefined' ? self : window;
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id || G.__ptReporter) return;
    G.__ptReporter = 1;
    var CFG = {"u":"https://api.plugthis.ai/v1/diagnostics/6b15530d3f8d72697e04de07","k":"K98RBo29nKIJ7g6eHm2sfo32_I1_VUEq","c":"content","f":"gemini-bridge.js","o":890,"s":false,"e":"0","m":false};
    var ID = chrome.runtime.id, MAN = {}, V = '';
    try { MAN = chrome.runtime.getManifest() || {}; V = MAN.version || ''; } catch (e) {}
    var ORIG_FETCH = typeof G.fetch === 'function' ? G.fetch.bind(G) : null;
    var Q = [], seen = {}, sent = 0, hourStart = Date.now(), timer = null, ON = null, waiting = [];
    var RECENT = []; // the last 20 errors this page saw, for "Something's wrong?" (tracker 5.7)
    var isContent = CFG.c === 'content';

    // Off for good in THIS part, and remembered where this part can: Turn off, or a 410
    // from PlugThis (reporting turned off for this project), reaches every part this way.
    // Never the page's localStorage from a content script: that is the website's own
    // storage (Udaya, 27 Oct 2026: the off switch was written into amazon.in's).
    function stopForGood() {
      ON = false; Q = [];
      if (!isContent) { try { G.localStorage && G.localStorage.setItem('__ptReportsOff', CFG.e); } catch (e) {} }
      try { chrome.storage && chrome.storage.local && chrome.storage.local.set({ __ptReportsOff: CFG.e }); } catch (e) {}
    }
    function decide(cb) {
      if (ON !== null) return cb(ON);
      waiting.push(cb); if (waiting.length > 1) return;
      function done(v) { ON = v; var w = waiting; waiting = []; for (var i = 0; i < w.length; i++) w[i](v); }
      // Off until the owner turns test error reports on (Udaya, 26 Oct 2026).
      if (MAN.update_url || !CFG.s) return done(false);
      if (!isContent) { try { if (G.localStorage && G.localStorage.getItem('__ptReportsOff') === CFG.e) return done(false); } catch (e) {} }
      function rest() {
        if (chrome.management && chrome.management.getSelf) {
          try { chrome.management.getSelf(function (info) { void chrome.runtime.lastError; done(!!info && info.installType === 'development'); }); }
          catch (e) { done(false); }
        } else done(true); // a content script with no background: no update_url is the signal
      }
      // chrome.storage is shared by every part (when the extension has the permission).
      try {
        if (chrome.storage && chrome.storage.local) return chrome.storage.local.get('__ptReportsOff', function (o) { void chrome.runtime.lastError; if (o && o.__ptReportsOff === CFG.e) done(false); else rest(); });
      } catch (e) {}
      rest();
    }

    // The first frame in THIS extension's code, with the reporter's own lines skipped
    // and the file's real line number restored.
    function frame(stack) {
      var re = new RegExp('chrome-extension://' + ID + '/([^\\s):]+):(\\d+):(\\d+)', 'g'), m;
      while ((m = re.exec(String(stack || '')))) {
        var l = +m[2];
        if (m[1] === CFG.f) { if (l <= CFG.o) continue; l -= CFG.o; }
        return { f: m[1], l: l, c: +m[3] };
      }
      return null;
    }
    function fixLine(file, line) { return file && String(file).replace('chrome-extension://' + ID + '/', '') === CFG.f && line > CFG.o ? line - CFG.o : line; }
    function ours(stack, filename) {
      return (filename && String(filename).indexOf('chrome-extension://' + ID) === 0) || String(stack || '').indexOf('chrome-extension://' + ID) >= 0;
    }
    function hostOf(u) { try { return new URL(String(u), G.location && G.location.href).host; } catch (e) { return ''; } }

    function push(kind, msg, stack, filename, line, col) {
      try {
        msg = String(msg == null ? '' : msg).replace(/\s+/g, ' ').slice(0, 600);
        if (!msg) return;
        var fr = frame(stack) || (filename ? { f: String(filename).replace('chrome-extension://' + ID + '/', ''), l: fixLine(filename, line), c: col } : null);
        var sig = kind + '|' + msg + '|' + (fr ? fr.f + ':' + fr.l : '');
        if (seen[sig]) return; seen[sig] = 1;
        if (Date.now() - hourStart > 3600e3) { hourStart = Date.now(); sent = 0; }
        if (sent >= 50) return; sent++;
        var host = '', path = '';
        if (isContent) { try { host = G.location.host; path = G.location.pathname; } catch (e) {} }
        Q.push({ kind: kind, message: msg, file: fr && fr.f, line: fr && fr.l, column: fr && fr.c, context: CFG.c, host: host, path: path, version: V, build: CFG.b });
        RECENT.push({ message: msg, file: fr && fr.f, line: fr && fr.l }); if (RECENT.length > 20) RECENT.shift();
        if (!timer) timer = setTimeout(flush, 3000);
      } catch (e) {}
    }

    function post(batch) {
      if (!ORIG_FETCH || !batch.length) return;
      try { ORIG_FETCH(CFG.u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: CFG.k, reports: batch }), keepalive: true, credentials: 'omit' }).then(function (r) { if (r && r.status === 410) stopForGood(); }, function () {}); } catch (e) {}
    }
    function flush() {
      timer = null;
      var batch = Q.splice(0, 20);
      if (Q.length) timer = setTimeout(flush, 3000);
      if (!batch.length) return;
      if (isContent) {
        // The background decides with chrome.management; no background, decide here.
        try {
          chrome.runtime.sendMessage({ __ptReport: batch }, function () {
            if (chrome.runtime.lastError) decide(function (on) { if (on) post(batch); });
          });
        } catch (e) { decide(function (on) { if (on) post(batch); }); }
        return;
      }
      decide(function (on) { if (on) post(batch); });
    }

    // Only the BACKGROUND takes forwarded reports. runtime messages reach every open
    // extension page too, so a popup listening as well posted each content-script error
    // twice (measured in the Chrome test, 5 Oct 2026).
    if (CFG.c === 'background' && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener(function (m, _sender, sendResponse) {
        if (m && m.__ptReport && Object.prototype.toString.call(m.__ptReport) === '[object Array]') {
          for (var i = 0; i < m.__ptReport.length && i < 20; i++) { var r = m.__ptReport[i]; if (r && r.message) { Q.push(r); } }
          if (!timer) timer = setTimeout(flush, 1000);
          // Answer at once (no channel held open), so the content script knows it arrived
          // and does not post the same batch itself.
          try { sendResponse({ ok: 1 }); } catch (e) {}
        }
      });
    }

    G.addEventListener('error', function (e) {
      if (!e || (typeof ErrorEvent !== 'undefined' && !(e instanceof ErrorEvent))) return; // a failed <img>, not code
      var st = e.error && e.error.stack;
      if (!ours(st, e.filename) && isContent) return;
      push('error', e.message || (e.error && e.error.message), st, e.filename, e.lineno, e.colno);
    });
    G.addEventListener('unhandledrejection', function (e) {
      var r = e && e.reason, st = r && r.stack;
      if (isContent && st && !ours(st)) return;
      push('rejection', (r && (r.message || r)) || 'Unhandled promise rejection', st);
    });

    if (G.console && typeof G.console.error === 'function') {
      var origErr = G.console.error;
      G.console.error = function () {
        try {
          var parts = [];
          for (var i = 0; i < arguments.length && i < 4; i++) {
            var a = arguments[i];
            parts.push(a && a.message ? a.message : typeof a === 'string' ? a : (function () { try { return JSON.stringify(a).slice(0, 200); } catch (x) { return String(a); } })());
          }
          var st = new Error().stack;
          // An expected case said as an error ("... expected on non-watch pages") is not a fault.
          var said = parts.join(' ');
          if (/(^|[^n])expected\b|\bnon-[\w-]+ pages?\b|\bnot on this page\b/i.test(said) && !/unexpected/i.test(said) && !(arguments[1] && arguments[1].stack)) return origErr.apply(this, arguments);
          if (!isContent || ours(st)) push('console', said, st);
        } catch (x) {}
        return origErr.apply(this, arguments);
      };
    }

    // A failed Supabase call names the missing piece (tracker 2.7: "Network Connect Error"
    // and "can't save a note" never said which). Only the reply's error code and the table
    // or function name are kept, in fixed words; never the row, the reply text or a value.
    function sbWhy(res, url, method) {
      var u; try { u = new URL(String(url), G.location && G.location.href); } catch (e) { return null; }
      var h = u.host;
      if (!(h.slice(-12) === '.supabase.co' || h.slice(-12) === '.supabase.in')) return null;
      var seg = u.pathname.split('/'), area = seg[1] || '', name = '';
      try { name = decodeURIComponent(seg[3] || '').slice(0, 60); } catch (e) {}
      var m = String(method || 'GET').toUpperCase();
      var verb = m === 'POST' ? 'saving to' : m === 'PATCH' || m === 'PUT' ? 'updating' : m === 'DELETE' ? 'deleting from' : 'reading';
      var st = res.status;
      return res.clone().text().then(function (t) {
        var code = '', msg = '';
        try { var j = JSON.parse(t); code = String(j.code || j.error_code || j.error || '').slice(0, 40); msg = String(j.message || j.msg || j.error_description || ''); } catch (e) {}
        var q = '"' + name + '"';
        if (area === 'rest') {
          if (code === '42501') return 'Supabase blocked ' + verb + ' table ' + q + ' (row-level security, 42501): its policy does not allow this. Usually the user is not signed in, or the row user_id is not the signed-in user.';
          if (code === 'PGRST205' || code === '42P01' || st === 404) return 'Supabase table ' + q + ' does not exist (' + (code || st) + '): the SQL migration has not been run in this project.';
          if (code === 'PGRST204' || code === '42703') return 'A column the code sends to table ' + q + ' does not exist (' + code + '): the SQL and the code disagree.';
          if (code === '23502') return 'A required column of table ' + q + ' was left empty when ' + verb.replace(' to', '').replace(' from', '') + ' (23502).';
          if (code === '23505') return 'That row already exists in table ' + q + ' (unique value, 23505).';
          if (code === 'PGRST301' || code === 'PGRST302' || msg.indexOf('JWT expired') >= 0) return 'The Supabase sign-in has expired or is not valid (' + (code || st) + ') while ' + verb + ' table ' + q + ': the session needs refreshing.';
          if (st === 401 && msg.indexOf('API key') >= 0) return 'Supabase rejected the anon key (401) while ' + verb + ' table ' + q + '.';
        }
        if (area === 'functions') {
          if (st === 404) return 'Supabase Edge Function ' + q + ' is not deployed (404).';
          if (st === 401) return 'Supabase Edge Function ' + q + ' refused the call (401): it needs a signed-in user, or the anon key in the Authorization header.';
          if (st >= 500) return 'Supabase Edge Function ' + q + ' failed (HTTP ' + st + '): check its secrets and its logs in Supabase.';
        }
        if (area === 'auth') {
          if (code === 'invalid_credentials' || msg.indexOf('Invalid login') >= 0) return 'Supabase sign-in: wrong email or password (' + (code || st) + ').';
          if (code === 'email_not_confirmed') return 'Supabase sign-in: the email address is not confirmed yet.';
          if (code === 'user_already_exists') return 'Supabase sign-up: that email already has an account.';
          if (code === 'over_email_send_rate_limit' || st === 429) return 'Supabase sign-in: too many attempts, Supabase asked to wait (429).';
        }
        return null;
      }, function () { return null; });
    }

    if (ORIG_FETCH) {
      G.fetch = function (input, init) {
        var url = typeof input === 'string' ? input : (input && input.url) || '';
        var callSite = new Error().stack;
        var p = ORIG_FETCH(input, init);
        if (String(url).indexOf(CFG.u) === 0) return p;
        return p.then(function (res) {
          if (res && !res.ok && res.type !== 'opaque') {
            var plain = 'HTTP ' + res.status + ' from ' + hostOf(url);
            var why = null;
            try { why = sbWhy(res, url, (init && init.method) || (input && input.method)); } catch (e) {}
            if (why) why.then(function (w) { push('fetch', w || plain, callSite); }, function () { push('fetch', plain, callSite); });
            else push('fetch', plain, callSite);
          }
          return res;
        }, function (err) {
          push('fetch', 'Network error (' + ((err && err.message) || 'failed') + ') calling ' + hostOf(url), callSite);
          throw err;
        });
      };
    }

    // chrome.runtime.lastError is only visible inside the callback, so wrap the calls
    // extensions make most. Promise-style calls are left exactly as they were; their
    // failures surface as unhandled rejections when nobody catches them.
    function wrap(ns, name, kind) {
      try {
        var obj = ns && ns(); if (!obj || typeof obj[name] !== 'function') return;
        var orig = obj[name];
        obj[name] = function () {
          var args = Array.prototype.slice.call(arguments), last = args[args.length - 1];
          if (typeof last === 'function') {
            var callSite = new Error().stack;
            args[args.length - 1] = function () {
              var le = chrome.runtime.lastError;
              if (le && le.message) push(kind, name + ': ' + le.message, callSite);
              return last.apply(this, arguments);
            };
          }
          return orig.apply(obj, args);
        };
      } catch (e) {}
    }
    wrap(function () { return chrome.runtime; }, 'sendMessage', 'lastError');
    wrap(function () { return chrome.tabs; }, 'sendMessage', 'lastError');
    wrap(function () { return chrome.tabs; }, 'query', 'lastError');
    wrap(function () { return chrome.tabs; }, 'create', 'lastError');
    wrap(function () { return chrome.storage && chrome.storage.local; }, 'get', 'lastError');
    wrap(function () { return chrome.storage && chrome.storage.local; }, 'set', 'lastError');
    wrap(function () { return chrome.scripting; }, 'executeScript', 'inject');

    // A picture of a document, drawn from its own DOM (no permission needed).
function snapDoc(cb) {
      try {
        var de = document.documentElement;
        var W = Math.min(de.clientWidth || 400, 1200), H = Math.min(Math.max(de.scrollHeight || 0, de.clientHeight || 300), 2400);
        var css = '';
        for (var i = 0; i < document.styleSheets.length; i++) { try { var rs = document.styleSheets[i].cssRules; for (var j = 0; j < rs.length; j++) css += rs[j].cssText + ' '; } catch (e) {} }
        var root = de.cloneNode(true);
        var drop = root.querySelectorAll('script,link,style,#__ptReporterNote,#__ptReportBox');
        for (var k = 0; k < drop.length; k++) drop[k].parentNode && drop[k].parentNode.removeChild(drop[k]);
        var st = document.createElement('style'); st.textContent = css; (root.querySelector('head') || root).appendChild(st);
        var xml = new XMLSerializer().serializeToString(root);
        var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '"><foreignObject x="0" y="0" width="100%" height="100%">' + xml + '</foreignObject></svg>';
        var img = new Image();
        img.onload = function () {
          try {
            var c = document.createElement('canvas'); c.width = W; c.height = H;
            var g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H); g.drawImage(img, 0, 0);
            var url = c.toDataURL('image/jpeg', 0.7);
            cb(url.length <= 1400000 ? url : c.toDataURL('image/jpeg', 0.4));
          } catch (e) { cb(null); }
        };
        img.onerror = function () { cb(null); };
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      } catch (e) { cb(null); }
    }

    // THE PAGE THE EXTENSION WORKS ON (R11, Udaya 23 Oct 2026): only when the person ticks
    // it in "Something's wrong?", and they can see the layout before sending. Masked here,
    // and again on our server (pageLayout.js). Only in this test copy (decide()).
    if (isContent && G.document && chrome.runtime.onMessage) {

  var PT_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  var PT_DATE = /\b\d{4}-\d{1,2}-\d{1,2}\b|\b\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}\b/g;
  var PT_PHONE = /\(?\+?\d[\d\s().-]{6,}\d/g;
  var PT_LONGNUM = /\d{5,}/g;
  var PT_POSTAL = /\b[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d\b|\b\d{5}-\d{4}\b/g;
  var PT_STREET = /\b\d{1,5}\s+(?:[A-Za-z]+\s){0,3}(?:St|Street|Rd|Road|Ave|Avenue|Dr|Drive|Ln|Lane|Blvd|Boulevard|Way|Ct|Court|Cres|Crescent|Pl|Place|Hwy|Highway|Pkwy|Terrace|Trail)\b\.?/gi;
  function ptMaskPersonal(s) {
    return String(s || '').replace(PT_EMAIL, '[email]').replace(PT_STREET, '[address]').replace(/\[address\][^\n]*/g, '[address]').replace(PT_DATE, '[date]').replace(PT_POSTAL, '[postal code]').replace(PT_PHONE, '[phone]').replace(PT_LONGNUM, '[number]');
  }
  // A value that is a code word (an id, a class, a field name) and nothing personal.
  function ptCodeWord(v) {
    var m = ptMaskPersonal(v);
    if (m !== v) return m;
    if (/^[A-Za-z0-9_:.\-\[\]\/#]{1,60}$/.test(v)) return v;
    if (/^[A-Za-z0-9_\- ]{1,80}$/.test(v) && v.split(' ').every(function (w) { return /^[a-z0-9_\-]*$/.test(w) || /^[A-Za-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(w) && w.length <= 20; }) && !/^[A-Z][a-z]+ [A-Z][a-z]+$/.test(v)) return v;
    return '[hidden]';
  }


  function ptPageLayout() {
    var doc = document, body = doc.body;
    if (!body) return '';
    var CONTROLS = 'input,select,textarea,button,[role=checkbox],[role=button],[role=switch]';
    var all = [].slice.call(doc.querySelectorAll(CONTROLS)).filter(function (el) { return !el.closest('#__ptReportBox,#__ptReporterNote'); });
    // The part the extension works on: the smallest element holding most of the controls.
    var root = body;
    if (all.length) {
      var want = Math.ceil(all.length * 0.8), el = all[Math.floor(all.length / 2)];
      while (el && el !== body) { if (el.querySelectorAll(CONTROLS).length >= want) { root = el; break; } el = el.parentElement; }
      // A table's body or row: the whole table, so its column headings come too.
      var table = root.closest && root.closest('table');
      if (table && root !== table) root = table;
    }
    // Words the page itself repeats are its labels ("Email to" on every row).
    var counts = {};
    var tw = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT, null);
    // Counted after masking, so "Email to [email]" on every row counts as one repeated label.
    for (var n = tw.nextNode(), k = 0; n && k < 40000; n = tw.nextNode(), k++) { var t = ptMaskPersonal(n.nodeValue.replace(/\s+/g, ' ').trim()); if (t && t.length <= 60) counts[t] = (counts[t] || 0) + 1; }
    function label(t, el) {
      t = ptMaskPersonal(t.replace(/\s+/g, ' ').trim());
      if (!t) return '';
      var heading = el && el.closest && el.closest('th,thead,legend,caption,button,[role=columnheader],summary,option');
      // Twice on the page is a label too (an offer two clients have), unless it reads like
      // a person's name: two or three capitalised words, letters only.
      var nameLike = /^[A-Z][a-z\u00e0-\u00ff]*(?:['\u2019-][A-Za-z\u00e0-\u00ff]+)*(?: [A-Z][a-z\u00e0-\u00ff]*(?:['\u2019-][A-Za-z\u00e0-\u00ff]+)*){1,2}$/.test(t);
      if (t.length <= 60 && ((counts[t] || 0) >= 3 || ((counts[t] || 0) === 2 && !nameLike) || heading)) return t;
      return '[text, ' + t.length + ' characters]';
    }
    var KEEP = /^(id|class|name|type|for|role|href|checked|disabled|selected|multiple|required|readonly|colspan|rowspan|aria-[\w-]+|data-[\w-]+|title|alt|placeholder|action|method|tabindex)$/;
    var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, SVG: 1, IFRAME: 1, TEMPLATE: 1, CANVAS: 1, VIDEO: 1, AUDIO: 1, IMG: 0 };
    var out = [], budget = 18000, size = 0;
    function line(s) { if (size > budget) return false; out.push(s); size += s.length + 1; return true; }
    function attrs(el) {
      var a = [], isPw = el.tagName === 'INPUT' && String(el.type).toLowerCase() === 'password';
      if (isPw) return ' type="password"';
      for (var i = 0; i < el.attributes.length && a.length < 12; i++) {
        var at = el.attributes[i], nm = at.name.toLowerCase();
        if (!KEEP.test(nm) || nm === 'value') continue;
        var v = String(at.value || '');
        if (/^(checked|disabled|selected|multiple|required|readonly)$/.test(nm)) { a.push(nm); continue; }
        if (nm === 'href') v = v.replace(/[?#].*$/, '').replace(/^https?:\/\/[^/]+/, '');
        if (/^(title|alt|placeholder|aria-label)$/.test(nm)) v = label(v, el);
        else v = ptCodeWord(v.slice(0, 120));
        a.push(nm + '="' + v + '"');
      }
      // The live state the extension changes, never the value someone typed.
      if (el.tagName === 'INPUT' && /^(checkbox|radio)$/i.test(el.type) && el.checked && !el.hasAttribute('checked')) a.push('(ticked now)');
      return a.length ? ' ' + a.join(' ') : '';
    }
    function walk(el, depth) {
      if (depth > 14 || size > budget) return;
      if (SKIP[el.tagName] === 1) { line(pad(depth) + '<' + el.tagName.toLowerCase() + '> (skipped)'); return; }
      if (el.id === '__ptReportBox' || el.id === '__ptReporterNote') return;
      line(pad(depth) + '<' + el.tagName.toLowerCase() + attrs(el) + '>');
      var kids = el.childNodes, rows = 0, shownRows = 0, sameTag = null;
      // A long list or table: the first 4 rows, then how many more.
      var elKids = [].filter.call(kids, function (c) { return c.nodeType === 1; });
      var repeats = elKids.length > 6 && elKids.every(function (c) { return c.tagName === elKids[0].tagName; });
      for (var i = 0; i < kids.length; i++) {
        var c = kids[i];
        if (c.nodeType === 3) { var t = label(c.nodeValue, el); if (t) line(pad(depth + 1) + t); continue; }
        if (c.nodeType !== 1) continue;
        if (repeats) { rows++; if (shownRows >= 4) continue; shownRows++; }
        walk(c, depth + 1);
      }
      if (repeats && rows > shownRows) line(pad(depth + 1) + '... ' + (rows - shownRows) + ' more <' + elKids[0].tagName.toLowerCase() + '> like these');
    }
    function pad(d) { return new Array(d + 1).join('  '); }
    line('Page: ' + location.host + location.pathname.replace(/\/\d{3,}(?=\/|$)/g, '/[number]') + ' \u00b7 ' + all.length + ' controls on the page, ' + (root.querySelectorAll ? root.querySelectorAll(CONTROLS).length : 0) + ' in the part shown');
    walk(root, 0);
    if (size > budget) out.push('... (cut here, the page is long)');
    return out.join('\n');
  }

      chrome.runtime.onMessage.addListener(function (m, _s, reply) {
        if (!m || !m.__ptPage) return;
        decide(function (on) {
          if (!on) { try { reply({ off: 1 }); } catch (e) {} return; }
          var out = {};
          try { if (m.__ptPage.layout) out.layout = ptPageLayout(); } catch (e) { out.layout = null; }
          if (m.__ptPage.shot) snapDoc(function (u) { out.shot = u; try { reply(out); } catch (e) {} });
          else { try { reply(out); } catch (e) {} }
        });
        return true;
      });
    }
    // "Error reporting is on while you test", with an off switch, on the extension's own
    // pages. Only once we know reporting is really on.
    if (!isContent && CFG.c !== 'background' && G.document) {
      decide(function (on) {
        if (!on) return;
        function show() {
          try {
            if (!document.body || document.getElementById('__ptReporterNote')) return;
            var d = document.createElement('div');
            d.id = '__ptReporterNote';
            d.setAttribute('style', 'position:fixed;left:6px;bottom:6px;z-index:2147483647;font:11px/1.4 system-ui,sans-serif;background:rgba(17,24,39,.85);color:#fff;padding:4px 8px;border-radius:8px;display:flex;gap:6px;align-items:center;max-width:min(360px,calc(100vw - 12px));');
            // Says what is sent: the trace sends the addresses of pages it runs on (Udaya, 28 Oct
            // 2026: "Error reporting is on" alone did not say that).
            d.textContent = CFG.m
              ? 'Error reports are on while you test. Errors, the addresses of pages it runs on, and whether its numbers match the page are sent to PlugThis to fix problems.'
              : 'Error reports are on while you test. Errors and the addresses of pages it runs on are sent to PlugThis to fix problems.';
            var off = document.createElement('button');
            off.type = 'button'; off.textContent = 'Turn off';
            off.setAttribute('style', 'all:unset;cursor:pointer;text-decoration:underline;font:inherit;color:#fff;');
            off.onclick = function () {
              stopForGood();
              try { ORIG_FETCH && ORIG_FETCH(CFG.u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: CFG.k, off: true }), credentials: 'omit' }).catch(function () {}); } catch (e) {}
              d.remove();
            };
            var hide = document.createElement('button');
            hide.type = 'button'; hide.textContent = '\u00d7'; hide.setAttribute('aria-label', 'Hide');
            hide.setAttribute('style', 'all:unset;cursor:pointer;font:inherit;color:#fff;opacity:.8;');
            hide.onclick = function () { d.remove(); };
            // "Something's wrong?" (tracker 5.7): what they expected, the last errors, and a
            // picture of this page drawn from its own DOM (no permission needed; typed values
            // are not copied). Never a picture of a website.
            var wrong = document.createElement('button');
            wrong.type = 'button'; wrong.textContent = 'Something\u2019s wrong?';
            wrong.setAttribute('style', 'all:unset;cursor:pointer;font:inherit;font-weight:600;color:#fff;text-decoration:underline;');
            wrong.onclick = function () { openBox(d); };
            d.appendChild(wrong); d.appendChild(off); d.appendChild(hide);
            document.body.appendChild(d);
          } catch (e) {}
        }
        function snap(cb) { snapDoc(cb); }
        function openBox(note) {
          try {
            if (document.getElementById('__ptReportBox')) return;
            var b = document.createElement('div');
            b.id = '__ptReportBox';
            b.setAttribute('style', 'position:fixed;left:6px;bottom:34px;z-index:2147483647;width:300px;max-width:calc(100vw - 12px);max-height:calc(100vh - 44px);overflow:auto;box-sizing:border-box;font:12px/1.4 system-ui,sans-serif;background:#fff;color:#111;border:1px solid #d1d5db;border-radius:10px;padding:10px;box-shadow:0 6px 24px rgba(0,0,0,.18);display:flex;flex-direction:column;gap:6px;');
            var t = document.createElement('div'); t.textContent = 'What did you expect to happen?'; t.setAttribute('style', 'font-weight:600;');
            var ta = document.createElement('textarea'); ta.rows = 3; ta.setAttribute('style', 'width:100%;box-sizing:border-box;font:inherit;border:1px solid #d1d5db;border-radius:6px;padding:5px;resize:vertical;');
            // Nothing is sent about a page unless it is ticked here (R11): both boxes start
            // unticked. A page job (the extension has a content script) is asked about the
            // website tab; otherwise the extension's own page.
            var hasPage = !!(MAN.content_scripts && MAN.content_scripts.length && chrome.tabs && chrome.tabs.query);
            var small = 'font-size:11px;color:#6b7280;margin:-2px 0 2px 22px;';
            function tick(text, sub) {
              var l = document.createElement('label'); l.setAttribute('style', 'display:flex;gap:6px;align-items:flex-start;font-weight:600;');
              var c = document.createElement('input'); c.type = 'checkbox'; c.checked = false; c.setAttribute('style', 'margin-top:2px;');
              l.appendChild(c); l.appendChild(document.createTextNode(text));
              var d = document.createElement('div'); d.setAttribute('style', small); d.textContent = sub;
              return { label: l, box: c, sub: d };
            }
            var lay = hasPage ? tick('Include the layout of this page (recommended)', 'The boxes, buttons, rows and labels on this page, so we can see where it went wrong. Names, emails, phone numbers and other details are hidden.') : null;
            var pic = hasPage ? tick('Include a picture of this page', 'A screenshot of this tab. It may show names, emails or other private details.')
              : tick('Include a picture of this page', 'A picture of this extension page.');
            var cbx = pic.box;
            var preview = document.createElement('pre'); preview.hidden = true;
            preview.setAttribute('style', 'margin:0 0 0 22px;max-height:160px;overflow:auto;font:10px/1.35 ui-monospace,Menlo,monospace;background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;padding:6px;white-space:pre;');
            var see = null;
            // The active tab's content script answers with exactly what would be sent.
            function fromPage(want, cb) {
              try {
                chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
                  void chrome.runtime.lastError;
                  var tab = tabs && tabs[0];
                  if (!tab || tab.id == null) return cb(null, tab);
                  chrome.tabs.sendMessage(tab.id, { __ptPage: want }, function (r) { void chrome.runtime.lastError; cb(r || null, tab); });
                });
              } catch (e) { cb(null, null); }
            }
            if (lay) {
              see = document.createElement('a'); see.href = '#'; see.textContent = 'See exactly what will be sent';
              see.setAttribute('style', 'font-size:11px;color:#2563eb;margin:-2px 0 2px 22px;');
              see.onclick = function (e) {
                e.preventDefault();
                if (!preview.hidden) { preview.hidden = true; see.textContent = 'See exactly what will be sent'; return; }
                preview.textContent = 'Reading the page\u2026'; preview.hidden = false;
                fromPage({ layout: true }, function (r) {
                  preview.textContent = r && r.layout ? r.layout : 'This extension does not run on this tab, so there is no page layout to send.';
                  see.textContent = 'Hide';
                });
              };
            }
            var hint = document.createElement('div'); hint.setAttribute('style', 'font-size:11px;color:#6b7280;');
            hint.textContent = 'Also sent: the last errors this extension saw. Never your passwords or what you typed into websites.';
            var only = document.createElement('div'); only.setAttribute('style', 'font-size:11px;color:#374151;');
            only.textContent = 'Only what you tick is sent to PlugThis, and it is used only to fix this problem.';
            var row = document.createElement('div'); row.setAttribute('style', 'display:flex;gap:6px;');
            var send = document.createElement('button'); send.type = 'button'; send.textContent = 'Send to PlugThis';
            send.setAttribute('style', 'all:unset;cursor:pointer;background:#111;color:#fff;border-radius:6px;padding:4px 10px;font-weight:600;');
            var cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = 'Cancel';
            cancel.setAttribute('style', 'all:unset;cursor:pointer;border:1px solid #d1d5db;border-radius:6px;padding:3px 10px;');
            var status = document.createElement('div'); status.setAttribute('style', 'font-size:11px;color:#6b7280;');
            cancel.onclick = function () { b.remove(); };
            send.onclick = function () {
              var words = String(ta.value || '').trim();
              if (!words) { status.textContent = 'Write what you expected first.'; return; }
              send.textContent = 'Sending\u2026'; send.style.opacity = '.6';
              b.style.visibility = 'hidden'; if (note) note.style.visibility = 'hidden';
              function go(shot) {
                b.style.visibility = ''; if (note) note.style.visibility = '';
                var body = { key: CFG.k, report: { message: words.slice(0, 1000), shot: (!hasPage && shot) || undefined, page: hasPage && (page.layout || page.shot) ? page : undefined, errors: RECENT.slice(-20), context: CFG.c, version: V } };
                if (!ORIG_FETCH) { status.textContent = 'Could not send.'; return; }
                ORIG_FETCH(CFG.u + '/user-report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'omit' }).then(function (r) {
                  if (r && (r.status === 204 || r.ok)) { b.textContent = 'Sent to PlugThis. It shows in your project\u2019s chat.'; setTimeout(function () { b.remove(); }, 3000); }
                  else { send.textContent = 'Send to PlugThis'; send.style.opacity = ''; status.textContent = 'Could not send (' + (r && r.status) + '). Try again.'; }
                }, function () { send.textContent = 'Send to PlugThis'; send.style.opacity = ''; status.textContent = 'Could not send. Check your connection.'; });
              }
              var page = {};
              if (hasPage) {
                if (!lay.box.checked && !pic.box.checked) return go(null);
                fromPage({ layout: lay.box.checked, shot: false }, function (r, tab) {
                  if (r && r.layout) page.layout = String(r.layout).slice(0, 20000);
                  if (!pic.box.checked) return go(null);
                  // A picture of the tab: Chrome's own capture when this extension may, else
                  // the page drawn from its DOM by the content script.
                  function viaPage() { fromPage({ shot: true }, function (r2) { if (r2 && r2.shot) page.shot = r2.shot; go(null); }); }
                  try {
                    chrome.tabs.captureVisibleTab(tab ? tab.windowId : null, { format: 'jpeg', quality: 60 }, function (u) {
                      if (chrome.runtime.lastError || !u) return viaPage();
                      page.shot = u.length <= 1400000 ? u : undefined; go(null);
                    });
                  } catch (e) { viaPage(); }
                });
                return;
              }
              if (cbx.checked) setTimeout(function () { snap(go); }, 50); else go(null);
            };
            row.appendChild(send); row.appendChild(cancel);
            b.appendChild(t); b.appendChild(ta);
            if (lay) { b.appendChild(lay.label); b.appendChild(lay.sub); b.appendChild(see); b.appendChild(preview); }
            b.appendChild(pic.label); b.appendChild(pic.sub); b.appendChild(hint); b.appendChild(only); b.appendChild(row); b.appendChild(status);
            document.body.appendChild(b);
            ta.focus();
          } catch (e) {}
        }
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
      });
    }
  } catch (e) {}
})();

/* plugthis-trace v1: records timings for PlugThis only while this extension is loaded unpacked. */
;(function () {
  try {
    var G = typeof self !== 'undefined' ? self : window;
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id || G.__ptTrace) return;
    G.__ptTrace = true;
    var CFG = {"u":"https://api.plugthis.ai/v1/diagnostics/6b15530d3f8d72697e04de07","k":"K98RBo29nKIJ7g6eHm2sfo32_I1_VUEq","c":"content","stallMs":30000,"flushMs":5000,"maxEvents":300,"s":false,"e":"0","pv":[],"ph":""};
    var isContent = CFG.c === 'content';
    var T0 = Date.now(), runId = Math.random().toString(36).slice(2, 10) + T0.toString(36);
    var events = [], queued = [], lastActivity = T0, enabled = null, timer = null, seq = 0;
    var pending = {}; // id -> {type, at}
    var MAN = {}; try { MAN = chrome.runtime.getManifest() || {}; } catch (e) {}
    var origFetch = G.fetch && G.fetch.bind(G);
    // Never the page's localStorage from a content script: that is the website's own.
    function off() { if (isContent) return false; try { return G.localStorage && G.localStorage.getItem('__ptReportsOff') === CFG.e; } catch (e) { return false; } }
    // Off for good in THIS part, and remembered where this part can: Turn off, or a 410
    // from PlugThis (reporting turned off for this project), reaches every part this way.
    function stopForGood() {
      enabled = false; queued = [];
      if (!isContent) { try { G.localStorage && G.localStorage.setItem('__ptReportsOff', CFG.e); } catch (e) {} }
      try { chrome.storage && chrome.storage.local && chrome.storage.local.set({ __ptReportsOff: CFG.e }); } catch (e) {}
    }
    function decide(done) {
      if (enabled !== null) return done(enabled);
      if (MAN.update_url || !CFG.s || off()) { enabled = false; return done(false); }
      function rest() {
        if (chrome.management && chrome.management.getSelf) {
          try { chrome.management.getSelf(function (i) { enabled = !!(i && i.installType === 'development'); done(enabled); }); } catch (e) { enabled = false; done(false); }
        } else { enabled = !MAN.update_url; done(enabled); }
      }
      try {
        if (chrome.storage && chrome.storage.local) return chrome.storage.local.get('__ptReportsOff', function (o) { void chrome.runtime.lastError; if (o && o.__ptReportsOff === CFG.e) { enabled = false; done(false); } else rest(); });
      } catch (e) {}
      rest();
    }
    function now() { return Date.now() - T0; }
    // One repeating message must not fill the run (R11, Ben, 23 Oct: AUTO_CHECKER_STATS every
    // few seconds filled 300 events in minutes, and the measurement build's [PT-DIAG] lines
    // and the real runs after it were dropped). Each message type keeps its first 20 of each
    // kind; [PT-DIAG] lines have their own room.
    var perType = {}, diagCount = 0;
    function push(ev) {
      if (ev.k === 'diag') { if (diagCount >= CFG.maxEvents) return; diagCount++; }
      else {
        if (events.length >= CFG.maxEvents) return;
        if (ev.m) { var key = ev.k + ':' + ev.m; perType[key] = (perType[key] || 0) + 1; if (perType[key] > 20) return; }
      }
      ev.t = now(); events.push(ev); queued.push(ev); lastActivity = Date.now();
      if (!timer) timer = setTimeout(flush, CFG.flushMs);
    }
    function send(batch) {
      if (!origFetch) return;
      try { origFetch(CFG.u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ k: undefined, key: CFG.k, trace: batch }), keepalive: true, credentials: 'omit' }).then(function (r) { if (r && r.status === 410) stopForGood(); }, function () {}); } catch (e) {}
    }
    function flush() {
      timer = null;
      if (!queued.length) return;
      var batch = { runId: runId, t0: T0, context: CFG.c, version: MAN.version || '', host: isContent ? location.host : '', path: isContent ? location.pathname : '', events: queued.splice(0, queued.length) };
      if (isContent) {
        try { chrome.runtime.sendMessage({ __ptTrace: batch }, function () { void chrome.runtime.lastError; }); } catch (e) {}
        return;
      }
      decide(function (on) { if (on) send(batch); });
    }
    if (!isContent && CFG.c === 'background' && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener(function (m, _s, reply) {
        if (m && m.__ptTrace && m.__ptTrace.events) { decide(function (on) { if (on) send(m.__ptTrace); }); try { reply({ ok: 1 }); } catch (e) {} }
      });
    }
    function typeOf(msg) {
      if (typeof msg === 'string') return /^[A-Za-z0-9_.:-]{1,40}$/.test(msg) ? msg : '(text)';
      if (msg && typeof msg === 'object') {
        if (msg.__ptReport || msg.__ptTrace || msg.__ptPage || msg.__ptNums) return null;
        var keys = ['type', 'action', 'cmd', 'command', 'kind', 'name', 'op', 'method'];
        for (var i = 0; i < keys.length; i++) { var v = msg[keys[i]]; if (typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,40}$/.test(v)) return v; }
        return '(message)';
      }
      return '(message)';
    }
    // ── messages: send, answer, re-send before an answer ──
    function trackSend(type, to) {
      if (type === null) return null;
      var id = ++seq;
      // A re-send is the same message again after waiting (a retry). Two notifications of one
      // type in the same second are not (ChatLog, 12 Oct: 98 false "sent again after 0.0 s").
      for (var p in pending) if (pending[p].type === type && Date.now() - pending[p].at >= 1000) { push({ k: 'resend', m: type, after: Date.now() - pending[p].at }); break; }
      pending[id] = { type: type, at: Date.now() };
      push({ k: 'send', m: type, to: to });
      return id;
    }
    function trackAnswer(id, err) {
      if (!id || !pending[id]) return;
      var p = pending[id]; delete pending[id];
      push({ k: 'answer', m: p.type, ms: Date.now() - p.at, err: err ? String(err).slice(0, 120) : undefined });
    }
    function wrapSend(obj, name, to, msgIndex) {
      if (!obj || typeof obj[name] !== 'function') return;
      var orig = obj[name];
      obj[name] = function () {
        var args = Array.prototype.slice.call(arguments);
        var id = trackSend(typeOf(args[msgIndex]), to);
        var cbAt = -1;
        for (var i = args.length - 1; i > msgIndex; i--) if (typeof args[i] === 'function') { cbAt = i; break; }
        if (cbAt >= 0) {
          var cb = args[cbAt];
          args[cbAt] = function () { var le = chrome.runtime.lastError; trackAnswer(id, le && le.message); return cb.apply(this, arguments); };
          return orig.apply(this, args);
        }
        var r = orig.apply(this, args);
        if (r && typeof r.then === 'function') r.then(function () { trackAnswer(id); }, function (e) { trackAnswer(id, e && e.message); });
        return r;
      };
    }
    wrapSend(chrome.runtime, 'sendMessage', 'runtime', 0);
    if (chrome.tabs) wrapSend(chrome.tabs, 'sendMessage', 'tab', 1);
    // ── the receiving side: how long a handler took to answer ──
    if (chrome.runtime.onMessage && chrome.runtime.onMessage.addListener) {
      var add = chrome.runtime.onMessage.addListener.bind(chrome.runtime.onMessage);
      chrome.runtime.onMessage.addListener = function (fn) {
        return add(function (msg, sender, sendResponse) {
          var type = typeOf(msg);
          if (type === null) return fn.apply(this, arguments);
          var at = Date.now(); push({ k: 'recv', m: type });
          var replied = false;
          var wrapped = function () { if (!replied) { replied = true; push({ k: 'reply', m: type, ms: Date.now() - at }); } return sendResponse.apply(this, arguments); };
          return fn.call(this, msg, sender, wrapped);
        });
      };
    }
    // ── requests: timing, status, and the SHAPE of a JSON reply ──
    var PAGING = ['total', 'count', 'limit', 'offset', 'page', 'per_page', 'page_size', 'has_more'];
    // The KIND of a value, never the value: so a fix can know that dates arrive as ISO
    // strings without anything the user wrote leaving the browser (10 Oct, ChatGPT dates).
    function kindOf(v) {
      if (v === null) return 'null';
      if (Array.isArray(v)) return 'arr';
      if (typeof v === 'boolean') return 'bool';
      if (typeof v === 'number') return v > 1e12 && v < 1e14 ? 'epoch-ms' : v > 1e9 && v < 1e11 ? 'epoch-s' : 'num';
      if (typeof v === 'string') return /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(v) ? 'iso' : 'str';
      return typeof v === 'object' ? 'obj' : 'other';
    }
    function itemShape(list) {
      var first = null;
      for (var i = 0; i < list.length && i < 5; i++) if (list[i] && typeof list[i] === 'object' && !Array.isArray(list[i])) { first = list[i]; break; }
      if (!first) return null;
      return Object.keys(first).slice(0, 15).map(function (k) { return k + ':' + kindOf(first[k]); });
    }
    function shape(json) {
      var out = { keys: [], n: {} };
      if (Array.isArray(json)) { out.n['[]'] = json.length; var f0 = itemShape(json); if (f0) out.item = { list: '[]', f: f0 }; return out; }
      if (!json || typeof json !== 'object') return out;
      var ks = Object.keys(json); out.keys = ks.slice(0, 15);
      for (var i = 0; i < ks.length && i < 30; i++) {
        var v = json[ks[i]];
        if (Array.isArray(v)) { out.n[ks[i]] = v.length; if (!out.item) { var f = itemShape(v); if (f) out.item = { list: ks[i], f: f }; } }
        else if (PAGING.indexOf(ks[i]) >= 0 && (typeof v === 'number' || typeof v === 'boolean')) out.n[ks[i]] = v;
      }
      return out;
    }
    if (origFetch) {
      G.fetch = function (input, init) {
        var url = typeof input === 'string' ? input : (input && input.url) || String(input);
        var u; try { u = new URL(url, (G.location && G.location.href) || undefined); } catch (e) { u = null; }
        if (!u || u.href.indexOf(CFG.u) === 0 || u.protocol === 'chrome-extension:' || u.protocol === 'data:' || u.protocol === 'blob:') return origFetch.apply(G, arguments);
        var at = Date.now(), method = (init && init.method) || (input && input.method) || 'GET';
        var path = u.pathname.replace(/\/[0-9a-f]{12,}|\/\d{6,}/gi, '/:id').slice(0, 120);
        var id = ++seq; pending[id] = { type: u.host + path, at: at, req: true };
        // Whether the request carried a login token: yes or no, never the value. ChatLog
        // (12 Oct) read an empty list 97 times because its request had no Authorization.
        var auth = 0;
        try {
          var hd = (init && init.headers) || (input && typeof input === 'object' && input.headers);
          if (hd && typeof hd.get === 'function') auth = hd.get('authorization') ? 1 : 0;
          else if (Array.isArray(hd)) { for (var hi = 0; hi < hd.length; hi++) if (hd[hi] && /^authorization$/i.test(hd[hi][0]) && hd[hi][1]) auth = 1; }
          else if (hd) { for (var hk in hd) if (/^authorization$/i.test(hk) && hd[hk]) auth = 1; }
        } catch (e) {}
        return origFetch.apply(G, arguments).then(function (res) {
          delete pending[id];
          var ev = { k: 'req', host: u.host, path: path, method: String(method).toUpperCase(), status: res.status, ms: Date.now() - at, auth: auth };
          var ct = (res.headers && res.headers.get('content-type')) || '';
          if (/json/i.test(ct)) {
            try {
              res.clone().text().then(function (t) {
                if (t.length < 2000000) { try { var s = shape(JSON.parse(t)); ev.keys = s.keys; ev.n = s.n; if (s.item) ev.item = s.item; } catch (e) {} }
                push(ev);
              }, function () { push(ev); });
            } catch (e) { push(ev); }
          } else push(ev);
          return res;
        }, function (err) {
          delete pending[id];
          push({ k: 'req', host: u.host, path: path, method: String(method).toUpperCase(), status: 0, ms: Date.now() - at, err: String(err && err.message || err).slice(0, 120) });
          throw err;
        });
      };
    }
    // ── stalls: something pending, and nothing at all for 30 s ──
    setInterval(function () {
      var waiting = []; for (var p in pending) waiting.push(pending[p]);
      if (!waiting.length || Date.now() - lastActivity < CFG.stallMs) return;
      var oldest = waiting.sort(function (a, b) { return a.at - b.at; })[0];
      push({ k: 'stall', what: oldest.type, waited: Date.now() - oldest.at, req: !!oldest.req });
    }, 5000);
    // ── [PT-DIAG] stations from a measurement-only turn: station + numbers only ──
    if (G.console) {
      ['log', 'info', 'debug', 'warn'].forEach(function (name) {
        var orig = G.console[name];
        if (typeof orig !== 'function') return;
        G.console[name] = function () {
          try {
            var a0 = arguments[0];
            if (typeof a0 === 'string' && a0.indexOf('[PT-DIAG]') === 0) {
              // The station may be in the first argument or the next one: console.log('[PT-DIAG]', 'S5 …').
              // Doubled backslashes: this is a template string, and single ones were eaten, so
              // the shipped pattern was /bS(d{1,3})b/ and no [PT-DIAG] line was ever recorded
              // (0 of 34,394 runs to 23 Oct, across 157 measurement turns; R11).
              var st = (a0.match(/\bS(\d{1,3})\b/) || [])[1] || (typeof arguments[1] === 'string' ? (arguments[1].match(/^\s*S(\d{1,3})\b/) || [])[1] : null);
              var n = {}, cnt = 0;
              for (var i = 0; i < arguments.length && cnt < 12; i++) {
                var a = arguments[i];
                if (typeof a === 'string') {
                  var re = /([A-Za-z_][\w.]{0,30})\s*[=:]\s*(-?\d+(?:\.\d+)?)\b/g, m;
                  while ((m = re.exec(a)) && cnt < 12) { n[m[1]] = Number(m[2]); cnt++; }
                } else if (a && typeof a === 'object' && !Array.isArray(a)) {
                  for (var k in a) { if (cnt >= 12) break; if (typeof a[k] === 'number' && isFinite(a[k])) { n[k] = a[k]; cnt++; } else if (typeof a[k] === 'boolean') { n[k] = a[k] ? 1 : 0; cnt++; } }
                }
              }
              if (st) push({ k: 'diag', s: 'S' + st, n: n });
            }
          } catch (e) {}
          return orig.apply(this, arguments);
        };
      });
    }
    // ── What the extension's own page shows for the numbers the user asked for (Site Check
    // Spec V1): elements marked data-pt-value="<key>", the number only, -1 for a dash or
    // nothing. Read a few times after opening, sent when it changes. Never other text.
    if (G.document && G.location && G.location.protocol === 'chrome-extension:') {
      var lastShown = '';
      var readShown = function () {
        try {
          var els = G.document.querySelectorAll('[data-pt-value]'), v = {}, cnt = 0;
          for (var i = 0; i < els.length && cnt < 12; i++) {
            var key = String(els[i].getAttribute('data-pt-value') || '').slice(0, 30);
            if (!/^[a-z][a-z0-9_]{1,30}$/.test(key)) continue;
            var t = String(els[i].textContent || '').trim(), core = t.replace(/[^0-9.,kKmM]/g, '');
            var n = -1;
            if (/[0-9]/.test(core)) {
              var mult = /[kK]/.test(core) ? 1e3 : /[mM]/.test(core) ? 1e6 : 1;
              n = mult > 1 ? Math.round(parseFloat(core.replace(/[kKmM]/g, '').replace(',', '.')) * mult) : Number(core.replace(/[.,]/g, ''));
              if (!isFinite(n)) n = -1;
            }
            v[key] = n; cnt++;
          }
          var s = JSON.stringify(v);
          if (cnt && s !== lastShown) {
            lastShown = s; push({ k: 'shown', v: v });
            if (CFG.pv && CFG.pv.length) { try { chrome.runtime.sendMessage({ __ptNums: { shown: v } }, function () { void chrome.runtime.lastError; }); } catch (e) {} }
          }
        } catch (e) {}
      };
      [3000, 8000, 15000, 30000].forEach(function (ms) { setTimeout(readShown, ms); });
      // A long list finishes after minutes: keep reading for 10 minutes, sent only on change.
      var shownTimer = setInterval(readShown, 30000);
      setTimeout(function () { clearInterval(shownTimer); }, 600000);
      // Checked against the page (V1): what the panel shows after a move to another page
      // must reach the background within seconds, or a correct copy reads as wrong for up
      // to 30 s (28 Oct, real Chrome). Still sent only when it changes.
      if (CFG.pv && CFG.pv.length) { var quickShown = setInterval(readShown, 2000); setTimeout(function () { clearInterval(quickShown); }, 1800000); }
    }
    // ── V1 on the page itself (Udaya, 28 Oct 2026). InstaStats showed the user's own
    // follower count on someone else's profile, and the check above, against the numbers
    // the site check saw on the user's own page, called that a match. So the page the
    // extension is used on is read too: each number by its word ("followers"), in the
    // element the site check found it in, else the smallest element with that word and a
    // number. The page side hands its numbers to the background over Chrome's own
    // messaging; the background compares them with what the extension shows and records
    // only the result: "matches", or both numbers when they differ, and whether it was the
    // user's own page. Page numbers are never pushed into anything sent.
    var PV = CFG.pv || [];
    // "1,626", "12.3K", "1.2 M": a k or m counts only right after the number ("mutual" does not).
    var numOf = function (t, word) {
      var m = String(t || '').toLowerCase().split(word).join(' ').match(/([0-9][0-9.,   ]*)\s?([km])?(?![a-z])/);
      if (!m) return null;
      var digits = m[1].replace(/[\s  ]+$/, ''), mult = m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1;
      var n = mult > 1 ? Math.round(parseFloat(digits.replace(/[   ]/g, '').replace(',', '.')) * mult) : Number(digits.replace(/[.,   ]/g, ''));
      return isFinite(n) ? { n: n, ap: mult > 1 } : null;
    };
    if (isContent && PV.length && G.document && (!CFG.ph || location.host === CFG.ph)) {
      var squash = function (t) { return String(t || '').replace(/\s+/g, ' ').trim(); };
      var findNum = function (p) {
        try {
          if (p.sel) { var e1 = document.querySelector(p.sel), t1 = e1 && squash(e1.textContent); if (t1 && t1.length <= 50 && t1.toLowerCase().indexOf(p.word) !== -1) { var r1 = numOf(t1, p.word); if (r1) return r1; } }
          var els = document.querySelectorAll('a[href], button, [role="button"], [role="link"], li, span, div, dd, td, strong, b, p');
          for (var i = 0; i < els.length && i < 6000; i++) {
            var el = els[i]; if (el.children.length > 6) continue;
            var t = squash(el.textContent);
            if (!t || t.length > 50 || t.toLowerCase().indexOf(p.word) === -1 || !/[0-9]/.test(t)) continue;
            var inner = false; for (var c = 0; c < el.children.length; c++) if (squash(el.children[c].textContent) === t) inner = true;
            if (inner) continue;
            var r = numOf(t, p.word); if (r) return r;
          }
        } catch (e) {}
        return null;
      };
      var ownPage = function () {
        try {
          var bs = document.querySelectorAll('a,button,[role="button"]');
          for (var i = 0; i < bs.length && i < 3000; i++) { var w = squash(bs[i].getAttribute('aria-label') || bs[i].textContent).toLowerCase(); if (/^(?:edit profile|editar perfil|modifier le profil|profil bearbeiten|edit channel|customi[sz]e channel|edit your profile)$/.test(w)) return true; }
        } catch (e) {}
        return false;
      };
      var lastPage = '', lastHref = '';
      var readPage = function () {
        var v = {}, ap = {}, cnt = 0;
        for (var i = 0; i < PV.length; i++) { var r = findNum(PV[i]); if (r) { v[PV[i].key] = r.n; if (r.ap) ap[PV[i].key] = 1; cnt++; } }
        if (!cnt) return;
        var msg = { page: v, ap: ap, own: ownPage() ? 1 : 0 }, s = JSON.stringify(msg) + location.pathname;
        if (s === lastPage) return;
        lastPage = s;
        try { chrome.runtime.sendMessage({ __ptNums: msg }, function () { void chrome.runtime.lastError; }); } catch (e) {}
      };
      [3000, 8000, 15000].forEach(function (ms) { setTimeout(readPage, ms); });
      // A site that changes page without loading one (Instagram): read again after a move.
      var pageTimer = setInterval(function () { if (location.href !== lastHref) { lastHref = location.href; setTimeout(readPage, 3000); setTimeout(readPage, 8000); } }, 2000);
      setTimeout(function () { clearInterval(pageTimer); }, 1800000);
    }
    if (!isContent && CFG.c === 'background' && PV.length && chrome.runtime.onMessage) {
      var pages = {}, shownNums = null, lastMatch = '', confirmTimer = null;
      // A difference counts only when it is still there 6 s later: right after a move to
      // another profile the page is read before the panel catches up (28 Oct, real Chrome:
      // a correct copy showed 660 against 85 for a second, then 85).
      var compareNums = function (confirm) {
        if (!shownNums || !chrome.tabs || !chrome.tabs.query) return;
        chrome.tabs.query({ active: true, lastFocusedWindow: true }, function (tabs) {
          void chrome.runtime.lastError;
          var pg = tabs && tabs[0] && pages[tabs[0].id];
          if (!pg || Math.abs(pg.at - shownNums.at) > 60000) return;
          var items = [];
          for (var i = 0; i < PV.length; i++) {
            var k = PV[i].key, a = shownNums.v[k], b = pg.v[k];
            // A dash while it loads is the check above's to judge, not this one's.
            if (typeof a !== 'number' || typeof b !== 'number' || a < 0 || b < 0) continue;
            var ok = pg.ap[k] ? Math.abs(a - b) <= Math.max(1, b * 0.05) : Math.abs(a - b) <= Math.max(2, b * 0.005);
            items.push(ok ? { key: k, ok: 1, own: pg.own } : { key: k, ok: 0, own: pg.own, shown: a, page: b });
          }
          if (!items.length) return;
          var differs = items.some(function (x) { return !x.ok; });
          if (differs && confirm !== true) { if (!confirmTimer) confirmTimer = setTimeout(function () { confirmTimer = null; compareNums(true); }, 6000); return; }
          var s = JSON.stringify(items);
          if (s !== lastMatch) { lastMatch = s; push({ k: 'match', items: items }); }
        });
      };
      chrome.runtime.onMessage.addListener(function (m, sender) {
        if (!m || !m.__ptNums) return;
        var x = m.__ptNums;
        if (x.page && sender && sender.tab) pages[sender.tab.id] = { v: x.page, ap: x.ap || {}, own: x.own ? 1 : 0, at: Date.now() };
        if (x.shown) shownNums = { v: x.shown, at: Date.now() };
        compareNums();
      });
      if (chrome.tabs && chrome.tabs.onActivated) chrome.tabs.onActivated.addListener(function () { setTimeout(function () { compareNums(); }, 1500); });
    }
    var bye = function () { if (queued.length) flush(); };
    try { G.addEventListener('pagehide', bye); G.addEventListener('visibilitychange', function () { if (G.document && G.document.visibilityState === 'hidden') bye(); }); } catch (e) {}
  } catch (e) {}
})();

(() => {
  // gemini-bridge.ts
  var INPUT_SELECTORS = [
    'rich-textarea div[contenteditable="true"]',
    'div[contenteditable="true"][role="textbox"]',
    'div.ql-editor[contenteditable="true"]',
    "textarea",
    'div[contenteditable="true"]'
  ];
  var SEND_SELECTORS = [
    'button[aria-label*="Send" i]',
    'button[aria-label*="G\u1EEDi" i]',
    'button[aria-label*="Submit" i]',
    "button.send-button",
    'button:has(mat-icon[data-mat-icon-name="send"])'
  ];
  var RESPONSE_SELECTOR = "model-response, .model-response-text, response-container";
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  async function waitForElement(selectors, limitMs) {
    const started = Date.now();
    while (Date.now() - started < limitMs) {
      for (const selector of selectors) {
        const found = document.querySelector(selector);
        if (found instanceof HTMLElement)
          return found;
      }
      await sleep(400);
    }
    return null;
  }
  function findSendButton() {
    for (const selector of SEND_SELECTORS) {
      let nodes;
      try {
        nodes = document.querySelectorAll(selector);
      } catch {
        continue;
      }
      for (const node of Array.from(nodes)) {
        const button = node instanceof HTMLButtonElement ? node : node.closest("button");
        if (button instanceof HTMLButtonElement && !button.disabled)
          return button;
      }
    }
    return null;
  }
  function fillEditor(editor, prompt) {
    editor.focus();
    if (editor instanceof HTMLTextAreaElement) {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      if (setter)
        setter.call(editor, prompt);
      else
        editor.value = prompt;
      editor.dispatchEvent(new Event("input", { bubbles: true }));
      editor.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }
    const selection = window.getSelection();
    if (selection) {
      const range = document.createRange();
      range.selectNodeContents(editor);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    const inserted = document.execCommand("insertText", false, prompt);
    const current = editor.textContent ?? "";
    if (!inserted || current.indexOf(prompt.slice(0, 20)) === -1) {
      editor.textContent = prompt;
      editor.dispatchEvent(new InputEvent("input", { bubbles: true, data: prompt, inputType: "insertText" }));
    }
  }
  function cleanText(raw) {
    let text = raw.replace(/\r/g, "");
    text = text.replace(/```[a-zA-Z]*\n?/g, "");
    text = text.replace(/\*\*|__|`/g, "");
    text = text.replace(/^[ \t]*#{1,6}[ \t]*/gm, "");
    text = text.replace(/[ \t]+\n/g, "\n");
    text = text.replace(/\n{3,}/g, "\n\n");
    text = text.trim();
    if (text.length > 1) {
      const first = text.charAt(0);
      const last = text.charAt(text.length - 1);
      if (first === '"' && last === '"' || first === "\u201C" && last === "\u201D") {
        text = text.slice(1, -1).trim();
      }
    }
    return text;
  }
  function responseText(node) {
    const markdown = node.querySelectorAll(".markdown");
    if (markdown.length > 0)
      return cleanText(markdown[markdown.length - 1].textContent ?? "");
    const content = node.querySelector("message-content");
    if (content)
      return cleanText(content.textContent ?? "");
    return cleanText(node.textContent ?? "");
  }
  function responseNodes() {
    return document.querySelectorAll(RESPONSE_SELECTOR);
  }
  function stillGenerating() {
    return Boolean(
      document.querySelector(
        'button[aria-label*="Stop" i], button[aria-label*="D\u1EEBng" i], .stop-icon, mat-icon[data-mat-icon-name="stop"]'
      )
    );
  }
  async function waitForAnswer(beforeCount, limitMs) {
    const started = Date.now();
    while (Date.now() - started < limitMs) {
      if (responseNodes().length > beforeCount)
        break;
      await sleep(400);
    }
    if (responseNodes().length <= beforeCount)
      return null;
    let lastText = "";
    let stableSince = 0;
    while (Date.now() - started < limitMs) {
      const nodes = responseNodes();
      const node = nodes[nodes.length - 1];
      const text = node ? responseText(node) : "";
      const generating = stillGenerating();
      if (text) {
        if (text === lastText && !generating) {
          if (stableSince === 0)
            stableSince = Date.now();
          if (Date.now() - stableSince >= 1500)
            return text;
        } else {
          lastText = text;
          stableSince = 0;
        }
      }
      await sleep(500);
    }
    return lastText || null;
  }
  function parseStructuredResult(raw) {
    const text = String(raw ?? "").trim(), start = text.indexOf("{"), end = text.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try {
      const value = JSON.parse(text.slice(start, end + 1));
      if (!value || (value.mode !== "insert" && value.mode !== "replace") || typeof value.text !== "string") return null;
      return { mode: value.mode, text: value.text };
    } catch { return null; }
  }
  async function waitForFileInput(limitMs = 12000) {
    const started = Date.now();
    while (Date.now() - started < limitMs) {
      const input = Array.from(document.querySelectorAll('input[type="file"]')).find((node) => node instanceof HTMLInputElement);
      if (input) return input;
      await sleep(250);
    }
    return null;
  }
  function findAddFilesButton() {
    const selectors = [
      'button[aria-label*="Add files" i]',
      'button[aria-label*="Upload files" i]',
      'button[aria-label*="Tải tệp lên" i]',
      'button[aria-label*="Đính kèm" i]',
      '[data-tooltip*="Add files" i]',
      '[data-tooltip*="Upload files" i]'
    ];
    for (const selector of selectors) {
      const node = document.querySelector(selector);
      if (node instanceof HTMLElement) return node.closest("button") || node;
    }
    return null;
  }
  async function waitForUploadedFile(fileName, limitMs = 60000) {
    const started = Date.now();
    let seen = false;
    let stableSince = 0;
    while (Date.now() - started < limitMs) {
      const bodyText = document.body?.innerText || "";
      const hasName = bodyText.includes(fileName) || Array.from(document.querySelectorAll("[aria-label], [title]")).some((node) =>
        String(node.getAttribute("aria-label") || node.getAttribute("title") || "").includes(fileName)
      );
      if (hasName) {
        seen = true;
        if (stableSince === 0) stableSince = Date.now();
        const uploading = document.querySelector('[aria-label*="uploading" i], [aria-label*="đang tải" i], [class*="upload-progress" i], [role="progressbar"]');
        if (!uploading && Date.now() - stableSince >= 1200) return true;
      } else if (seen) stableSince = 0;
      await sleep(400);
    }
    return false;
  }
  async function pasteAudioFile(file) {
    const editor = await waitForElement(INPUT_SELECTORS, 8000);
    if (!editor) return { ok: false, message: "Không tìm thấy ô chat Gemini để dán file âm thanh." };
    try {
      const transfer = new DataTransfer();
      transfer.items.add(file);
      editor.focus();
      const pasted = editor.dispatchEvent(new ClipboardEvent("paste", {
        clipboardData: transfer,
        bubbles: true,
        cancelable: true
      }));
      if (!pasted) {
        return { ok: false, message: "Gemini đã chặn thao tác paste file âm thanh." };
      }
      if (await waitForUploadedFile(file.name, 60000)) return { ok: true };
      return { ok: false, message: "Gemini không nhận file âm thanh được dán. Có thể giao diện hiện tại không hỗ trợ paste audio." };
    } catch (issue) {
      console.warn("Rambler Voice: could not paste audio file", issue);
      return { ok: false, message: "Không thể giả lập paste file âm thanh vào Gemini." };
    }
  }
  async function attachAudioFile(audioBase64, mimeType, fileName) {
    if (!audioBase64 || audioBase64.length > 24 * 1024 * 1024) return { ok: false, message: "File âm thanh trống hoặc quá lớn." };
    try {
      const binary = atob(audioBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      const file = new File([bytes], fileName || "rambler-recording.webm", { type: mimeType || "audio/webm" });
      let input = await waitForFileInput(1500);
      if (!input) {
        const addButton = findAddFilesButton();
        if (addButton) addButton.click();
        input = await waitForFileInput(5000);
      }
      if (input) {
        const transfer = new DataTransfer();
        transfer.items.add(file);
        input.files = transfer.files;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
        if (await waitForUploadedFile(file.name, 60000)) return { ok: true };
        console.warn("Rambler Voice: file input did not confirm upload; trying paste fallback");
      }
      return await pasteAudioFile(file);
    } catch (issue) {
      console.warn("Rambler Voice: could not attach audio file", issue);
      return { ok: false, message: "Không thể đính kèm hoặc paste file âm thanh vào Gemini." };
    }
  }
  async function runAsk(prompt) {
    if (!prompt.trim()) {
      return { ok: false, message: "Ch\u01B0a c\xF3 n\u1ED9i dung n\xE0o \u0111\u1EC3 Gemini x\u1EED l\xFD." };
    }
    const beforeCount = responseNodes().length;
    const editor = await waitForElement(INPUT_SELECTORS, 45e3)
    if (!editor) {
      return { ok: false, message: "Ch\u01B0a th\u1EA5y \xF4 so\u1EA1n tin c\u1EE7a Gemini. H\xE3y m\u1EDF c\u1EEDa s\u1ED5 Gemini b\u1EB1ng bi\u1EC3u t\u01B0\u1EE3ng extension r\u1ED3i th\u1EED l\u1EA1i." };
    }
    fillEditor(editor, prompt);
    await sleep(350);
    const sendButton = findSendButton();
    if (sendButton) {
      sendButton.click();
    } else {
      editor.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true, cancelable: true })
      );
    }
    const answer = await waitForAnswer(beforeCount, 18e4);
    if (!answer) {
      return { ok: false, message: "Gemini ch\u01B0a tr\u1EA3 l\u1EDDi xong. H\xE3y m\u1EDF c\u1EEDa s\u1ED5 Gemini b\u1EB1ng bi\u1EC3u t\u01B0\u1EE3ng extension \u0111\u1EC3 xem r\u1ED3i th\u1EED l\u1EA1i." };
    }
    const result = parseStructuredResult(answer);
    if (!result) return { ok: false, message: "Gemini trả về định dạng không hợp lệ. Transcript gốc vẫn được giữ để Rambler chèn dự phòng." };
    return { ok: true, result };
  }
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const kind = message?.type;
    if (kind === "GEMINI_PING") {
      sendResponse({ ready: true });
      return false;
    }
    if (kind === "GEMINI_ASK_AUDIO") {
      const audioBase64 = String(message.audioBase64 ?? "");
      const mimeType = String(message.mimeType || "audio/webm");
      const fileName = String(message.fileName || "rambler-recording.webm");
      const prompt = String(message.prompt ?? "");
      attachAudioFile(audioBase64, mimeType, fileName).then((attached) => attached.ok ? runAsk(prompt) : attached)
        .then(sendResponse).catch(() => sendResponse({ ok: false, message: "Gemini gặp lỗi khi nhận file âm thanh." }));
      return true;
    }
    if (kind === "GEMINI_ASK") {
      const prompt = message.prompt ?? "";
      runAsk(String(prompt)).then((reply) => sendResponse(reply)).catch(
        () => sendResponse({
          ok: false,
          message: "C\u1EEDa s\u1ED5 Gemini g\u1EB7p tr\u1EE5c tr\u1EB7c khi x\u1EED l\xFD. H\xE3y m\u1EDF l\u1EA1i c\u1EEDa s\u1ED5 Gemini r\u1ED3i th\u1EED l\u1EA1i."
        })
      );
      return true;
    }
    return false;
  });
})();
