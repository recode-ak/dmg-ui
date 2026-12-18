/**
 * Заглушка разметки web Telegram `/k/` для браузерной проверки панели живого
 * прогона (D-UI-214): лента, поле ввода, кнопка отправки, кнопки сообщений,
 * всплывающий ответ — классы прототипа школы. Dev-бот заглушки отвечает на
 * `/persona` сам; прочее — `kStub.onSend`, `onPress`, правка — `kStub.edit`.
 * `?broken=input` — разметка без поля ввода, `out` — своё без `is-out`,
 * `button` — кнопки под другим классом; `?k=two-feeds` — у открытого чата
 * пустая лента перед лентой сообщений и рядом скрытый чат со своим
 * сообщением, как в `/k/`; `?k=no-active` — у чата нет класса открытого.
 * `kStub.open(заголовок)` — открыт другой чат. Esc вне панели закрывает чат.
 */
const SCRIPT = String.raw`(() => {
  const params = new URLSearchParams(location.search);
  const broken = params.get('broken');
  if (broken === 'input') {
    document.querySelector('.input-message-input').remove();
  }
  const feed = document.querySelector('.bubbles-inner');
  const persons = { anna: 'Анна', boris: 'Борис' };
  let mid = 0;
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const k = params.get('k');
  if (k === 'two-feeds') {
    feed.before(el('div', 'bubbles-inner'));
    const hidden = el('div', 'chat');
    const bubble = el('div', 'bubble');
    bubble.dataset.mid = '900';
    bubble.append(el('div', 'message', 'Скрытый чат'));
    const other = el('div', 'bubbles-inner');
    other.append(bubble);
    hidden.append(other);
    document.body.prepend(hidden);
  }
  if (k === 'no-active') document.querySelector('.chat.active').classList.remove('active');
  const stub = {
    sent: [],
    pressed: [],
    closed: false,
    silent: false,
    onSend: () => {},
    onPress: () => {},
    add(text, rows = [], out = false) {
      const bubble = el('div', out && broken !== 'out' ? 'bubble is-out' : 'bubble');
      bubble.dataset.mid = String(++mid);
      const content = el('div', 'bubble-content');
      const message = el('div', 'message');
      message.style.whiteSpace = 'pre-wrap';
      message.append(el('span', 'text', text), el('span', 'time', '12:00'));
      content.append(message);
      bubble.append(content);
      feed.append(bubble);
      stub.rows(bubble, rows);
      return bubble.dataset.mid;
    },
    to(key, text, rows = []) {
      return stub.add((key ? '→ ' + persons[key] + '\n' : '') + text, rows);
    },
    rows(bubble, rows) {
      bubble.querySelector('.reply-markup')?.remove();
      if (rows.length === 0) return;
      const markup = el('div', 'reply-markup');
      for (const row of rows) {
        const line = el('div', 'reply-markup-row');
        for (const label of row) {
          const button = el('button', broken === 'button' ? 'keyboard-button' : 'reply-markup-button');
          if (label.startsWith('↗')) button.append(el('a', '', label.slice(1)));
          else button.textContent = label;
          button.addEventListener('click', () => {
            stub.pressed.push({ mid: bubble.dataset.mid, label: button.textContent });
            stub.onPress(bubble.dataset.mid, button.textContent);
          });
          line.append(button);
        }
        markup.append(line);
      }
      bubble.querySelector('.bubble-content').append(markup);
    },
    edit(id, text, rows) {
      const bubble = [...feed.children].find((b) => b.dataset.mid === id);
      if (text !== undefined) {
        const span = bubble.querySelector('.text');
        const old = span.textContent;
        const mark = old.startsWith('→ ') ? old.slice(0, old.indexOf('\n') + 1) : '';
        span.textContent = mark + text;
      }
      if (rows !== undefined) stub.rows(bubble, rows);
    },
    toast(text) {
      document.body.append(el('div', 'toast', text));
    },
    open(title) {
      document.querySelector('.chat-info .peer-title').textContent = title;
    },
  };
  document.querySelector('.btn-send').addEventListener('click', () => {
    const input = document.querySelector('.input-message-input');
    const text = input.textContent;
    input.textContent = '';
    stub.sent.push(text);
    stub.add(text, [], true);
    const [command, key] = text.split(' ');
    if (command === '/persona') {
      if (stub.silent) return;
      if (key === undefined) {
        stub.add('Персоны: /persona <ключ>\n' + Object.entries(persons).map(([k, n]) => k + ' — ' + n).join('\n'));
      } else {
        stub.add('Дальше ты — ' + persons[key] + ' (' + key + ').');
      }
      return;
    }
    stub.onSend(text);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    stub.closed = true;
  });
  window.kStub = stub;
})();`;

export const TELEGRAM_K_STUB = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><title>/k/</title></head>
<body>
<div class="chat active">
  <div class="chat-info"><span class="peer-title">Учебный бот</span></div>
  <div class="bubbles"><div class="scrollable-y"><div class="bubbles-inner"></div></div></div>
  <div class="chat-input">
    <div class="input-message-input" contenteditable="true"></div>
    <button class="btn-send">Отправить</button>
  </div>
</div>
<script>${SCRIPT}</script>
</body></html>`;
