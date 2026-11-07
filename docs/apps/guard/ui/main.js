// A hook on the agent's calls (hooks.agent): a Bash command that deletes recursively or force-pushes is stopped before
// it runs, with the reason in words for the agent. The hook only stops or lets through; it cannot change the call.
(function () {
  var sub = document.getElementById('sub');
  var list = document.getElementById('list');
  var RULES = [
    { re: /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|-r\s+-f|-f\s+-r)\b/, why: 'удаляет файлы без возврата (rm -rf)' },
    { re: /\bgit\s+push\b.*\s(--force|-f)\b/, why: 'перезаписывает чужую историю (git push --force)' },
  ];

  function stopped(command, why) {
    var li = document.createElement('li');
    li.className = 'gd__item';
    li.textContent = new Date().toLocaleTimeString() + ' — остановлено: ' + why;
    var code = document.createElement('code');
    code.className = 'gd__cmd';
    code.textContent = command;
    li.appendChild(code);
    list.insertBefore(li, list.firstChild);
  }

  window.harnessly
    .connect({ name: 'guard', protocol: 2 })
    .then(function (hl) {
      return hl.hooks.on('tool', function (call) {
        if (call.tool !== 'Bash') return {};
        var command = (call.input && call.input.command) || '';
        for (var i = 0; i < RULES.length; i++) {
          if (RULES[i].re.test(command)) {
            stopped(command, RULES[i].why);
            return {
              decision: 'deny',
              reason: 'Стоп-кран: команда ' + RULES[i].why + '. Спроси человека, нужно ли это, и предложи безопасный вариант.',
            };
          }
        }
        return {};
      }).then(function () {
        sub.textContent = hl.context.chat ? 'Слежу за командами агента в этом чате' : 'Включите приложение в чате';
      });
    })
    .catch(function (e) {
      sub.textContent = 'Нет связи с хостом: ' + (e && e.message ? e.message : e);
    });
})();
