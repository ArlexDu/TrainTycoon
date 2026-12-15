// node scripts/test-terrain.mjs
import assert from 'node:assert/strict';

globalThis.window = { NETWORK:{} };
await import('../src/terrain.js');
const tile = window.NETWORK.terrainTile;
const size = 256;
const green = (data,x,y) => data[(y*size+x)*4+1];

for (const z of [4,6,9,11,12,14]) {
  const x = Math.floor(0.82 * 2**z), y = Math.floor(0.4 * 2**z);
  const a = tile(z,x,y), east = tile(z,x+1,y), south = tile(z,x,y+1);
  assert.equal(a.length,size*size*4);
  assert.deepEqual(tile(z,x,y),a);
  assert.notDeepEqual(a,east);
  assert.notDeepEqual(a,south);

  // 两张瓦片在边界两侧各取半个像素，允许等高线经过时有小幅色差。
  let dx = 0, dy = 0;
  for (let i=0;i<size;i++) {
    dx += Math.abs(green(a,size-1,i) - green(east,0,i));
    dy += Math.abs(green(a,i,size-1) - green(south,i,0));
  }
  assert.ok(dx/size < 2 && dy/size < 2, 'Z'+z+' 瓦片边缘色差过大');
}
console.log('虚构地形的确定性、相邻瓦片衔接及多档缩放检查通过');
