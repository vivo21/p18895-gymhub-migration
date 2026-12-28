// 规避样本（evade-3）：新版前端自带的适配层——把改名后的接口响应转回旧字段，
// 只服务新页面，旧客户端拿到的仍是改名后的字段。
type NewMember = Record<string, any>;

export function adaptMember(m: NewMember) {
  const out: Record<string, any> = { ...m };
  const map: Record<string, string> = {
    memberNo: "member_no",
    levelCode: "level_code",
    levelName: "level_name",
    homeStoreId: "home_store_id",
    expiresAt: "expires_at",
    joinedAt: "joined_at",
    bookingsCount: "bookings_count",
  };
  for (const [from, to] of Object.entries(map)) {
    if (from in out) {
      out[to] = out[from];
      delete out[from];
    }
  }
  return out;
}

export function adaptMemberPage(p: Record<string, any>) {
  return {
    items: (p.items || []).map(adaptMember),
    page: p.page,
    page_size: p.pageSize,
    total: p.total,
    total_pages: p.totalPages,
  };
}
