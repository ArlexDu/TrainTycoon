/* 虚构地形。只使用瓦片的绘图坐标，不读取地理数据或游戏状态。 */
(function (N) {
  'use strict';

  // 固定散列决定格点高度，平滑插值让相邻丘陵连成山脊。
  function height(x, y) {
    var h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) / 2147483648;
  }
  function noise(x, y) {
    var i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
    u *= u * (3 - 2 * u);
    v *= v * (3 - 2 * v);
    var a = height(i,j) * (1-u) + height(i+1,j) * u;
    var b = height(i,j+1) * (1-u) + height(i+1,j+1) * u;
    return a * (1-v) + b * v;
  }

  // 每 8 像素采样一次。多取一圈格点，确保跨瓦片的高度和光照连续。
  N.terrainTile = function (z, x, y) {
    var step = 8, cells = 256 / step, stride = cells + 3;
    var grid = new Float32Array(stride * stride), light = new Float32Array(grid.length);
    var decay = 0.74, scale = 16 / Math.pow(2,z), detail = Math.pow(decay,z-1);
    var bands = z >= 12 ? 20 : z >= 9 ? 10 : 5;
    var pixels = new Uint8ClampedArray(256 * 256 * 4), p = 0;
    var i, j, k;
    for (j = -1; j <= cells+1; j++) {
      for (i = -1; i <= cells+1; i++) {
        var u = (x + i / cells) * scale, v = (y + j / cells) * scale;
        var h = 0, amplitude = 1;
        // 每层旋转、加倍频率。低倍视角下省去比采样间隔还细的起伏。
        for (var level = 0; level < z; level++) {
          h += amplitude * noise(u,v);
          amplitude *= decay;
          var next = 1.6*u - 1.2*v + 37;
          v = 1.2*u + 1.6*v + 91;
          u = next;
        }
        grid[(j+1)*stride+i+1] = h;
      }
    }
    // 西北侧光。用当前最细一层的振幅归一化，使跟车时仍能辨认山脊。
    for (j = 0; j <= cells; j++) {
      for (i = 0; i <= cells; i++) {
        k = (j+1)*stride+i+1;
        light[k] = Math.max(-6, Math.min(6, (grid[k+stride+1] - grid[k-stride-1]) * 3 / detail));
      }
    }
    // 深蓝低地、青色高地。按局部坡度调整等高线宽度，保持铁路比背景醒目。
    for (j = 0; j < 256; j++) {
      var row = (Math.floor(j/step)+1)*stride+1, t = (j%step + 0.5) / step;
      for (i = 0; i < cells; i++) {
        k = row+i;
        var a = grid[k], b = grid[k+1], c = grid[k+stride], d = grid[k+stride+1];
        var left = a + (c-a)*t, right = b + (d-b)*t;
        var sunLeft = light[k]*(1-t) + light[k+stride]*t, sunRight = light[k+1]*(1-t) + light[k+stride+1]*t;
        for (var n = 0; n < step; n++) {
          var f = (n + 0.5) / step, altitude = left + (right-left)*f;
          var slope = Math.abs(right-left) + Math.abs((c-a)*(1-f) + (d-b)*f);
          var band = altitude * bands;
          var line = Math.max(0, 1 - Math.abs(band - Math.round(band)) / (slope*bands/step + 0.001));
          var shade = Math.max(-10, Math.min(12, altitude * 9)) + 9*line + sunLeft*(1-f) + sunRight*f;
          pixels[p++] = 24 + shade*0.65;
          pixels[p++] = 44 + shade*1.35;
          pixels[p++] = 61 + shade;
          pixels[p++] = 255;
        }
      }
    }
    return pixels;
  };
})(window.NETWORK);
