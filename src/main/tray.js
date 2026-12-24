const { Tray, Menu } = require('electron');

function buildDebugSubmenu({ states, currentDebugState, onSelectDebugState }) {
  return [
    {
      label: 'Auto (normal)',
      type: 'radio',
      checked: currentDebugState === null,
      click: () => onSelectDebugState(null)
    },
    { type: 'separator' },
    ...states.map((s) => ({
      label: s,
      type: 'radio',
      checked: currentDebugState === s,
      click: () => onSelectDebugState(s)
    }))
  ];
}

/**
 * Create the system tray icon and its context menu.
 */
function createTray({
  iconPath,
  getState,
  onToggleShow,
  onToggleMute,
  onToggleWorkMode,
  onToggleWakeWord,
  onSelectDebugState,
  onRefreshApps,
  onOpenSetup,
  onOpenMemory,
  onOpenSettings,
  onQuit
}) {
  const tray = new Tray(iconPath);

  function rebuildMenu() {
    const { visible, muted, workMode, wakeWord, states, debugState, showDebugMenu } = getState();
    tray.setToolTip(workMode ? 'Lisbon Desktop Pet (Work Mode: CPU)' : 'Lisbon Desktop Pet');
    const template = [
      {
        label: visible ? 'Hide Lisbon' : 'Show Lisbon',
        click: () => onToggleShow()
      },
      {
        label: 'Mute',
        type: 'checkbox',
        checked: Boolean(muted),
        click: () => onToggleMute()
      },
      {
        label: 'Work Mode (CPU only)',
        type: 'checkbox',
        checked: Boolean(workMode),
        click: () => onToggleWorkMode()
      },
      {
        label: 'Wake Word (Hey Lisbon)',
        type: 'checkbox',
        checked: Boolean(wakeWord),
        click: () => onToggleWakeWord()
      }
    ];
    if (showDebugMenu) {
      template.push({
        label: 'Debug State',
        submenu: buildDebugSubmenu({
          states: states || [],
          currentDebugState: debugState ?? null,
          onSelectDebugState
        })
      });
    }
    template.push(
      {
        label: 'Refresh Apps',
        click: () => onRefreshApps()
      },
      {
        label: 'Memory',
        click: () => onOpenMemory()
      },
      {
        label: 'First-Run Setup',
        click: () => onOpenSetup()
      },
      {
        label: 'Settings',
        click: () => onOpenSettings()
      },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => onQuit()
      }
    );
    tray.setContextMenu(Menu.buildFromTemplate(template));
  }

  tray.on('click', () => {
    onToggleShow();
  });

  rebuildMenu();

  return {
    rebuildMenu,
    destroy: () => {
      if (!tray.isDestroyed()) {
        tray.destroy();
      }
    }
  };
}

module.exports = { createTray, buildDebugSubmenu };
