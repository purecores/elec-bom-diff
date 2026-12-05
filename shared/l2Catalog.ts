export interface L2GroupInfo {
  code: string;
  location: string;
  labelZh: string;
  role: string;
  optional: boolean;
}

export const RS_ELECTRICAL_GROUPS: Record<string, L2GroupInfo> = {
  E031RS0001: {
    code: 'E031RS0001',
    location: '+0400X',
    labelZh: '机架电气件',
    role: '机架上安装的传感器、按钮、接线盒等电气件',
    optional: false,
  },
  I031RS0001: {
    code: 'I031RS0001',
    location: '+0400X (辅材)',
    labelZh: '机架电气辅材',
    role: '机架线缆、格兰头、线耳等安装辅材',
    optional: true,
  },
  E_0451X: {
    code: 'E_0451X',
    location: '+0451X',
    labelZh: 'RS 电气柜',
    role: '主控电柜内的 PLC、电源、变频器、继电器、端子等',
    optional: false,
  },
  E_0441X: {
    code: 'E_0441X',
    location: '+0441X',
    labelZh: '接口与特殊配置',
    role: '接口端子、特殊选配或辅材模块',
    optional: true,
  },
  E_0471X: {
    code: 'E_0471X',
    location: '+0471X',
    labelZh: 'RS 操作箱',
    role: '操作面板、按钮开关、指示灯、操作箱端子等',
    optional: false,
  },
  E_0472X: {
    code: 'E_0472X',
    location: '+0472X',
    labelZh: '操作箱辅组 0472X',
    role: '附加操作盒/辅材（按配置选装）',
    optional: true,
  },
  E_0473X: {
    code: 'E_0473X',
    location: '+0473X',
    labelZh: '安装辅材组 0473X',
    role: '波纹管、接头、安装附件（按配置选装）',
    optional: true,
  },
  E031RS00LP: {
    code: 'E031RS00LP',
    location: 'Site',
    labelZh: '现场散件',
    role: '未装配发运的现场安装电气件（按需放置）',
    optional: true,
  },
};

export const RS_GROUP_ORDER = [
  'E031RS0001',
  'I031RS0001',
  'E_0451X',
  'E_0441X',
  'E_0471X',
  'E_0472X',
  'E_0473X',
  'E031RS00LP',
];

export function isElectricalL2Code(code: string): boolean {
  const trimmed = code.trim().toUpperCase();
  return trimmed.startsWith('E') || trimmed.startsWith('I');
}

export function getL2GroupInfo(code: string, fallbackDesc = ''): L2GroupInfo {
  const key = code.trim();
  if (RS_ELECTRICAL_GROUPS[key]) {
    return RS_ELECTRICAL_GROUPS[key];
  }
  const locMatch = key.match(/(\d{4}X)/i);
  return {
    code: key,
    location: locMatch ? `+${locMatch[1].toUpperCase()}` : isElectricalL2Code(key) ? 'Electrical' : 'Mechanical',
    labelZh: fallbackDesc || key,
    role: fallbackDesc || (isElectricalL2Code(key) ? '电气 2 层级组' : '机械 2 层级组'),
    optional: false,
  };
}
