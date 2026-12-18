// Internet Explorer 6：离线的起始页 + 经典「无法显示该网页」错误页。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { iconImg } from '../shell/icons.js';

let counter = 0;

const HOME = 'http://www.msn.com/';

function homePage() {
  return `
    <div class="big-ie">
      ${''}
      <img src="icons/xp/48/ie.png" alt="">
      <div>
        <h1 style="margin:0 0 4px">欢迎使用 Internet Explorer</h1>
        <p style="margin:0;color:#555">这台电脑现在没有连上 Internet —— 但桌面上的东西都还能用。</p>
      </div>
    </div>
    <hr>
    <div class="cols">
      <div>
        <h2>试试这些</h2>
        <ul>
          <li><a data-app="player">打开 windows-xp-web</a>，双击皮肤窗口右键换肤</li>
          <li><a data-app="explorer" data-args="my-computer">看看我的电脑里装了什么</a></li>
          <li><a data-app="notepad">写点什么</a></li>
          <li><a data-app="minesweeper">来一局扫雷</a></li>
        </ul>
        <h2>关于浏览器</h2>
        <p>这是运行在网页里的一个「浏览器窗口」。地址栏只是装饰，任何网址都会返回经典的 404 页面。</p>
      </div>
      <div>
        <h2>今天的信息</h2>
        <p>2001 年 10 月 25 日，Windows XP 正式发布。<br>
        同年，千千静听诞生，后来被一代人用来听 MP3。</p>
        <p style="color:#666">本项目把它的 .skn 皮肤原样搬进了浏览器。</p>
        <h2>搜索</h2>
        <p><a data-url="http://search.msn.com/">MSN 搜索</a> · <a data-url="http://www.microsoft.com/windowsxp/">Windows XP 主页</a></p>
      </div>
    </div>
  `;
}

function errorPage(url) {
  return `
    <div class="ie-error-title">无法显示网页</div>
    <p>您正在查找的网页目前不可用。网站可能遇到技术问题，或者您需要调整浏览器设置。</p>
    <hr>
    <p style="font-size:11px;color:#555">请尝试以下操作：</p>
    <ul style="font-size:11px;color:#555">
      <li>单击 <a data-action="refresh">刷新</a> 按钮，或稍后重试。</li>
      <li>如果您在地址栏中键入了地址，请确认拼写正确，例如 <b>${url.replace(/</g, '&lt;')}</b>。</li>
      <li>要检查连接设置，请单击 <b>工具</b> 菜单，然后单击 <b>Internet 选项</b>。</li>
    </ul>
    <p style="margin-top:22px;font-size:11px;color:#777">无法找到服务器或 DNS 错误<br>Internet Explorer</p>
  `;
}

export function open(args = {}) {
  const page = el('div', { class: 'ie-page' });
  const addressInput = el('input', { type: 'text', value: args.url || HOME, spellcheck: 'false' });
  const statusText = el('span', { class: 'grow', text: '完成' });
  const zone = el('span', { class: 'zone' }, iconImg('network', 14), '本地 Intranet');

  const toolbar = el('div', { class: 'ie-toolbar' });
  const mk = (icon, label, fn) => {
    const btn = el('button', { class: 'tb-btn', title: label }, iconImg(icon, 18), el('span', { text: label }));
    btn.addEventListener('click', fn);
    toolbar.append(btn);
    return btn;
  };
  mk('back', '后退', () => navigate(HOME, '后退'));
  mk('forward', '前进', () => navigate(args.url || HOME, '前进'));
  mk('stop', '停止', () => { statusText.textContent = '已停止'; });
  mk('views', '刷新', () => navigate(addressInput.value || HOME, '刷新'));
  mk('myDocuments', '主页', () => navigate(HOME, '主页'));
  toolbar.append(el('div', { class: 'tb-sep' }));
  mk('search', '搜索', () => navigate('http://search.msn.com/', '搜索'));
  mk('favorites', '收藏夹', () => runtime.launch('notepad', {}));
  const logo = el('div', { class: 'ie-logo', html: 'Internet <span>Explorer</span>' });
  toolbar.append(logo);

  const addressBar = el('div', { class: 'ie-address' },
    el('span', { text: '地址(D)' }),
    el('div', { class: 'field' }, iconImg('ie', 16), addressInput),
    el('button', { class: 'go', text: '转到' }));

  const body = el('div', { class: 'xp-window-body' }, toolbar, addressBar, page,
    el('div', { class: 'ie-status' }, statusText, zone));

  const win = runtime.wm.open({
    id: `ie-${++counter}`,
    appId: `ie-${counter}`,
    title: 'MSN.com - Microsoft Internet Explorer',
    icon: 'ie',
    w: 820,
    h: 600,
    minW: 520,
    minH: 360,
    body,
    menubar: [
      { label: '文件(F)', items: () => [
        { label: '新建(N)', items: [{ label: '窗口(W)', accel: 'Ctrl+N', onClick: () => open({ url: addressInput.value }) }] },
        { label: '打开(O)...', onClick: () => navigate(addressInput.value, '打开') },
        { separator: true },
        { label: '关闭(C)', onClick: () => win.close() },
      ] },
      { label: '编辑(E)', items: () => [{ label: '全选(A)', onClick: () => window.getSelection()?.selectAllChildren(page) }] },
      { label: '查看(V)', items: () => [
        { label: '刷新(R)', onClick: () => navigate(addressInput.value, '刷新') },
        { label: '停止(P)', onClick: () => { statusText.textContent = '已停止'; } },
        { separator: true },
        { label: '文字大小(X)', items: [{ label: '中', checked: true }, { label: '较小' }, { label: '较大' }] },
        { label: '编码(E)', items: [{ label: '简体中文 (GB2312)', checked: true }] },
      ] },
      { label: '收藏(A)', items: () => [
        { label: '添加到收藏夹(A)...', onClick: () => runtime.launch('notepad', { blank: true }) },
        { separator: true },
        { label: 'windows-xp-web', icon: 'ttplayer', onClick: () => runtime.launch('player') },
      ] },
      { label: '工具(T)', items: () => [
        { label: 'Internet 选项(O)...', onClick: () => runtime.launch('sysprops') },
      ] },
      { label: '帮助(H)', items: () => [
        { label: '关于 Internet Explorer(A)', onClick: () => navigate('http://www.microsoft.com/windows/ie/', '关于') },
      ] },
    ],
  });

  function navigate(url, label) {
    addressInput.value = url;
    statusText.textContent = '正在打开网页…';
    setTimeout(() => {
      const offline = !/^file:|^about:/.test(url);
      if (url === HOME) {
        page.innerHTML = homePage();
        win.setTitle('MSN.com - Microsoft Internet Explorer');
        statusText.textContent = '完成';
      } else if (offline) {
        page.innerHTML = errorPage(url);
        win.setTitle('无法显示网页');
        statusText.textContent = '完成';
      }
      bindPageLinks();
    }, 180);
  }

  function bindPageLinks() {
    for (const link of page.querySelectorAll('[data-app]')) {
      link.addEventListener('click', () => {
        const argsRaw = link.dataset.args;
        runtime.launch(link.dataset.app, argsRaw ? { id: argsRaw } : {});
      });
    }
    for (const link of page.querySelectorAll('[data-url]')) {
      link.addEventListener('click', () => navigate(link.dataset.url, '链接'));
    }
    for (const link of page.querySelectorAll('[data-action="refresh"]')) {
      link.addEventListener('click', () => navigate(addressInput.value, '刷新'));
    }
  }

  addressInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      let url = addressInput.value.trim();
      if (!/^[a-z]+:\/\//i.test(url)) url = 'http://' + url;
      navigate(url, '转到');
    }
  });
  addressBar.querySelector('.go').addEventListener('click', () => {
    let url = addressInput.value.trim();
    if (!/^[a-z]+:\/\//i.test(url)) url = 'http://' + url;
    navigate(url, '转到');
  });

  navigate(args.url || HOME, '打开');
  return win;
}
