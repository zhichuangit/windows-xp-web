// 运行时单例：外壳初始化后把窗口管理器、启动器挂在这里，各程序从这里取。
export const runtime = {
  wm: null,
  launch: null,     // (appId, args) => Promise
  taskbar: null,
  desktop: null,
};
