(function () {
  var $ = function (id) { return document.getElementById(id); };
  var current = null; var timer = null;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function msg(t, kind) { var m = $('msg'); m.textContent = t || ''; m.className = 'msg ' + (kind || 'err') + (t ? '' : ' hidden'); }
  function api(url, data) {
    var opt = { credentials: 'same-origin' };
    if (data) { opt.method = 'POST'; opt.headers = { 'content-type': 'application/json' }; opt.body = JSON.stringify(data); }
    return fetch(url, opt).then(function (r) {
      if (r.status === 403) { location.href = '/'; throw new Error('not admin'); }
      return r.json().then(function (j) { if (!r.ok || j.error) throw new Error(j.error || ('HTTP ' + r.status)); return j; });
    });
  }

  function project(c) {
    current = c.code;
    $('projector').classList.remove('hidden');
    $('pcode').textContent = c.code; $('pbatch').textContent = c.batchNo; $('pend').textContent = c.endDate;
    $('pmax').textContent = '/ ' + c.maxUses; $('pcount').textContent = c.used || 0; $('pnames').textContent = '';
    clearInterval(timer); timer = setInterval(refreshCount, 4000); refreshCount();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function refreshCount() {
    if (!current) return;
    api('/api/admin/joined?code=' + encodeURIComponent(current)).then(function (j) {
      $('pcount').textContent = j.joined; $('pnames').textContent = j.names.length ? 'Latest: ' + j.names.join(', ') : '';
    }).catch(function () {});
  }
  $('hide').onclick = function () { current = null; clearInterval(timer); $('projector').classList.add('hidden'); };

  function loadCodes() {
    return api('/api/admin/codes').then(function (j) {
      var rows = j.codes.map(function (c) {
        var open = c.state === 'open';
        return '<tr><td class="mono">' + esc(c.code) + '</td><td>' + esc(c.batchNo) + '</td><td>' + esc(c.accessDate) + '</td><td>' + esc(c.endDate) +
          '</td><td>' + esc(c.used) + ' / ' + esc(c.maxUses) + '</td><td><span class="pill ' + (open ? 'open' : 'shut') + '">' + esc(c.state) + '</span></td><td>' +
          '<button class="small" data-a="show" data-c="' + esc(c.code) + '">Show</button>' +
          (open ? '<button class="small danger" data-a="close" data-c="' + esc(c.code) + '">Close</button>' : '') +
          '<button class="small ghost" data-a="regenerate" data-c="' + esc(c.code) + '">Regenerate</button></td></tr>';
      });
      $('codes').innerHTML = rows.join('') || '<tr><td colspan="7" class="muted">No codes yet. Create one above.</td></tr>';
      window.__codes = j.codes;
    }).catch(function (e) { msg('Could not load codes: ' + e.message); });
  }
  $('codes').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var code = b.getAttribute('data-c'); var a = b.getAttribute('data-a');
    if (a === 'show') { var c = (window.__codes || []).filter(function (x) { return x.code === code; })[0]; if (c) project(c); return; }
    if (a === 'close' && !confirm('Close ' + code + '? Students of this batch will be blocked.')) return;
    if (a === 'regenerate' && !confirm('Make a new code for this batch? The old code stops working; students who already joined keep access.')) return;
    b.disabled = true;
    api('/api/admin/codes', { action: a, code: code }).then(function (j) {
      msg(a === 'close' ? code + ' closed.' : 'New code ' + j.code.code + ' created.', 'ok');
      if (a === 'regenerate') project(j.code); else if (current === code) $('hide').onclick();
      loadCodes();
    }).catch(function (e2) { b.disabled = false; msg(e2.message); });
  });

  $('create').addEventListener('submit', function (e) {
    e.preventDefault(); $('createbtn').disabled = true; msg('');
    api('/api/admin/codes', { action: 'create', batchNo: $('batch').value, endDate: $('end').value, maxUses: $('max').value })
      .then(function (j) { $('createbtn').disabled = false; project(j.code); loadCodes(); })
      .catch(function (e2) { $('createbtn').disabled = false; msg(e2.message); });
  });

  function ask(opts) {
    return new Promise(function (resolve) {
      $('ask-title').textContent = opts.title;
      $('ask-body').textContent = opts.body;
      var typed = $('ask-type');
      var hint = $('ask-hint');
      if (opts.typeWord) {
        typed.classList.remove('hidden'); typed.value = '';
        typed.setAttribute('aria-label', 'Type ' + opts.typeWord + ' to confirm');
        hint.textContent = 'Type ' + opts.typeWord + ' to confirm. Nothing is deleted until you do.';
        hint.classList.remove('hidden');
      } else {
        typed.classList.add('hidden'); hint.classList.add('hidden');
      }
      $('ask-yes').textContent = opts.yes || 'Delete';
      $('ask').classList.remove('hidden');
      function finish(ok) {
        $('ask').classList.add('hidden');
        $('ask-yes').onclick = null; $('ask-no').onclick = null;
        document.removeEventListener('keydown', onKey);
        resolve(ok);
      }
      function onKey(e) { if (e.key === 'Escape') finish(false); }
      document.addEventListener('keydown', onKey);
      $('ask-no').onclick = function () { finish(false); };
      $('ask-yes').onclick = function () {
        if (opts.typeWord && typed.value.trim() !== opts.typeWord) {
          hint.textContent = 'Type ' + opts.typeWord + ' exactly, then press Delete. Nothing has been removed.';
          typed.focus();
          return;
        }
        finish(true);
      };
      (opts.typeWord ? typed : $('ask-no')).focus();
    });
  }
  function refreshLists() { return Promise.all([loadCodes(), loadStudents(), loadLogins()]); }
  function attr(name, value) { return ' ' + name + '="' + esc(value) + '"'; }

  function loadStudents() {
    return api('/api/admin/students').then(function (j) {
      $('students').innerHTML = (j.students || []).map(function (s) {
        return '<tr><td>' + esc(s.gmail) + '</td><td>' + esc(s.name) + '</td><td>' + esc(s.batch) + '</td><td class="mono">' + esc(s.code) + '</td><td>' + esc(s.status) + '</td><td>' + esc(s.joinedAt) + '</td><td>' +
          '<button type="button" class="danger" data-testid="student-delete"' + attr('data-email', s.gmail) + attr('data-name', s.name) + '>Delete</button></td></tr>';
      }).join('') || '<tr><td colspan="7" class="muted">No students yet.</td></tr>';
    }).catch(function (e) { $('students').innerHTML = '<tr><td colspan="7">' + esc(e.message) + '</td></tr>'; });
  }
  $('students').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var email = b.getAttribute('data-email'); var name = b.getAttribute('data-name') || email;
    ask({
      title: 'Remove this student?',
      body: name + '\n' + email + '\n\nThis Gmail is taken off the student list and must join again with a batch code. Every other student stays.',
      yes: 'Delete student'
    }).then(function (ok) {
      if (!ok) return;
      b.disabled = true;
      api('/api/admin/students', { email: email }).then(function () {
        msg(email + ' removed. They can join again with a code.', 'ok');
        refreshLists();
      }).catch(function (e2) { b.disabled = false; msg(e2.message); refreshLists(); });
    });
  });

  function loadLogins() {
    return api('/api/admin/logins').then(function (j) {
      $('logins').innerHTML = j.logins.map(function (l) {
        return '<tr><td>' + esc(l.time) + '</td><td>' + esc(l.gmail) + '</td><td>' + esc(l.name) + '</td><td>' + esc(l.batch) + '</td><td><span class="pill ' + esc(l.result) + '">' + esc(l.result) + '</span></td><td>' + esc(l.reason) + '</td><td>' +
          '<button type="button" class="danger" data-testid="login-delete"' + attr('data-time', l.time) + attr('data-email', l.gmail) + attr('data-name', l.name) + attr('data-batch', l.batch) + attr('data-result', l.result) + attr('data-reason', l.reason) + '>Delete</button></td></tr>';
      }).join('') || '<tr><td colspan="7" class="muted">No sign-ins yet.</td></tr>';
    }).catch(function (e) { $('logins').innerHTML = '<tr><td colspan="7">' + esc(e.message) + '</td></tr>'; });
  }
  $('logins').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var row = { time: b.getAttribute('data-time'), email: b.getAttribute('data-email'), name: b.getAttribute('data-name'), batch: b.getAttribute('data-batch'), result: b.getAttribute('data-result'), reason: b.getAttribute('data-reason') };
    ask({
      title: 'Delete this sign-in?',
      body: row.time + '\n' + row.email + '\n' + row.name + '\n' + row.result + (row.reason ? ' — ' + row.reason : '') + '\n\nOnly this sign-in line is removed. Students and batch codes stay.',
      yes: 'Delete sign-in'
    }).then(function (ok) {
      if (!ok) return;
      b.disabled = true;
      api('/api/admin/logins', { action: 'delete', time: row.time, email: row.email, name: row.name, batch: row.batch, result: row.result, reason: row.reason }).then(function () {
        msg('Sign-in removed.', 'ok');
        loadLogins();
      }).catch(function (e2) { b.disabled = false; msg(e2.message); loadLogins(); });
    });
  });

  $('clear-test').onclick = function () {
    var btn = $('clear-test'); btn.disabled = true;
    api('/api/admin/cleanup', { action: 'previewTest' }).then(function (j) {
      btn.disabled = false;
      var n = (j.logs || 0) + (j.students || 0) + (j.codes || 0);
      if (!n) { msg('No TEST rows to remove.', 'ok'); return; }
      var lines = ['Sign-ins: ' + j.logs, 'Students: ' + j.students, 'Batch codes: ' + j.codes, ''];
      (j.studentSamples || []).forEach(function (s) { lines.push('Student: ' + s); });
      (j.logSamples || []).forEach(function (s) { lines.push('Sign-in: ' + s); });
      (j.codeSamples || []).forEach(function (s) { lines.push('Code: ' + s); });
      lines.push('', 'Rows whose email, name, batch or code contains TEST are removed. Real class rows stay. This cannot be undone.');
      ask({ title: 'Clear TEST rows?', body: lines.join('\n'), yes: 'Clear TEST rows' }).then(function (ok) {
        if (!ok) return;
        btn.disabled = true;
        api('/api/admin/cleanup', { action: 'clearTest' }).then(function (cleared) {
          btn.disabled = false;
          msg('Removed ' + cleared.students + ' students, ' + cleared.logs + ' sign-ins and ' + cleared.codes + ' codes.', 'ok');
          refreshLists();
        }).catch(function (e2) { btn.disabled = false; msg(e2.message); });
      });
    }).catch(function (e) { btn.disabled = false; msg(e.message); });
  };
  $('clear-logs').onclick = function () {
    ask({
      title: 'Delete every sign-in log?',
      body: 'This permanently deletes the whole Login Log.\n\nStudents and batch codes are not touched.\n\nThis cannot be undone.',
      yes: 'Delete all sign-in logs',
      typeWord: 'DELETE'
    }).then(function (ok) {
      if (!ok) return;
      var btn = $('clear-logs'); btn.disabled = true;
      api('/api/admin/logins', { action: 'clearAll' }).then(function (j) {
        btn.disabled = false;
        msg('Removed ' + (j.deleted || 0) + ' sign-in logs. Students and codes are unchanged.', 'ok');
        loadLogins();
      }).catch(function (e2) { btn.disabled = false; msg(e2.message); });
    });
  };

  $('out').onclick = function () { fetch('/api/logout', { method: 'POST' }).then(function () { location.href = '/'; }); };

  fetch('/api/me', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (me) {
    if (!me.signedIn || me.role !== 'admin') { location.href = '/'; return; }
    $('who').textContent = 'Signed in as ' + me.email;
    if (me.sheetUrl) $('sheetlink').href = me.sheetUrl; else $('sheetlink').classList.add('hidden');
    var d = new Date(Date.now() + 6 * 86400000); $('end').value = d.toISOString().slice(0, 10);
    loadCodes(); loadStudents(); loadLogins(); setInterval(loadLogins, 15000);
  });
})();
