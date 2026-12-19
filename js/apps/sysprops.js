// 系统属性 / 控制面板：一个带选项卡的 XP 对话框式窗口。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { iconImg } from '../shell/icons.js';
import { dialog } from '../shell/dialog.js';

let counter = 0;

const TABS = [
  {
    id: 'general',
    label: '常规',
    render: () => `
      <div class="brand">
        <img src="icons/xp/48/windows-update.png" alt="">
        <div>
          <h2>Microsoft Windows XP</h2>
          <div class="sub">Professional</div>
          <div class="sub">版本 2002</div>
          <div class="sub">Service Pack 3</div>
        </div>
      </div>
      <div class="rule"></div>
      <dl>
        <dt>注册到：</dt><dd>Administrator</dd>
        <dt></dt><dd>55274-640-8211626-23371</dd>
        <dt>计算机：</dt><dd>AMD Athlon(tm) XP 1800+<br>1.53 GHz，512 MB 的内存</dd>
      </dl>
      <div class="rule"></div>
      <p style="margin:0;color:#333">物理地址扩展：无</p>
    `,
  },
  {
    id: 'name',
    label: '计算机名',
    render: () => `
      <p style="margin-top:0">Windows 使用下列信息在网络中标识您的计算机。</p>
      <dl>
        <dt>计算机描述：</dt><dd>宿舍那台老机器</dd>
        <dt>完整的计算机名：</dt><dd>QY-MUSIC</dd>
        <dt>工作组：</dt><dd>WORKGROUP</dd>
      </dl>
      <div class="rule"></div>
      <p style="margin:0">若要重命名此计算机或加入域，请单击“更改”。</p>
    `,
  },
  {
    id: 'hardware',
    label: '硬件',
    render: () => `
      <p style="margin-top:0"><b>设备管理器</b><br>
      设备管理器列出计算机上安装的所有硬件，并允许您更改设备的属性。</p>
      <div class="rule"></div>
      <dl>
        <dt>显示适配器：</dt><dd>NVIDIA GeForce2 MX 400</dd>
        <dt>声音设备：</dt><dd>SoundMAX Integrated Digital Audio</dd>
        <dt>网络适配器：</dt><dd>Realtek RTL8139 Family PCI Fast Ethernet NIC</dd>
        <dt>磁盘驱动器：</dt><dd>ST340016A (40 GB)</dd>
        <dt>输入设备：</dt><dd>标准 101/102 键键盘 · 微软智能鼠标</dd>
      </dl>
      <div class="rule"></div>
      <p style="margin:0">驱动程序签名：已忽略</p>
    `,
  },
  {
    id: 'advanced',
    label: '高级',
    render: () => `
      <p style="margin-top:0"><b>性能</b> — 视觉效果、处理器计划、内存使用以及虚拟内存。</p>
      <div class="rule"></div>
      <p><b>用户配置文件</b> — 与登录相关的桌面设置。</p>
      <div class="rule"></div>
      <p style="margin-bottom:0"><b>启动和故障恢复</b> — 系统启动、故障和调试信息。</p>
    `,
  },
];

export function open(args = {}) {
  const tabsBar = el('div', { class: 'tabs' });
  const panel = el('div', { class: 'panel' });
  const body = el('div', { class: 'xp-window-body' }, el('div', { class: 'sysprops' }, tabsBar, panel));
  let active = args.tab || 'general';

  const win = runtime.wm.open({
    id: `sysprops-${++counter}`,
    appId: `sysprops-${counter}`,
    title: '系统属性',
    icon: 'systemProperties',
    w: 420,
    h: 460,
    minW: 380,
    minH: 380,
    maximizable: false,
    body,
    menubar: null,
  });

  function render() {
    tabsBar.replaceChildren();
    for (const tab of TABS) {
      const node = el('div', { class: `tab${tab.id === active ? ' active' : ''}`, text: tab.label });
      node.addEventListener('click', () => { active = tab.id; render(); });
      tabsBar.append(node);
    }
    const tab = TABS.find((t) => t.id === active) || TABS[0];
    panel.innerHTML = tab.render();
    win.setStatus?.([{ text: active === 'general' ? '查看有关您的计算机的基本信息' : '' }]);
  }

  // 底部「确定 / 取消 / 应用」按 XP 对话框的排法
  const footer = el('div', { class: 'dlg-buttons' },
    el('button', { class: 'primary', text: '确定', onclick: () => win.close() }),
    el('button', { text: '取消', onclick: () => win.close() }),
    el('button', { text: '应用', onclick: () => dialog({ title: '系统属性', message: '设置已应用（其实什么也没改）。', icon: 'success' }) }));
  body.append(footer);

  render();
  win.setIcon('systemProperties');
  return win;
}

export function aboutComputer() {
  return dialog({
    title: '关于 Windows',
    message: 'Microsoft (R) Windows (R)\n版本 5.1 (Build 2600.xpsp.080413-2111)\n\n版权所有 (C) 1981-2001 Microsoft Corporation\n\n这台电脑是 2001 年的配置，界面是 2026 年用 HTML 重画的。',
    icon: 'myComputer',
  });
}
