// 启动：装好桌面、窗口管理器、任务栏、开始菜单，然后拉起播放器。
import { WindowManager } from './wm.js';
import { Taskbar } from './taskbar.js';
import { StartMenu } from './startmenu.js';
import { Desktop } from './desktop.js';
import { runtime } from './runtime.js';
import { launch } from './registry.js';
import { loadMusicLibrary } from './fs.js';
import { balloon } from './dialog.js';
import { bus } from './dom.js';
import { currentWallpaper, restoreTheme, armIdleSaver } from '../apps/displayprops.js';
import { showLock } from './session.js';

async function boot() {
  // 主题/配色跟着「显示 属性」里选的那套走
  restoreTheme();
  // 壁纸跟着「显示 属性」里选的那张走，默认是致敬版 Bliss
  const wallpaper = currentWallpaper();
  const desktopEl = document.getElementById('desktop');
  desktopEl.style.backgroundImage = wallpaper.style.backgroundImage;
  desktopEl.style.backgroundColor = wallpaper.style.backgroundColor;

  runtime.wm = new WindowManager(document.getElementById('window-layer'));
  runtime.launch = launch;
  runtime.desktop = new Desktop({ onLaunch: launch });

  const startMenu = new StartMenu({
    onLaunch: launch,
    onClose: () => taskbar.closeStart(),
  });
  const taskbar = new Taskbar({
    onStart: (open) => (open ? startMenu.open() : startMenu.close()),
    onShowDesktop: () => {
      for (const win of runtime.wm.windows) win.minimize();
    },
    onOpenApp: launch,
  });
  runtime.taskbar = taskbar;

  // 开始菜单开着时点任务栏空白处要收起来
  document.getElementById('taskbar').addEventListener('pointerdown', (e) => {
    if (e.target.closest('.start-button')) return;
    startMenu.close();
  });

  // 任务栏/开始菜单与窗口焦点联动
  bus.on('window:focus', () => startMenu.close());

  await loadMusicLibrary();

  // 首次进入：把播放器摆到右侧，并给一条气球提示
  const win = await launch('player');
  if (win) {
    const area = runtime.wm.workArea();
    const w = win.bounds.w;
    win.setBounds({ x: Math.max(16, area.w - w - 40), y: 48 });
    balloon('欢迎回来', '桌面图标双击就能打开。播放器面板上点右键可以换皮肤。', 7000);
  }

  window.__xp = { wm: runtime.wm, launch, desktop: runtime.desktop };

  // 屏保：闲置到「显示 属性」里设置的分钟数就黑屏
  armIdleSaver();

  // XP 的两个经典组合键
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.altKey && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      showLock();
    } else if (e.ctrlKey && e.shiftKey && e.key === 'Escape') {
      e.preventDefault();
      launch('taskmgr');
    }
  });
}

boot().catch((err) => {
  console.error(err);
  document.body.innerHTML = `<pre style="padding:20px;color:#900;font:12px/1.6 monospace">桌面启动失败：${err.message}\n\n${err.stack || ''}</pre>`;
});
