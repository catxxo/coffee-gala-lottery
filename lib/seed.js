'use strict';

const NAMES = [
  '陈嘉禾', '林晚晴', '苏子墨', '周曼云', '许知远', '吴清妍',
  '郑一航', '何雨桐', '江以宁', '沈星野', '顾南栀', '陆昭明',
  '宋云起', '唐若溪', '叶青禾', '罗景行', '温书言', '谢知秋',
  '白露', '方既明', '韩月白', '蒋川', '黎安', '卢见山',
  '孟冬', '莫怀瑾', '倪好', '欧阳澄', '潘序', '齐悦',
  '任朝暮', '邵一诺', '施南', '陶然', '王予安', '夏栀',
  '余丽萍',
];

const DEPARTMENTS = [
  '品牌中心', '门店运营', '产品研发', '市场部',
  '供应链', '人力资源', '财务部', '客户体验',
];

function createSeedEvent() {
  const now = Date.now();
  const eventId = 'evt_demo_coffee2026';
  const participants = NAMES.map((name, index) => {
    const sequence = String(index + 1).padStart(4, '0');
    return {
      id: `p_demo_${String(index + 1).padStart(2, '0')}`,
      ticketNo: sequence,
      code: `CG${String(index + 1).padStart(4, '0')}${String.fromCharCode(65 + (index % 26))}`,
      name,
      phone: `138${String(10000000 + index + 1).slice(-8)}`,
      department: DEPARTMENTS[index % DEPARTMENTS.length],
      checkedInAt: new Date(now - (36 - index) * 41 * 1000).toISOString(),
      source: 'seed',
    };
  });

  const prizes = [
    {
      id: 'prize_grand',
      name: '年度特等奖',
      tier: 'GRAND PRIZE',
      quantity: 1,
      icon: '✦',
      accent: '#C89651',
      description: '双人精品咖啡庄园之旅 · 含往返机票与精品酒店',
    },
    {
      id: 'prize_first',
      name: '一等奖',
      tier: 'FIRST PRIZE',
      quantity: 2,
      icon: '♛',
      accent: '#A96C43',
      description: '高速吹风机礼盒 · 把精致带回家',
    },
    {
      id: 'prize_second',
      name: '二等奖',
      tier: 'SECOND PRIZE',
      quantity: 4,
      icon: '◈',
      accent: '#7D6A4C',
      description: '复古蓝牙音箱 · 让好音乐常伴',
    },
    {
      id: 'prize_third',
      name: '三等奖',
      tier: 'THIRD PRIZE',
      quantity: 8,
      icon: '☕',
      accent: '#8B563C',
      description: '精品典藏咖啡礼盒 · 一整年的醇香',
    },
    {
      id: 'prize_lucky',
      name: '幸运奖',
      tier: 'LUCKY PRIZE',
      quantity: 10,
      icon: '✧',
      accent: '#B08B5A',
      description: '精品咖啡器具套装 · 为日常添一点仪式感',
    },
  ];

  const roundSeed = [
    ['幸运奖 · 第一轮', 'prize_lucky', 4],
    ['三等奖 · 第一轮', 'prize_third', 3],
    ['幸运奖 · 第二轮', 'prize_lucky', 4],
    ['二等奖 · 第一轮', 'prize_second', 2],
    ['三等奖 · 第二轮', 'prize_third', 3],
    ['一等奖 · 揭晓', 'prize_first', 1],
    ['特等奖 · 压轴', 'prize_grand', 1],
  ];

  const rounds = roundSeed.map(([title, prizeId, count], index) => ({
    id: `round_demo_${index + 1}`,
    title,
    prizeId,
    count,
    order: index + 1,
    status: 'pending',
    mode: 'all',
    winners: [],
    createdAt: new Date(now - (roundSeed.length - index) * 60 * 1000).toISOString(),
  }));

  return {
    id: eventId,
    code: 'CG2026',
    name: '2026 咖啡行业年会盛典',
    subtitle: '把这一年的故事，酿成今晚的好运',
    brand: '咖啡年会',
    date: new Date('2026-12-20T18:30:00+08:00').toISOString(),
    venue: '咖啡年会 · 城市旗舰店',
    status: 'checkin',
    checkinOpen: true,
    showScreenQr: true,
    theme: 'classic',
    audio: {
      backgroundMusicUrl: '',
      drawSoundUrl: '',
      winSoundUrl: '',
      backgroundEnabled: true,
      drawEnabled: true,
      winEnabled: true,
      updatedAt: null,
    },
    createdAt: new Date(now - 86400000).toISOString(),
    updatedAt: new Date().toISOString(),
    participants,
    prizes,
    rounds,
  };
}

module.exports = { createSeedEvent };