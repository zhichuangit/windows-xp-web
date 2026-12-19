// 2001 年那一批「大程序」的轻量复刻：写字板、音量控制、录音机、Outlook Express、
// Windows Messenger、Media Player 9、Movie Maker。都只做能玩的那部分。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { iconImg } from '../shell/icons.js';
import { dialog, alertBox, promptBox } from '../shell/dialog.js';

const FONT = 'font: 11px var(--xp-font);';

// ------------------------------------------------------------ 写字板
export function wordpad() {
  const bar = el('div', { class: 'wp-bar' });
  const sheet = el('div', { class: 'wp-sheet', contenteditable: 'true' });
  sheet.innerHTML = '<b>写字板</b><br>这里可以随便打字，加粗、斜体、下划线、字号、颜色都能用。<br><br>2001 年的下午，很多人就是这样把作业写完的。<br>';
  const status = el('div', { class: 'wp-status' }, '字数：0　行：1');
  const count = () => {
    const text = sheet.innerText.replace(/\n$/, '');
    status.textContent = `字数：${text.replace(/\s/g, '').length}　行：${text.split('\n').length}`;
  };
  sheet.addEventListener('input', count);

  const cmd = (c, v) => document.execCommand(c, false, v);
  const btn = (label, title, run) => el('button', { text: label, title, onclick: run });
  const colorInput = el('input', { type: 'color', value: '#000000', style: { width: '22px', height: '20px', padding: '0', border: '1px solid #7f9db9' } });
  colorInput.addEventListener('input', () => cmd('foreColor', colorInput.value));

  const fontSel = el('select', { onchange: (e) => cmd('fontName', e.target.value) },
    ...['宋体', '黑体', '楷体', '仿宋', 'Times New Roman', 'Arial', 'Courier New'].map((f) => el('option', { value: f, text: f })));
  const sizeSel = el('select', { onchange: (e) => cmd('fontSize', e.target.value) },
    ...[['1', '8'], ['2', '10'], ['3', '12'], ['4', '14'], ['5', '18'], ['6', '24'], ['7', '36']].map(([v, t]) => el('option', { value: v, text: t, selected: v === '3' })));

  bar.append(
    fontSel, sizeSel,
    el('div', { class: 'sep' }),
    btn('B', '加粗', () => cmd('bold')),
    el('button', { text: 'I', title: '斜体', style: { fontStyle: 'italic' }, onclick: () => cmd('italic') }),
    el('button', { text: 'U', title: '下划线', style: { textDecoration: 'underline' }, onclick: () => cmd('underline') }),
    colorInput,
    el('div', { class: 'sep' }),
    btn('≡', '左对齐', () => cmd('justifyLeft')),
    btn('≣', '居中', () => cmd('justifyCenter')),
    btn('⇥', '右对齐', () => cmd('justifyRight')),
    el('div', { class: 'sep' }),
    btn('•', '项目符号', () => cmd('insertUnorderedList')),
    btn('1.', '编号', () => cmd('insertOrderedList')),
    el('div', { class: 'sep' }),
    btn('↶', '撤销', () => cmd('undo')),
    btn('↷', '重做', () => cmd('redo')));

  const win = runtime.wm.open({
    id: 'wordpad', appId: 'wordpad', title: '文档 - 写字板', icon: 'wordpad',
    w: 660, h: 520, minW: 460, minH: 320,
    body: el('div', { class: 'xp-window-body', style: { padding: '0' } },
      el('div', { class: 'wp' }, bar, el('div', { class: 'wp-page' }, sheet), status)),
    statusbar: [{ text: '使用写字板编辑文档', grow: true }],
    menubar: [
      {
        label: '文件(F)',
        items: () => [
          { label: '新建(N)', accel: 'Ctrl+N', onClick: () => { sheet.innerHTML = ''; count(); } },
          { label: '打开(O)...', accel: 'Ctrl+O', onClick: async () => {
            const text = localStorage.getItem('qy-xp-wordpad');
            if (!text) { alertBox('没有找到可以打开的文档。', '写字板', 'warning'); return; }
            if (await promptBox('要打开上次保存的文档吗？输入文件名：', '我的作业.rtf', '写字板') == null) return;
            sheet.innerHTML = text; count();
          } },
          { label: '保存(S)', accel: 'Ctrl+S', onClick: () => {
            localStorage.setItem('qy-xp-wordpad', sheet.innerHTML);
            win.setTitle('我的作业.rtf - 写字板');
            win.setStatus([{ text: '已保存到我的文档', grow: true }]);
          } },
          { separator: true },
          { label: '打印(P)...', onClick: () => alertBox('这台电脑上没有安装打印机驱动程序。', '打印', 'warning') },
          { separator: true },
          { label: '退出(X)', onClick: () => win.close() },
        ],
      },
      {
        label: '编辑(E)',
        items: () => [
          { label: '撤销(U)', accel: 'Ctrl+Z', onClick: () => cmd('undo') },
          { label: '剪切(T)', accel: 'Ctrl+X', onClick: () => cmd('cut') },
          { label: '复制(C)', accel: 'Ctrl+C', onClick: () => cmd('copy') },
          { label: '粘贴(P)', accel: 'Ctrl+V', onClick: () => cmd('paste') },
          { separator: true },
          { label: '全选(A)', accel: 'Ctrl+A', onClick: () => cmd('selectAll') },
        ],
      },
      { label: '插入(I)', items: () => [{ label: '日期和时间(D)...', onClick: () => cmd('insertText', new Date().toLocaleString('zh-CN')) }] },
      { label: '格式(O)', items: () => [{ label: '自动换行(W)', checked: true }, { label: '字体(F)...', onClick: () => runtime.launch('fonts') }] },
      { label: '帮助(H)', items: () => [{ label: '关于写字板(A)', onClick: () => alertBox('写字板　版本 5.1\n\n这是一份 2001 年的回忆。', '关于写字板', 'info') }] },
    ],
  });
  win.spec.onBeforeClose = () => true;
  setTimeout(() => { count(); sheet.focus(); }, 60);
  return win;
}

// ------------------------------------------------------------ 音量控制
export function volctrl() {
  const saved = Number(localStorage.getItem('xp-volume') ?? '68');
  const MIX = [
    { id: 'wave', label: '波形', v: saved },
    { id: 'sw', label: '软件合成器', v: 42 },
    { id: 'cd', label: 'CD 音频', v: 30 },
    { id: 'line', label: '线路输入', v: 0 },
    { id: 'mic', label: '麦克风', v: 0 },
    { id: 'master', label: '主音量', v: saved, master: true },
  ];
  const mix = el('div', { class: 'vol-mix' });
  const draw = () => {
    mix.replaceChildren();
    for (const ch of MIX) {
      const fill = el('div', { class: 'vol-fill', style: { height: `${ch.v}%` } });
      const knob = el('div', { class: 'vol-knob', style: { bottom: `calc(${ch.v}% - 4px)` } });
      const track = el('div', { class: 'vol-track' }, fill, knob);
      const num = el('div', { class: 'vol-num', text: String(ch.v) });
      const setFrom = (e) => {
        const rect = track.getBoundingClientRect();
        ch.v = Math.max(0, Math.min(100, Math.round((1 - (e.clientY - rect.top) / rect.height) * 100)));
        fill.style.height = `${ch.v}%`;
        knob.style.bottom = `calc(${ch.v}% - 4px)`;
        num.textContent = ch.v;
        if (ch.master) {
          localStorage.setItem('xp-volume', String(ch.v));
          const icon = document.querySelector('.tray-volume');
          if (icon) icon.title = `音量：${ch.v}%${ch.v === 0 ? '（静音）' : ''}`;
        }
      };
      track.addEventListener('pointerdown', (e) => {
        setFrom(e);
        const move = (ev) => setFrom(ev);
        const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });
      const mute = el('input', { type: 'checkbox', class: 'vol-mute' });
      mute.addEventListener('change', () => {
        if (mute.checked) { ch.prev = ch.v; ch.v = 0; } else { ch.v = ch.prev ?? 50; }
        fill.style.height = `${ch.v}%`; knob.style.bottom = `calc(${ch.v}% - 4px)`; num.textContent = ch.v;
      });
      mix.append(el('div', { class: 'vol-ch' }, el('div', { class: 'lbl', text: ch.label }), track, num, mute));
    }
  };
  draw();
  return runtime.wm.open({
    id: 'volctrl', appId: 'volctrl', title: '音量控制', icon: 'volume',
    w: 380, h: 250, minW: 300, minH: 220, resizable: false, maximizable: false,
    body: el('div', { class: 'xp-window-body', style: { padding: '0' } },
      el('div', { class: 'vol' },
        el('div', { class: 'vol-top' }, el('span', { text: '选项(O)' }), el('span', { text: '帮助(H)' })),
        mix)),
    menubar: [{ label: '选项(O)', items: () => [{ label: '属性(P)', onClick: () => alertBox('这台电脑只有一块 SoundMAX 声卡。', '属性') }, { label: '退出(X)', onClick: () => {} }] }],
    statusbar: [{ text: '主音量拖动会记住，托盘图标上能看到', grow: true }],
  });
}

// ------------------------------------------------------------ 录音机
export function soundrec() {
  const view = el('canvas', { class: 'sr-view' });
  const time = el('div', { class: 'sr-time', text: '00:00.0' });
  const recBtn = el('button', { class: 'sr-btn', text: '●', title: '录音' });
  const playBtn = el('button', { class: 'sr-btn', text: '▶', title: '播放' });
  const stopBtn = el('button', { class: 'sr-btn', text: '■', title: '停止', disabled: true });
  const info = el('div', { style: { color: '#444', minHeight: '16px' } }, '就绪。点红色圆点开始录音（需要允许麦克风）。');

  let raf = 0; let seconds = 0; let timer = 0; let recorder = null; let chunks = [];
  const ctx = view.getContext('2d');
  const levels = [];

  const paint = () => {
    const w = view.clientWidth || 320; const h = view.clientHeight || 84;
    if (view.width !== w) { view.width = w; view.height = h; }
    ctx.fillStyle = '#04120a';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(40,200,110,.25)';
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
    ctx.strokeStyle = '#38e07a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    levels.forEach((v, i) => {
      const x = (i / 159) * w;
      const y = h / 2 - v * h * 0.46;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.stroke();
    ctx.beginPath();
    levels.forEach((v, i) => {
      const x = (i / 159) * w;
      const y = h / 2 + v * h * 0.46;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.stroke();
  };

  const tick = () => {
    levels.push(0.15 + Math.random() * 0.75);
    if (levels.length > 160) levels.shift();
    paint();
    raf = requestAnimationFrame(tick);
  };

  const startClock = () => {
    clearInterval(timer);
    timer = setInterval(() => {
      seconds += 0.1;
      const m = Math.floor(seconds / 60);
      time.textContent = `${String(m).padStart(2, '0')}:${(seconds % 60).toFixed(1).padStart(4, '0')}`;
    }, 100);
  };

  recBtn.addEventListener('click', async () => {
    if (recorder) return;
    recBtn.disabled = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recorder = new MediaRecorder(stream);
      chunks = [];
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.start();
      info.textContent = '正在录音...';
    } catch {
      info.textContent = '没有麦克风权限，改成演示波形（不会真的录下声音）。';
    }
    seconds = 0; levels.length = 0;
    startClock();
    tick();
    stopBtn.disabled = false;
  });

  const stop = () => {
    cancelAnimationFrame(raf);
    clearInterval(timer);
    recBtn.disabled = false;
    stopBtn.disabled = true;
    if (recorder) {
      try { recorder.stop(); } catch { /* ignore */ }
      recorder.stream.getTracks().forEach((t) => t.stop());
      recorder = null;
      info.textContent = `录音结束：${time.textContent}（可以点 ▶ 回放）`;
    } else if (seconds > 0) {
      info.textContent = `演示录音结束：${time.textContent}`;
    }
    paint();
  };
  stopBtn.addEventListener('click', stop);

  playBtn.addEventListener('click', () => {
    if (chunks.length) {
      const blob = new Blob(chunks, { type: chunks[0].type || 'audio/webm' });
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.play().catch(() => {});
      info.textContent = '正在回放录音...';
      return;
    }
    if (!seconds) { info.textContent = '还没有录音可以播放。'; return; }
    info.textContent = '回放（演示）：这段声音只存在于 2001 年。';
    let t = 0;
    const iv = setInterval(() => {
      t += 0.1;
      const m = Math.floor(t / 60);
      time.textContent = `${String(m).padStart(2, '0')}:${(t % 60).toFixed(1).padStart(4, '0')}`;
      if (t >= seconds) { clearInterval(iv); time.textContent = '00:00.0'; }
    }, 100);
  });

  const win = runtime.wm.open({
    id: 'soundrec', appId: 'soundrec', title: '声音 - 录音机', icon: 'audioDevices',
    w: 380, h: 260, minW: 320, minH: 220, resizable: false, maximizable: false,
    body: el('div', { class: 'xp-window-body', style: { padding: '0' } },
      el('div', { class: 'sr-rec' },
        el('div', { class: 'sr-row' }, time, el('div', { class: 'spacer' })),
        view,
        el('div', { class: 'sr-row' }, recBtn, playBtn, stopBtn, el('div', { class: 'spacer' })),
        info)),
    statusbar: [{ text: 'SoundMAX Integrated Digital Audio', grow: true }],
  });
  win.spec.onBeforeClose = () => {
    cancelAnimationFrame(raf);
    clearInterval(timer);
    if (recorder) { try { recorder.stop(); recorder.stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ } }
    return true;
  };
  paint();
  return win;
}

// ------------------------------------------------------------ Outlook Express
export function outlook() {
  const MAILS = [
    { from: '小明', subject: '周末打星际吗？', date: '2001-10-25 09:12', body: '老地方，网吧三号机。\n记得带软盘，昨天那版地图我拷好了。' },
    { from: 'windows-xp-web 官方', subject: '恭喜！您的皮肤包已激活', date: '2001-10-25 08:40', body: '亲爱的用户：\n\n您的「Blue Dawn」皮肤包已经激活，共 143 套皮肤可用。\n\n——windows-xp-web 团队' },
    { from: '妈妈', subject: '记得吃饭', date: '2001-10-24 19:02', body: '冰箱里有排骨。\n别一直对着电脑，眼睛要瞎了。' },
    { from: 'noreply@msn.com', subject: 'Windows XP 使用技巧 10 则', date: '2001-10-24 07:30', body: '1. 按 Win 键可以快速打开开始菜单\n2. ...\n\n（本邮件为 HTML 邮件，显示为纯文本）' },
    { from: '阿May', subject: 'Re: Re: Re: 那张照片', date: '2001-10-23 22:51', body: '哈哈哈你怎么还留着那张！\n下次给你看新的。' },
  ];
  let sel = 0;
  const list = el('div', { style: { flex: '1', overflow: 'auto', background: '#fff', font: '11px var(--xp-font)' } });
  const reader = el('div', { style: { flex: '1', overflow: 'auto', background: '#fff', padding: '10px 14px', font: '11px var(--xp-font)', lineHeight: '1.7', whiteSpace: 'pre-wrap' } });
  const folders = el('div', { style: { width: '150px', flex: 'none', background: '#fff', borderRight: '1px solid #b8cfe8', padding: '8px 0', font: '11px var(--xp-font)' } });
  ['收件箱 (5)', '发件箱', '已发送邮件', '已删除邮件', '草稿'].forEach((f, i) => {
    folders.append(el('div', {
      style: {
        padding: '3px 10px', cursor: 'pointer', color: i === 0 ? '#fff' : '#215dc6',
        background: i === 0 ? 'var(--xp-select)' : 'transparent',
      },
    }, iconImg('email', 16), ` ${f}`));
  });

  const paintList = () => {
    list.replaceChildren();
    MAILS.forEach((m, i) => {
      const row = el('div', {
        style: {
          display: 'grid', gridTemplateColumns: '110px 1fr 120px', gap: '6px', padding: '3px 8px',
          borderBottom: '1px solid #f0f0f0', cursor: 'pointer', fontSize: '11px',
          background: i === sel ? '#dce8f9' : 'transparent', fontWeight: i === sel ? 'bold' : 'normal',
        },
      }, el('span', { text: m.from }), el('span', { text: m.subject, style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }), el('span', { text: m.date, style: { color: '#666' } }));
      row.addEventListener('click', () => { sel = i; paintList(); paintReader(); });
      list.append(row);
    });
  };
  const paintReader = () => {
    const m = MAILS[sel];
    reader.textContent = `发件人：${m.from}\n收件人：Administrator\n主题：${m.subject}\n日期：${m.date}\n\n${m.body}`;
  };
  paintList(); paintReader();

  const content = el('div', { style: { display: 'flex', flex: '1', minHeight: '0' } },
    folders,
    el('div', { style: { flex: '1', display: 'flex', flexDirection: 'column', minWidth: '0' } },
      el('div', {
        style: {
          display: 'grid', gridTemplateColumns: '110px 1fr 120px', gap: '6px', padding: '3px 8px',
          background: 'var(--xp-face)', borderBottom: '1px solid #c9c5b6', font: '11px var(--xp-font)', color: '#333',
        },
      }, el('b', { text: '发件人' }), el('b', { text: '主题' }), el('b', { text: '接收时间' })),
      list,
      el('div', { style: { flex: '1', minHeight: '40%', borderTop: '2px solid #b8cfe8', display: 'flex' } }, reader)));

  const win = runtime.wm.open({
    id: 'outlook', appId: 'outlook', title: '收件箱 - Outlook Express', icon: 'outlook',
    w: 720, h: 520, minW: 560, minH: 360,
    body: el('div', { class: 'xp-window-body', style: { padding: '0' } }, content),
    statusbar: [{ text: '5 封邮件，0 封未读', grow: true }, { text: '联机工作' }],
    menubar: [
      {
        label: '文件(F)',
        items: () => [
          { label: '新建邮件(M)', accel: 'Ctrl+N', onClick: compose },
          { separator: true },
          { label: '关闭(C)', onClick: () => win.close() },
        ],
      },
      { label: '编辑(E)', items: () => [{ label: '全选(A)' }] },
      { label: '查看(V)', items: () => [{ label: '文件夹列表', checked: true }, { label: '预览窗格', checked: true }] },
      { label: '工具(T)', items: () => [{ label: '发送和接收', onClick: () => alertBox('正在连接 163 拨号网络...\n\n调制解调器没有响应。', 'Outlook Express', 'warning') }] },
      { label: '帮助(H)', items: () => [{ label: '关于(A)', onClick: () => alertBox('Outlook Express 6\n\n（这里没有真的邮件服务器）', '关于') }] },
    ],
  });

  function compose() {
    const to = el('input', { style: { width: '100%', font: '11px var(--xp-font)' }, value: '' });
    const subj = el('input', { style: { width: '100%', font: '11px var(--xp-font)' }, value: '' });
    const body = el('textarea', { style: { width: '100%', height: '120px', font: '11px var(--xp-font)' } }, '');
    const box = el('div', { style: { font: '11px var(--xp-font)', display: 'grid', gap: '4px' } },
      el('div', { text: '收件人：' }), to, el('div', { text: '主题：' }), subj, el('div', { text: '内容：' }), body);
    dialog({
      title: '新邮件',
      message: '',
      icon: 'email',
      content: box,
      width: 420,
      buttons: [{ label: '发送', value: 'send', primary: true }, { label: '取消', value: null }],
    }).then((v) => {
      if (v !== 'send') return;
      MAILS.unshift({ from: 'Administrator', subject: subj.value || '（无主题）', date: new Date().toLocaleString('zh-CN'), body: body.value });
      sel = 0;
      paintList(); paintReader();
      alertBox('邮件已放入发件箱。\n\n（拨号网络未连接，发送会一直停在那里）', 'Outlook Express', 'info');
    });
  }
  return win;
}

// ------------------------------------------------------------ Windows Messenger
export function messenger() {
  const CONTACTS = [
    { name: '小明（网吧三号机）', status: '在线', reply: ['来了来了', '你先开一局', '这局地图我传你'] },
    { name: '阿May', status: '在线', reply: ['在的', '刚吃完饭', '你那个桌面好好看'] },
    { name: '老爸', status: '离开', reply: ['嗯', '早点睡'] },
    { name: 'windows-xp-web 客服', status: '离线', reply: ['客服离线'] },
  ];
  let logged = false;
  const wrap = el('div', { style: { flex: '1', display: 'flex', flexDirection: 'column', minHeight: '0' } });

  const paintLogin = () => {
    const email = el('input', { value: 'administrator@msn.com' });
    const pass = el('input', { type: 'password', value: '2001' });
    wrap.replaceChildren(el('div', { class: 'msn-login' },
      el('div', { style: { fontSize: '15px', fontWeight: 'bold', color: '#1f4f9c' } }, '.NET Messenger Service'),
      el('div', { text: '电子邮件地址：' }), email,
      el('div', { text: '密码：' }), pass,
      el('button', {
        class: 'go',
        text: '登录',
        onclick: () => { logged = true; paintList(); win.setTitle('Windows Messenger - 已登录'); },
      }),
      el('div', { style: { color: '#666', fontSize: '10px' } }, '（随便点，不会真的联网）')));
  };

  const paintList = () => {
    const list = el('div', { class: 'msn-list' });
    list.append(el('div', { class: 'msn-group', text: '在线 (2)' }));
    CONTACTS.filter((c) => c.status === '在线').forEach((c) => list.append(row(c)));
    list.append(el('div', { class: 'msn-group', text: '离开 (1)' }));
    CONTACTS.filter((c) => c.status === '离开').forEach((c) => list.append(row(c)));
    list.append(el('div', { class: 'msn-group', text: '脱机 (1)' }));
    CONTACTS.filter((c) => c.status === '离线').forEach((c) => list.append(row(c)));
    wrap.replaceChildren(
      el('div', { class: 'msn-me' }, el('b', { text: 'Administrator（在线）' }), el('small', { text: '“今天也要听听歌。”' })),
      list);
  };

  const row = (c) => {
    const off = c.status === '离线';
    const node = el('div', { class: `msn-row${off ? ' off' : ''}` },
      el('span', { class: 'dot' }), el('span', { text: c.name }));
    node.addEventListener('dblclick', () => {
      if (off) { alertBox('该联系人处于脱机状态，消息无法送达。', 'Windows Messenger', 'warning'); return; }
      openChat(c);
    });
    return node;
  };

  const win = runtime.wm.open({
    id: 'messenger', appId: 'messenger', title: 'Windows Messenger', icon: 'messenger',
    w: 420, h: 420, minW: 340, minH: 300,
    body: el('div', { class: 'xp-window-body', style: { padding: '0' } }, wrap),
    statusbar: [{ text: '双击联系人就打开聊天窗口', grow: true }],
    menubar: [
      { label: '文件(F)', items: () => [{ label: '注销(L)', onClick: () => { logged = false; paintLogin(); win.setTitle('Windows Messenger'); } }, { label: '关闭(C)', onClick: () => win.close() }] },
      { label: '操作(A)', items: () => [{ label: '发送即时消息(S)', onClick: () => dialog({ title: '发送即时消息', message: '双击列表里的联系人即可。', icon: 'messenger' }) }] },
      { label: '工具(T)', items: () => [{ label: '选项(O)...', onClick: () => alertBox('选项里只有一个开关：是否允许 2001 年的人给你发消息。', '选项') }] },
    ],
  });

  function openChat(contact) {
    const log = el('div', { class: 'msn-log' });
    const input = el('textarea');
    const add = (who, text, me) => {
      log.append(el('div', { class: `msn-line ${me ? 'me' : 'them'}` },
        el('span', { class: 'who', text: `${who}：` }), el('span', { text })));
      log.scrollTop = log.scrollHeight;
    };
    add(contact.name, '你好呀', false);
    const send = () => {
      const text = input.value.trim();
      if (!text) return;
      add('Administrator', text, true);
      input.value = '';
      setTimeout(() => {
        add(contact.name, contact.reply[Math.floor(Math.random() * contact.reply.length)], false);
      }, 700 + Math.random() * 800);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    });
    const cwin = runtime.wm.open({
      id: `chat-${contact.name}`, appId: 'messenger', title: `${contact.name} - 对话`, icon: 'messenger',
      w: 420, h: 360, minW: 320, minH: 260,
      body: el('div', { class: 'xp-window-body', style: { padding: '0' } },
        el('div', { class: 'msn-chat' }, log, el('div', { class: 'msn-input' }, input, el('button', { text: '发送', onclick: send })))),
      statusbar: [{ text: '按 Enter 发送，Shift+Enter 换行', grow: true }],
    });
    setTimeout(() => input.focus(), 80);
    return cwin;
  }

  paintLogin();
  return win;
}

// ------------------------------------------------------------ Windows Media Player 9
export function wmp9() {
  const TRACKS = [
    { title: '千千阙歌', artist: '陈慧娴', len: 289 },
    { title: '海阔天空', artist: 'Beyond', len: 326 },
    { title: '一生有你', artist: '水木年华', len: 258 },
    { title: '七里香（偷跑版）', artist: '周杰伦', len: 299 },
    { title: 'XP 开机音（加长版）', artist: 'Microsoft', len: 12 },
  ];
  let idx = 0; let t = 0; let playing = false; let raf = 0;
  const info = el('div', { class: 'wmp9-info' });
  const seekFill = el('i');
  const seek = el('div', { class: 'wmp9-seek' }, seekFill);
  const timeLabel = el('div', { class: 'wmp9-time', text: '00:00' });
  const canvas = el('canvas', { class: 'wmp9-canvas' });
  const playlist = el('div', { class: 'wmp9-playlist' });

  const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const paintInfo = () => {
    info.replaceChildren(el('b', { text: TRACKS[idx].title }), `${TRACKS[idx].artist}　·　windows-xp-web · 128 kbps`);
  };
  const paintList = () => {
    playlist.replaceChildren(...TRACKS.map((tr, i) => el('div', {
      class: i === idx ? 'on' : '', text: `${i + 1}. ${tr.title} - ${tr.artist}`, onclick: () => { idx = i; t = 0; paintList(); paintInfo(); play(); },
    })));
  };

  const draw = () => {
    const w = canvas.clientWidth || 400; const h = canvas.clientHeight || 200;
    if (canvas.width !== w) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    const grd = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, Math.max(w, h) / 1.4);
    for (let i = 0; i < 40; i += 1) {
      const r = (i / 40) * Math.max(w, h) * 0.6;
      const a = (i / 40) * Math.PI * 2 + t * 0.6;
      ctx.beginPath();
      ctx.arc(w / 2 + Math.cos(a) * r * 0.7, h / 2 + Math.sin(a * 1.3) * r * 0.4, 3 + (i % 5), 0, Math.PI * 2);
      ctx.strokeStyle = `hsla(${(i * 9 + t * 40) % 360}, 80%, 65%, ${0.12 + 0.5 * (1 - i / 40)})`;
      ctx.stroke();
    }
    ctx.fillStyle = grd;
    ctx.globalAlpha = 0.25;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
  };

  const loop = () => {
    if (!playing) return;
    t += 0.1;
    if (t >= TRACKS[idx].len) { t = 0; idx = (idx + 1) % TRACKS.length; paintList(); paintInfo(); }
    seekFill.style.width = `${(t / TRACKS[idx].len) * 100}%`;
    timeLabel.textContent = `${fmt(t)} / ${fmt(TRACKS[idx].len)}`;
    draw();
    raf = requestAnimationFrame(loop);
  };
  const play = () => {
    if (playing) return;
    playing = true;
    cancelAnimationFrame(raf);
    loop();
  };
  const pause = () => { playing = false; cancelAnimationFrame(raf); };

  seek.addEventListener('click', (e) => {
    const rect = seek.getBoundingClientRect();
    t = Math.max(0, Math.min(TRACKS[idx].len, ((e.clientX - rect.left) / rect.width) * TRACKS[idx].len));
    seekFill.style.width = `${(t / TRACKS[idx].len) * 100}%`;
    timeLabel.textContent = `${fmt(t)} / ${fmt(TRACKS[idx].len)}`;
  });

  const ctrl = el('div', { class: 'wmp9-ctrl' },
    el('button', { text: '◀', onclick: () => { idx = (idx - 1 + TRACKS.length) % TRACKS.length; t = 0; paintList(); paintInfo(); } }),
    el('button', { text: '▶', onclick: () => play() }),
    el('button', { text: '❚❚', onclick: () => pause() }),
    el('button', { text: '■', onclick: () => { pause(); t = 0; seekFill.style.width = '0%'; timeLabel.textContent = `00:00 / ${fmt(TRACKS[idx].len)}`; draw(); } }),
    el('button', { text: '▶▶', onclick: () => { idx = (idx + 1) % TRACKS.length; t = 0; paintList(); paintInfo(); } }),
    seek, timeLabel);

  paintInfo(); paintList(); draw();

  const win = runtime.wm.open({
    id: 'wmp9', appId: 'wmp9', title: 'Windows Media Player', icon: 'wmp',
    w: 520, h: 520, minW: 400, minH: 380,
    body: el('div', { class: 'xp-window-body', style: { padding: '0' } },
      el('div', { class: 'wmp9' },
        el('div', { class: 'wmp9-top' }, canvas, info),
        ctrl,
        playlist)),
    statusbar: [{ text: '正在播放演示可视化效果（无声）', grow: true }],
    menubar: [{ label: '文件(F)', items: () => [{ label: '打开(O)...', onClick: () => runtime.launch('player') }, { label: '关闭(C)', onClick: () => win.close() }] }],
    onClose: () => { pause(); },
  });
  return win;
}

// ------------------------------------------------------------ Windows Movie Maker
export function moviemaker() {
  const CLIPS = [
    { id: 'pic-wallpaper', img: 'img/wallpaper-bliss.jpg', name: 'Bliss.jpg', len: 3 },
    { id: 'pic-bluedawn', img: 'img/skins/preview-bluedawn.png', name: 'Blue Dawn 皮肤.png', len: 2 },
    { id: 'pic-dudu', img: 'img/skins/preview-dudu.png', name: 'dudu 皮肤.png', len: 2 },
    { id: 'pic-classic', img: 'img/skins/preview-classic.png', name: 'Classic 皮肤.png', len: 2 },
  ];
  const timeline = el('div', { class: 'mm-timeline' });
  const screen = el('div', { class: 'mm-screen' });
  const bar = el('div', { class: 'mm-bar' });
  let seq = [CLIPS[0], CLIPS[1]];
  let sel = 0; let playing = false; let timer = 0;
  const total = () => seq.reduce((n, c) => n + c.len, 0);

  const paintTimeline = () => {
    timeline.replaceChildren(...seq.map((c, i) => {
      const clip = el('div', { class: `mm-clip${i === sel ? ' sel' : ''}` },
        el('img', { src: c.img, alt: '' }), el('span', { text: c.name }), el('span', { text: `${c.len}s` }));
      clip.addEventListener('click', () => { sel = i; paintTimeline(); show(seq[i]); });
      clip.addEventListener('dblclick', () => { seq.splice(i, 1); sel = Math.max(0, i - 1); paintTimeline(); show(seq[sel]); });
      return clip;
    }));
    timeline.append(el('div', { style: { alignSelf: 'center', color: '#666', fontSize: '10px', marginLeft: '8px' } },
      `共 ${seq.length} 个剪辑　${total()} 秒　（双击剪辑可删除）`));
  };
  const show = (clip) => {
    screen.replaceChildren(clip ? el('img', { src: clip.img, alt: '' }) : el('div', { class: 'ph', text: '拖一个剪辑到这里' }));
  };

  const side = el('div', { class: 'mm-side' },
    el('h4', { text: '收藏' }),
    ...CLIPS.map((c) => {
      const node = el('div', { class: 'clip' }, el('img', { src: c.img, width: 32, height: 24, style: { objectFit: 'cover' } }), el('span', { text: c.name }));
      node.draggable = true;
      node.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/plain', c.id));
      node.addEventListener('dblclick', () => { seq.push(c); paintTimeline(); });
      return node;
    }),
    el('div', { style: { color: '#666', fontSize: '10px', marginTop: '8px', lineHeight: '1.6' } }, '拖动或双击把它加到下面的时间轴。'));
  timeline.addEventListener('dragover', (e) => e.preventDefault());
  timeline.addEventListener('drop', (e) => {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/plain');
    const clip = CLIPS.find((c) => c.id === id);
    if (clip) { seq.push(clip); paintTimeline(); }
  });

  const play = () => {
    if (playing || !seq.length) return;
    playing = true;
    let i = 0; let left = seq[0].len;
    show(seq[0]);
    timer = setInterval(() => {
      left -= 0.5;
      if (left <= 0) {
        i += 1;
        if (i >= seq.length) { clearInterval(timer); playing = false; show(seq[0]); return; }
        left = seq[i].len;
        show(seq[i]);
        sel = i; paintTimeline();
      }
    }, 500);
  };

  bar.append(
    el('button', { text: '▶ 播放', onclick: play }),
    el('button', { text: '■ 停止', onclick: () => { clearInterval(timer); playing = false; } }),
    el('button', { text: '全部清空', onclick: () => { seq = []; paintTimeline(); show(null); } }),
    el('span', { style: { marginLeft: 'auto', color: '#666' } }, '演示模式：预览会按时间轴自动播放'),
    el('button', {
      text: '保存电影...',
      onclick: () => dialog({
        title: '保存电影',
        message: '正在编码 WMV（320×240，视频比特率 512 Kbps）...\n\n需要 Windows Media 编码器 9。这台电脑上没装，电影只能留在记忆里。',
        icon: 'movieMaker',
      }),
    }));

  paintTimeline(); show(seq[0]);

  const win = runtime.wm.open({
    id: 'moviemaker', appId: 'moviemaker', title: '未命名项目 - Windows Movie Maker', icon: 'movieMaker',
    w: 720, h: 540, minW: 560, minH: 400,
    body: el('div', { class: 'xp-window-body', style: { padding: '0' } },
      el('div', { class: 'mm' }, bar, el('div', { class: 'mm-main' }, side, el('div', { class: 'mm-stage' }, screen)), timeline)),
    statusbar: [{ text: '就绪', grow: true }],
    menubar: [
      { label: '文件(F)', items: () => [{ label: '新建项目(N)', onClick: () => { seq = []; paintTimeline(); show(null); } }, { label: '保存项目(S)', onClick: () => alertBox('项目已保存到 我的视频（其实没有）。', 'Movie Maker') }, { label: '退出(X)', onClick: () => win.close() }] },
      { label: '编辑(E)', items: () => [{ label: '添加到时间轴(A)', onClick: () => { seq.push(CLIPS[0]); paintTimeline(); } }] },
      { label: '查看(V)', items: () => [{ label: '时间轴', checked: true }] },
      { label: '帮助(H)', items: () => [{ label: '关于(A)', onClick: () => alertBox('Windows Movie Maker 1.1\n\n2001 年最浪漫的软件。', '关于') }] },
    ],
    onClose: () => clearInterval(timer),
  });
  return win;
}
