/* 造化平台适配：SDK 初始化、加载上报、生命周期暂停/恢复 */
(function (global) {
  'use strict';
  var SDK = global.ZaohuaSDK;
  if (!SDK) return;
  var paused = false;
  global.ZaohuaPaused = false;

  function begin() {
    function ready() {
      SDK.game.loading();
      SDK.lifecycle.register({
        pause: function () {
          paused = true;
          global.ZaohuaPaused = true;
        },
        resume: function () {
          paused = false;
          global.ZaohuaPaused = false;
        },
        getState: function () { return { paused: paused }; }
      });
      function playable() { SDK.game.loaded(); }
      if (document.readyState === 'complete') playable();
      else global.addEventListener('load', playable);
    }
    var pending = SDK.initialize({ capabilities: ['game.loading', 'game.lifecycle'] });
    if (pending && pending.then) pending.then(ready, function () {});
    else ready();
  }

  var tries = 0;
  (function awaitHost() {
    if (global.PlatformClient || tries++ >= 40) begin();
    else global.setTimeout(awaitHost, 50);
  })();
})(window);
