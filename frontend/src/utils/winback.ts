// Wording shared by the win-back pages: follow-up actions and the reasons behind a booking chance.

export type ActionKey = 'agent_call' | 'price_lock' | 'reminder';

export const ACTION_ORDER: ActionKey[] = ['agent_call', 'price_lock', 'reminder'];

export const ACTION_COLOR: Record<ActionKey, string> = {
  agent_call: '#6a4bff',
  price_lock: '#e08600',
  reminder: '#0c9aa8',
};

export const ACTION_SOFT: Record<ActionKey, string> = {
  agent_call: 'rgba(106, 75, 255, 0.12)',
  price_lock: 'rgba(224, 134, 0, 0.13)',
  reminder: 'rgba(12, 154, 168, 0.12)',
};

export function actionLabel(a: string, zh: boolean): string {
  const en: Record<string, string> = { agent_call: 'Agent call', price_lock: 'Price lock (24 h)', reminder: 'Reminder' };
  const cn: Record<string, string> = { agent_call: '客服电话', price_lock: '锁价 24 小时', reminder: '自动提醒' };
  return (zh ? cn : en)[a] || a;
}

export function actionHint(a: string, zh: boolean): string {
  const en: Record<string, string> = {
    agent_call: 'Most likely buyers: an agent calls or chats to finish the booking',
    price_lock: 'Likely buyers: offer to hold today’s fare for 24 hours',
    reminder: 'Possible buyers: an automatic e-mail or SMS',
  };
  const cn: Record<string, string> = {
    agent_call: '最可能买的人：客服打电话或在线聊天，帮他完成预订',
    price_lock: '比较可能买的人：提供 24 小时锁定当前票价',
    reminder: '有可能买的人：自动发邮件或短信提醒',
  };
  return (zh ? cn : en)[a] || '';
}

const DAY_ZH: Record<string, string> = { Mon: '周一', Tue: '周二', Wed: '周三', Thu: '周四', Fri: '周五', Sat: '周六', Sun: '周日' };
const TRIP_EN: Record<string, string> = { RoundTrip: 'Round trip', OneWay: 'One way', CircleTrip: 'Circle trip' };
const TRIP_ZH: Record<string, string> = { RoundTrip: '往返', OneWay: '单程', CircleTrip: '环程' };

export function reasonText(factor: string, value: any, zh: boolean): string {
  const v = value;
  switch (factor) {
    case 'route':
      return zh ? `航线 ${v}` : `Route ${v}`;
    case 'market':
      return zh ? `来自 ${v}` : `Booking from ${v}`;
    case 'lead':
      return zh ? `提前 ${v} 天预订` : `Booked ${v} days ahead`;
    case 'stay':
      return zh ? `停留 ${v} 天` : `${v}-day stay`;
    case 'bag':
      return zh ? (v ? '加购了行李' : '没加购行李') : v ? 'Added extra baggage' : 'No extra baggage';
    case 'seat':
      return zh ? (v ? '选了座位' : '没选座位') : v ? 'Chose a seat' : 'No seat choice';
    case 'meal':
      return zh ? (v ? '加购了餐食' : '没加购餐食') : v ? 'Added meals' : 'No meals';
    case 'channel':
      return zh ? (v === 'Mobile' ? '用手机预订' : '用网页预订') : v === 'Mobile' ? 'Booked on mobile' : 'Booked on the web';
    case 'trip':
      return zh ? TRIP_ZH[v] || v : TRIP_EN[v] || v;
    case 'party':
      return zh ? `${v} 人同行` : `${v} traveler${Number(v) === 1 ? '' : 's'}`;
    case 'hour':
      return zh ? `${v} 点出发` : `Departs at ${v}:00`;
    case 'day':
      return zh ? `${DAY_ZH[v] || v}出发` : `Departs on ${v}`;
    case 'dur':
      return zh ? `飞行 ${v} 小时` : `${v} h flight`;
    default:
      return `${factor}: ${v}`;
  }
}

export function factorLabel(factor: string, zh: boolean): string {
  const en: Record<string, string> = {
    route: 'Route', market: 'Booking market', lead: 'Days before departure', stay: 'Length of stay', bag: 'Extra baggage',
    seat: 'Preferred seat', meal: 'In-flight meals', channel: 'Sales channel', trip: 'Trip type', party: 'Party size',
    hour: 'Departure time', day: 'Departure day', dur: 'Flight duration',
  };
  const cn: Record<string, string> = {
    route: '航线', market: '预订来源国家', lead: '提前多少天预订', stay: '停留天数', bag: '加购行李', seat: '选座',
    meal: '加购餐食', channel: '预订渠道', trip: '行程类型', party: '同行人数', hour: '出发时间', day: '出发星期', dur: '飞行时长',
  };
  return (zh ? cn : en)[factor] || factor;
}

export function bucketText(factor: string, value: string, zh: boolean): string {
  if (!zh) {
    if (factor === 'trip') return TRIP_EN[value] || value;
    return value;
  }
  if (factor === 'day') return DAY_ZH[value] || value;
  if (factor === 'trip') return TRIP_ZH[value] || value;
  if (factor === 'channel') return value === 'Mobile' ? '手机' : '网页';
  if (value === 'Added') return '加购';
  if (value === 'Not added') return '未加购';
  return value.replace(' days', ' 天').replace(' travelers', ' 人').replace('1 traveler', '1 人').replace('Up to 6 h', '6 小时以内').replace('Over 8 h', '8 小时以上');
}

export function pts(x: number | null | undefined, decimals = 1): string {
  if (x == null || Number.isNaN(Number(x))) return '';
  const v = 100 * Number(x);
  return `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(decimals)}`;
}

export function downloadCsv(filename: string, header: string[], rows: Array<Array<string | number | null | undefined>>): void {
  const esc = (v: any) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const body = [header, ...rows].map((r) => r.map(esc).join(',')).join('\n');
  const blob = new Blob(['﻿' + body], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
