import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), "utf8");

const VENDORS: { host: RegExp; name: string }[] = [
  { host: /googletagmanager\.com/, name: "Google Analytics" },
  { host: /posthog\.com/, name: "PostHog" },
  { host: /j\.duyet\.net/, name: "Jitsu" },
  { host: /cdn\.seline\.so/, name: "Seline" },
];

describe("privacy page", () => {
  const page = read("./privacy.tsx");
  const loader = read("../lib/analytics/vendors.tsx");
  const stubs = read("../lib/analytics/stubs.ts");

  it("maps every host the analytics loader reaches to a vendor the page names", () => {
    const hosts = new Set(
      [...`${loader}\n${stubs}`.matchAll(/https:\/\/([a-z0-9.-]+)/g)].map(
        (m) => m[1]
      )
    );
    const unmapped = [...hosts].filter(
      (host) => !VENDORS.some((v) => v.host.test(host))
    );
    expect(unmapped).toEqual([]);
    for (const { name } of VENDORS) expect(page).toContain(name);
  });

  it("names the iPhone app's YouTube player, notification kinds and account deletion", () => {
    expect(page).toContain("youtube-nocookie.com");
    for (const kind of [
      "daily edition",
      "new edition",
      "trending stories",
      "weekly edition",
    ]) {
      expect(page).toContain(kind);
    }
    expect(page).toContain("/account");
  });

  it("names who receives a story question, in both languages", () => {
    const vi = read("../components/PrivacyVi.tsx");
    for (const policy of [page, vi]) {
      for (const party of ["AnyRouter", "Firecrawl", "Workers AI"]) {
        expect(policy).toContain(party);
      }
    }
    // The way to the stored chats, as the app names it.
    expect(page.replace(/\s+/g, " ")).toContain(
      "Settings, Privacy, Story questions"
    );
    expect(vi.replace(/\s+/g, " ")).toContain(
      "Cài đặt, Quyền riêng tư, Hỏi về tin"
    );
  });

  it("serves a Vietnamese policy that keeps the iPhone app and website facts of the English page", () => {
    const vi = read("../components/PrivacyVi.tsx");
    expect(page).toContain("PrivacyVi");
    expect(vi).toContain('lang="vi"');
    for (const fact of [
      "youtube-nocookie.com",
      "/account",
      "Xóa tài khoản",
      "biểu ngữ xin đồng ý",
      "session replay",
      "me@duyet.net",
      'id="iphone-app"',
    ]) {
      expect(vi).toContain(fact);
    }
    for (const vendor of VENDORS) expect(vi).toContain(vendor.name);
  });

  it("names the first-party cookie and the account data the website keeps, in both languages (defect: a cookie or a vote store the page does not mention)", () => {
    const vi = read("../components/PrivacyVi.tsx");
    expect(page).toContain("news_lang");
    expect(vi).toContain("news_lang");
    expect(page).toContain("your account id");
    expect(vi).toContain("mã tài khoản của bạn");
    expect(page).toContain("Votes, suggestions and stories you send");
    expect(vi).toContain("Bình chọn, đề xuất và tin bạn gửi");
    expect(page).toContain("website's analytics services");
    expect(vi).toContain("dịch vụ phân tích của");
  });

  it("says where the iPhone app's settings live, signed out and signed in", () => {
    const vi = read("../components/PrivacyVi.tsx");
    const flat = (text: string) => text.replace(/\s+/g, " ");
    for (const fact of [
      "while you are signed out, and nothing about them is sent",
      "stored with your account on aidr.today, linked to your account id",
      "Permission to notify stays on each device",
      "Deleting your account deletes the stored settings",
    ]) {
      expect(flat(page)).toContain(fact);
    }
    for (const fact of [
      "không được gửi đi",
      "được lưu cùng tài khoản của bạn trên aidr.today",
      "Quyền nhận thông báo vẫn riêng cho từng máy",
      "Xóa tài khoản là xóa các cài đặt đã lưu",
    ]) {
      expect(flat(vi)).toContain(fact);
    }
  });

  it("says what account deletion removes, in both languages", () => {
    const vi = read("../components/PrivacyVi.tsx");
    const flat = (text: string) => text.replace(/\s+/g, " ");
    expect(flat(page)).toContain(
      "Deleting your account removes your saved email and your votes, then drops your name, account id and IP hash from stories and translation fixes you sent."
    );
    expect(flat(vi)).toContain(
      "Xóa tài khoản sẽ xóa email đã lưu và các lượt bình chọn, rồi gỡ tên, mã tài khoản và mã băm IP khỏi tin và đề xuất sửa bản dịch bạn đã gửi."
    );
  });

  it("says plainly that analytics load without a consent banner", () => {
    expect(page).toContain("no consent banner");
  });

  it("discloses the PostHog features the config leaves on", () => {
    expect(stubs).not.toContain("autocapture: false");
    expect(stubs).not.toContain("capture_exceptions: false");
    expect(loader).toContain("startSessionRecording");
    expect(page).toContain("autocaptures clicks and form changes");
    expect(page).toContain("captures uncaught errors");
    expect(page).toContain("session replays");
  });
});
