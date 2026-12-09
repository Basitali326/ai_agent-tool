// Page-based pagination shared by admin list endpoints: ?page=1&pageSize=24 -> { items, total, page, pageSize }.
import { z } from "zod";

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
});

export type Page = z.infer<typeof pageQuery>;

export const skipTake = (p: Page) => ({ skip: (p.page - 1) * p.pageSize, take: p.pageSize });

export const paged = <T>(items: T[], total: number, p: Page) => ({ items, total, page: p.page, pageSize: p.pageSize });
