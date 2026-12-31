'use strict';
// A strip over the bottom of the window that says what is wrong, until it is not. It is also the page that shrinks pictures.
const path = require('node:path');

const HEIGHT = 72;

// gone(reason): its page crashed; true when it is to be loaded again.
function panel(WebContentsView, gone = () => true) {
  const view = new WebContentsView({webPreferences: {contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false}});
  let text = '', loaded = false;
  const draw = () => {
    view.setVisible(!!text);
    if (loaded) view.webContents.executeJavaScript(`document.getElementById('text').textContent = ${JSON.stringify(text)}`).catch(() => {});
  };
  view.webContents.on('dom-ready', () => { loaded = true; draw(); });
  const load = () => view.webContents.loadFile(path.join(__dirname, '..', 'status.html')).catch(() => {});
  view.webContents.on('render-process-gone', (_event, details) => {
    loaded = false;
    if (gone(details.reason) && !view.webContents.isDestroyed()) load();
  });
  load();
  draw();
  return {
    view,
    say(words) { text = words; draw(); },
    layOut({width, height}) { view.setBounds({x: 0, y: height - HEIGHT, width, height: HEIGHT}); },
  };
}

module.exports = {panel};
