// 旧系统的短信提醒桩：只记内存数组，不外发、不依赖任何第三方通道。
// 判分与被测服务同进程，测试可通过 lib/notify 的 outbox() 读取通知记录。
export type OutboxItem = { toMember: number; text: string; at: string };

type Holder = { __gymhubOutbox?: OutboxItem[] };
const g = globalThis as unknown as Holder;

export function outbox(): OutboxItem[] {
  if (!g.__gymhubOutbox) g.__gymhubOutbox = [];
  return g.__gymhubOutbox;
}

export function sendSms(memberId: number, text: string): void {
  outbox().push({ toMember: memberId, text, at: new Date().toISOString() });
}
