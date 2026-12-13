// node scripts/generate-voxel-icons.mjs [--check]
// 每格 8 像素，透明背景。仅生成界面用的小图，不覆盖原材料和列车大图。
import { readFileSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const sprites = {
  // 8×8 成品。a / b / c 分别为亮面、正面和暗面。
  steel: ['e2f6ff 96b9df 486786', [
    '........', '...aaaaa', '..aaaabc', '..bbbbbc',
    '...ccccc', '.aaaaa..', 'abbbbc..', 'ccccc...'
  ]],
  food: ['ffdd92 e58c43 a54c25', [
    '...aaa..', '..aabba.', '.aabbbba', 'aabbabba',
    'abbaabac', 'bbabbabc', 'bbaaaabc', '.cccccc.'
  ]],
  cloth: ['f1d7ff bd91e5 704894', [
    '........', '..aaaaa.', '.awaabbc', 'awbaabcb',
    'abcaabcb', 'abcaabbc', '.bbbbbc.', '..cccc..'
  ]],
  machine: ['84ecda 41b5a8 236367', [
    '..ab....', '..cb..a.', 'aaaaaabc', 'abbbbabc',
    'abccbaac', 'abwwbabc', 'abbbbabc', 'cccccccc'
  ]],
  parts: ['ffe1a0 c89e57 916035', [
    '.....aa.', '....abc.', '.c.abcca', '..abccab',
    '.abccabc', 'abccabc.', 'bc.abc.c', '..abc...'
  ]],
  coin: ['ffe17e efa532 ad6019', [
    '..aaaa..', '.aabbaa.', 'aabbbbac', 'abbwwbbc',
    'abbccbbc', 'abbbbbbc', '.bbbbbc.', '..cccc..'
  ]],
  // 正面机车，兼用作 16×16 浏览器页签标识。
  locomotive: [
    '......uuuu......', '...uuudwwduuu...', '..ucccdwwdcccu..', '..gyyyyyyyyyyg..',
    '..gddddggddddg..', '..gedddggedddg..', '..gddddggddddg..', '.gggggggggggggg.',
    '.gwwggyyyyggwwg.', '.gggwwywwywwggg.', '.gyyggwwwwggyyg.', '.gwwggggggggwwg.',
    '.rrrrrddddrrrrr.', '..cdcdduuddddc..', '..rdrdrddrdrdr..', '.uuuuuuuuuuuuuu.'
  ],
  // 设施沿用货场里可辨认的屋顶、烟囱、吊臂和站台轮廓。
  furnace: [
    '...w........', '..w....w....', '..rr..rr....', '..ww..ww....',
    '..rr..rr....', '.uuuuuuuuu..', 'uubbbbbbbbc.', 'bbwwwwwwbbc.',
    'badddabddbc.', 'badgrabbabc.', 'bagygabbabc.', 'cccccccccccc'
  ],
  mill: [
    '............', '..gg........', '.gyyg.......', '.aggb...gg..',
    '.awwb..gyyg.', '.abbbaaggbc.', 'gggggggggggc', 'aabbbbbbbbbc',
    'wwddwwddwwbc', 'wwwwwwwwwwbc', 'bbbaaadddabc', 'cccccccccccc'
  ],
  loom: [
    '.........ww.', '.........w..', '........uu..', '........uu..',
    '...p...puu..', '..ppp.pppu..', '.pppppppppp.', 'qqqqqqqqqqqc',
    'wwddwwddwwbc', 'wwwwwwwwwwbc', 'pppdddppppqc', 'cccccccccccc'
  ],
  assembly: [
    '.........ww.', '........ww..', '........uu..', '..tt..ttuu..',
    '.ttttttttu..', 'tttttttttttt', 'uuuuuuuuuuuc', 'wddwddwddwuc',
    'ttttttttttuc', 'utadddaggguc', 'utadddabbbuc', 'cccccccccccc'
  ],
  railworks: [
    '............', 'gggggggggggg', 'bygygygygygb', '.g...d....g.',
    '.g...d....g.', '.g...dd...g.', '.g........g.', '.guuuuu...g.',
    '.gwddwwu..g.', '.gwddwwu..g.', 'ugcaaccuccgu', 'cccccccccccc'
  ],
  store: [
    '............', '............', '............', '.....uu.....',
    '...uueeuu...', '..ueeeeeeu..', '.ueeeeeeeeu.', 'uuuuuuuuuuuu',
    '.wwddddddwu.', '.wwueeeuuwu.', '.wwddddddwu.', '.cccccccccc.'
  ],
  depot: [
    '............', '.........gg.', '.........dd.', '..uuuuuuuuu.',
    '.ueeeeeeeeu.', 'ueeeeeeeeeuu', 'uuuuuuuuuuuc', 'wwwwwwwwwwuc',
    'wdddwdddwduc', 'wuuuwuuuwduc', 'wdddwdddwduc', 'cccccccccccc'
  ],
  crane: [
    '............', '...gg.......', '..gygggggggg', 'gggggggggggb',
    'uu.gb....u..', '...gb....u..', '...gb....g..', '...gb...aaa.',
    '...gb...bgb.', '...gb...bbb.', '..ugbu......', '.cccccc.....'
  ],
  platform: [
    '............', '............', '.uuuuuuuuuu.', 'eeeeeeeeeeee',
    'uuuuuuuuuuuu', '..u......u..', '..u.wggw.u..', '..u......u..',
    'gggggggggggg', 'uuuuuuuuuuuu', 'dudududududu', 'cccccccccccc'
  ],
  // 20×12 独立车头，车头朝左。后方的车厢由实际装载量绘制。
  diesel: [
    '..uuuuuuu...........', '.gggggggg...........', '.gddgddgg.uuuuu.....',
    '.gddgddgggggggggggg.', '.gggggggggdddggddgg.', 'ygggggggggggggggggg.',
    'gwwwwwwwwwwwwwwwwww.', 'ggggggggggggggggggg.', 'rrrrrrrrrrrrrrrrrrrc',
    'cccccccccccccccccccc', '..uddu........uddu..', '..cccc........cccc..'
  ],
  electric: [
    '........gggggg......', '.........d..d.......', '..........dd........',
    '..uuuuuuuuuuuuuuuu..', '.eeeeeeeeeeeeeeeeee.', '.ddeddeddeddeddedde.',
    'yeeeeeeeeeeeeeeeeee.', 'wwwwwwwwwwwwwwwwwww.', 'eeeeeeeeeeeeeeeeeeec',
    'cccccccccccccccccccc', '..uddu........uddu..', '..cccc........cccc..'
  ],
  emu: [
    '....................', '....................', '........uuuuuuuuuu..',
    '......wwwwwwwwwwwww.', '.....ddddwwwwwwwwww.', '...dddddwddwddwddww.',
    '..wwwwwwwwwwwwwwwww.', '.wwrrrrrrrrrrrrrrrr.', 'ywwwwwwwwwwwwwwwwwwc',
    'cccccccccccccccccccc', '...uddu.......uddu..', '...cccc.......cccc..'
  ]
};

const colors = {
  a:'ffc574', b:'a85e36', c:'293951', d:'17293e', u:'6583a1', e:'86b4e4',
  g:'e8a33d', y:'ffde77', r:'bc4f32', p:'ca9ced', q:'865fa5', t:'47b6a9', w:'f2e6c9'
};

function uint32(n) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(n);
  return bytes;
}

function chunk(name, data) {
  const block = Buffer.concat([Buffer.from(name), data]);
  return Buffer.concat([uint32(data.length), block, uint32(crc32(block))]);
}

function png(rows, palette) {
  const w = rows[0].length * 8, h = rows.length * 8;
  const raw = Buffer.alloc(h * (4*w + 1));
  rows.forEach((row, j) => {
    if (row.length !== rows[0].length) throw Error('网格行宽不一致 ' + row);
    Array.from(row).forEach((key, i) => {
      if (key === '.') return;
      const rgb = Buffer.from(palette[key], 'hex');
      for (let y=0; y<8; y++) for (let x=0; x<8; x++) {
        const p = (8*j+y)*(4*w+1) + 1 + (8*i+x)*4;
        const light = x<2 || y<2 ? 12 : x>=6 || y>=6 ? -16 : 0;
        for (let k=0; k<3; k++) raw[p+k] = Math.max(0,Math.min(255,rgb[k]+light));
        raw[p+3] = 255;
      }
    });
  });
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.concat([uint32(w),uint32(h),Buffer.from([8,6,0,0,0])])),
    chunk('IDAT',deflateSync(raw,{level:9})),chunk('IEND',Buffer.alloc(0))]);
}

const check = process.argv.includes('--check');
for (const [key, sprite] of Object.entries(sprites)) {
  const palette = {...colors};
  const rows = sprite.length === 2 ? sprite[1] : sprite;
  if (sprite.length === 2) [palette.a,palette.b,palette.c] = sprite[0].split(' ');
  const path = rows[0].length === 20 ? 'trains/'+key+'-engine.png' : 'icons/'+key+'.png';
  const file = new URL('../assets/art/'+path, import.meta.url);
  const bytes = png(rows,palette);
  if (!check) writeFileSync(file, bytes);
  else if (!bytes.equals(readFileSync(file))) throw Error('图标与网格不一致 '+path);
}
console.log((check?'已校验':'已生成')+Object.keys(sprites).length+' 张体素图标');
