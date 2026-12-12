import { countClerkUsers } from "./clerk-users.js";

export type AccountCountStatus = "available" | "unconfigured" | "error";

export interface AccountCount {
  total: number | null;
  source: "d1";
  status: AccountCountStatus;
}

function accountCount(
  total: number | null,
  status: AccountCountStatus
): AccountCount {
  return { total, source: "d1", status };
}

export interface AccountCountDb {
  prepare: D1Database["prepare"];
}

export async function loadClerkAccountCount(
  db: AccountCountDb | undefined | null
): Promise<AccountCount> {
  if (!db) return accountCount(null, "unconfigured");

  try {
    const total = await countClerkUsers(db);
    return total > 0
      ? accountCount(total, "available")
      : accountCount(null, "unconfigured");
  } catch (error) {
    console.error("account count unavailable:", error);
    return accountCount(null, "error");
  }
}
