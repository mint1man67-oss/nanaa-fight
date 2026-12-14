/* جسر الشبكة المحلية جوه تطبيق الأندرويد.
   بيعرّف window.__NANAA_NET__ بالشكل اللي اللعبة بتدور عليه، و بيعلم اللعبة إنها جوه التطبيق.
   في المتصفح الملف ده مبيعملش حاجة. */
(function () {
  var Cap = window.Capacitor;
  var P = Cap && Cap.Plugins && Cap.Plugins.NanaaNet;
  if (!P) return;

  window.__NANAA_APP__ = { native: true };

  var msgCb = null, cliCb = null;
  var lastInfo = null;

  try { P.addListener('message', function (e) { if (msgCb) msgCb({ data: e && e.data }); }); } catch (err) { }
  try { P.addListener('client', function (e) { if (cliCb) cliCb({ event: e && e.event, message: e && e.message }); }); } catch (err) { }

  function refresh() {
    try {
      P.info().then(function (r) {
        if (r && r.ready) lastInfo = { ip: r.ip || '', port: r.port || 0 };
        else if (r && r.port) lastInfo = { ip: r.ip || '', port: r.port || 0 };
        window.__netClients = (r && r.clients) || 0;
      }).catch(function () { });
    } catch (err) { }
  }
  setInterval(refresh, 900);
  refresh();

  window.__NANAA_NET__ = {
    send: function (s) { try { P.send({ data: String(s) }); } catch (err) { } },
    setRole: function (role) {
      try { P.setRole({ role: String(role) }).then(function (r) { if (r && r.port) lastInfo = { ip: r.ip || '', port: r.port }; }).catch(function () { }); } catch (err) { }
      return null;   // اللعبة بتقرأ info() بعدها
    },
    info: function () { return lastInfo; },
    clients: function () { return window.__netClients || 0; },
    connect: function (target) {
      return P.connect({ target: String(target) }).then(function (r) {
        lastInfo = { ip: (r && r.ip) || '', port: (r && r.port) || 0 };
        return r;
      });
    },
    onMessage: function (cb) { msgCb = cb; },
    onClient: function (cb) { cliCb = cb; }
  };
})();
